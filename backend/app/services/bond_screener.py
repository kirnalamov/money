"""Рублёвые облигации МосБиржи для подбора (ОФЗ и корпоративные) с аналитикой кредитного риска.

Публичный ISS не отдаёт кредитные рейтинги, поэтому кредитный риск оценивается так, как это
делают аналитики долгового рынка, — по рынку:

* кривая бескупонной доходности ОФЗ (КБД / G-curve МосБиржи) интерполируется на дюрацию выпуска;
* кредитный спред = доходность выпуска − доходность КБД той же дюрации;
* по спреду выставляется рыночный (implied) рейтинг AAA…B и годовая вероятность дефолта
  этого уровня (ориентиры по статистике дефолтов российских эмитентов, а не официальный рейтинг).

Для выпусков с офертой доходность и срок берутся до оферты: после неё купон неизвестен
(put) или эмитент может погасить выпуск (call). Эмитенты подтягиваются из справочника ISS,
чтобы при подборе ограничивать долю одного эмитента.
"""
import asyncio
import re
import time
from datetime import date, datetime
from typing import Dict, List, Optional, Tuple

import httpx

from app.core.http import ssl_context

_ISS = "https://iss.moex.com/iss"
_BOARD = _ISS + "/engines/stock/markets/bonds/boards/{board}/securities.json"
_ZCYC = _ISS + "/engines/stock/zcyc.json"
_DIRECTORY = _ISS + "/securities.json"
_SEC_COLS = (
    "SECID,SHORTNAME,SECNAME,FACEUNIT,FACEVALUE,COUPONVALUE,COUPONPERCENT,COUPONPERIOD,NEXTCOUPON,"
    "MATDATE,OFFERDATE,ACCRUEDINT,LOTSIZE,LISTLEVEL,STATUS,BONDTYPE,BONDSUBTYPE,COUPON_DETAILS,"
    "FACEVALUE_TYPE,PREVPRICE,ISSUESIZE"
)
_MD_COLS = "SECID,LAST,MARKETPRICE,YIELD,YIELDTOOFFER,DURATION,VALTODAY,NUMTRADES,BID,OFFER,BEICLOSE"
_TTL = 30 * 60
_ISSUERS_TTL = 24 * 60 * 60
_cache: Dict[str, object] = {"at": 0.0, "rows": []}
_issuers: Dict[str, object] = {"at": 0.0, "map": {}}
_lock = asyncio.Lock()

# корпоративные выпуски с доходностью выше этого уровня обычно уже в дефолте или около него
YIELD_CEILING = 35.0
# спред к КБД выше этого — бумага торгуется как проблемная (ожидание реструктуризации/дефолта)
SPREAD_CEILING = 20.0
# рыночный рейтинг по спреду к КБД, п.п.: (верхняя граница спреда, уровень, годовая вероятность дефолта, %)
RATING_LADDER: Tuple[Tuple[float, str, float], ...] = (
    (1.2, "AAA", 0.03),
    (2.5, "AA", 0.15),
    (4.5, "A", 0.5),
    (7.0, "BBB", 1.5),
    (11.0, "BB", 4.0),
    (SPREAD_CEILING, "B", 10.0),
)
# доля потерь при дефолте: по российским дефолтам 2019–2025 гг. возвращается в среднем 20–35% номинала
LGD = 0.75
# без моделирования графика амортизации, валютных и структурных выплат такие выпуски не оценить честно
_EXCLUDED_TYPES = ("Структурная", "Амортизируемая", "Валютная", "Конвертируемая")
_FALLBACK_CURVE = [(0.25, 15.0), (1.0, 15.0), (3.0, 15.0), (10.0, 15.0)]


def _parse_date(value) -> Optional[date]:
    if not value or str(value).startswith("0000"):
        return None
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def _coupon_type(row: dict) -> str:
    if (row.get("FACEVALUE_TYPE") or "").startswith("Индекс") or "Линкер" in (row.get("BONDTYPE") or ""):
        return "linker"
    details = row.get("COUPON_DETAILS") or ""
    if "плавающ" in (row.get("BONDTYPE") or "") or any(k in details for k in ("Ключевая", "RUONIA")):
        return "floater"
    if "ИПЦ" in details:
        return "linker"
    return "fixed"


def _floater_base(row: dict) -> Optional[str]:
    details = row.get("COUPON_DETAILS") or ""
    if "RUONIA" in details:
        return "ruonia"
    if "Ключевая" in details:
        return "key"
    return None


def curve_yield(curve: List[Tuple[float, float]], years: float) -> float:
    """Доходность КБД на срок ``years`` (линейная интерполяция, по краям — крайние точки)."""
    if not curve:
        return 15.0
    if years <= curve[0][0]:
        return curve[0][1]
    for (t1, y1), (t2, y2) in zip(curve, curve[1:]):
        if years <= t2:
            return y1 + (y2 - y1) * (years - t1) / (t2 - t1)
    return curve[-1][1]


def implied_rating(spread: float) -> Tuple[str, float]:
    for limit, rating, pd in RATING_LADDER:
        if spread <= limit:
            return rating, pd
    return "D", 100.0


async def _board(client: httpx.AsyncClient, board: str) -> List[dict]:
    r = await client.get(
        _BOARD.format(board=board),
        params={
            "iss.meta": "off",
            "iss.only": "securities,marketdata",
            "securities.columns": _SEC_COLS,
            "marketdata.columns": _MD_COLS,
        },
    )
    r.raise_for_status()
    j = r.json()
    sec_cols, md_cols = j["securities"]["columns"], j["marketdata"]["columns"]
    market = {row[0]: dict(zip(md_cols, row)) for row in j["marketdata"]["data"]}
    today = date.today()
    out: List[dict] = []
    for raw in j["securities"]["data"]:
        s = dict(zip(sec_cols, raw))
        m = market.get(s["SECID"], {})
        if s.get("STATUS") != "A" or s.get("FACEUNIT") not in ("SUR", "RUB"):
            continue
        bond_type = s.get("BONDTYPE") or ""
        if any(k in bond_type for k in _EXCLUDED_TYPES):
            continue
        maturity = _parse_date(s.get("MATDATE"))
        offer = _parse_date(s.get("OFFERDATE"))
        offer = offer if offer and offer > today and (not maturity or offer < maturity) else None
        # номинал, привязанный не к инфляции (золото, валюта, товары), — отдельный рыночный риск, не облигационный
        indexed = (s.get("FACEVALUE_TYPE") or "").startswith("Индекс")
        if indexed and board != "TQOB" and "ИПЦ" not in (s.get("COUPON_DETAILS") or ""):
            continue
        # купоны известны только до оферты — без даты оферты такой выпуск не посчитать
        if "неизвестным" in bond_type and not offer:
            continue
        price_pct = m.get("MARKETPRICE") or m.get("LAST") or s.get("PREVPRICE")
        ytm_maturity = m.get("YIELD")
        ytm_offer = m.get("YIELDTOOFFER")
        ytm = ytm_offer if offer and ytm_offer and ytm_offer > 0 else ytm_maturity
        face = s.get("FACEVALUE") or 0
        until = offer or maturity
        if not maturity or not until or (until - today).days < 30 or not price_pct or not ytm or ytm <= 0 or face <= 0:
            continue
        period = s.get("COUPONPERIOD") or 0
        subtype = s.get("BONDSUBTYPE") or ""
        bid, ask = m.get("BID"), m.get("OFFER")
        bid_ask = None
        if bid and ask and ask >= bid > 0:
            bid_ask = round((ask - bid) / ((ask + bid) / 2) * 100, 3)
        out.append(
            {
                "secid": s["SECID"],
                "name": s.get("SHORTNAME") or s["SECID"],
                "full_name": s.get("SECNAME") or None,
                "kind": "ofz" if board == "TQOB" else "corp",
                "list_level": s.get("LISTLEVEL") or 3,
                "coupon_type": _coupon_type(s),
                "floater_base": _floater_base(s),
                "coupon_pct": s.get("COUPONPERCENT"),
                "coupon_value": s.get("COUPONVALUE"),
                "coupon_period": period or None,
                "freq": round(365 / period) if period else 0,
                "next_coupon": str(_parse_date(s.get("NEXTCOUPON")) or "") or None,
                "maturity": maturity.isoformat(),
                "offer_date": offer.isoformat() if offer else None,
                "offer_kind": "call" if "call" in subtype else "put" if offer else None,
                "face_value": float(face),
                "price_pct": float(price_pct),
                "accrued": float(s.get("ACCRUEDINT") or 0),
                "ytm": float(ytm),
                "ytm_maturity": float(ytm_maturity) if ytm_maturity else None,
                "ytm_to": "offer" if offer and ytm_offer and ytm_offer > 0 else "maturity",
                "duration_days": m.get("DURATION") or None,
                "lot_size": s.get("LOTSIZE") or 1,
                "volume_today": float(m.get("VALTODAY") or 0),
                "num_trades": int(m.get("NUMTRADES") or 0),
                "bid_ask_pct": bid_ask,
                "issue_size": s.get("ISSUESIZE") or None,
                # инфляция безубыточности (рынок закладывает её в линкеры ОФЗ-ИН), % годовых
                "bei": float(m["BEICLOSE"]) if m.get("BEICLOSE") else None,
            }
        )
    return out


async def _curve(client: httpx.AsyncClient) -> Tuple[List[Tuple[float, float]], Optional[str]]:
    """КБД (бескупонная доходность ОФЗ) на последнюю дату: [(лет, % годовых)]."""
    r = await client.get(_ZCYC, params={"iss.meta": "off", "iss.only": "yearyields"})
    r.raise_for_status()
    block = r.json()["yearyields"]
    cols = block["columns"]
    rows = [dict(zip(cols, row)) for row in block["data"]]
    if not rows:
        return [], None
    last = max(row["tradedate"] for row in rows)
    points = sorted((float(row["period"]), float(row["value"])) for row in rows if row["tradedate"] == last and row["value"])
    return points, last


async def _issuer_page(client: httpx.AsyncClient, start: int) -> List[list]:
    r = await client.get(
        _DIRECTORY,
        params={
            "engine": "stock",
            "market": "bonds",
            "is_trading": 1,
            "iss.meta": "off",
            "limit": 100,
            "start": start,
            "securities.columns": "secid,emitent_id,emitent_title",
        },
    )
    r.raise_for_status()
    return r.json()["securities"]["data"]


async def _issuer_map(client: httpx.AsyncClient) -> Dict[str, Tuple[int, str]]:
    """Эмитент каждого торгуемого выпуска (справочник ISS, раз в сутки)."""
    if _issuers["map"] and time.monotonic() - float(_issuers["at"]) < _ISSUERS_TTL:
        return _issuers["map"]  # type: ignore[return-value]
    found: Dict[str, Tuple[int, str]] = {}
    start, batch = 0, 6
    while start < 20000:
        pages = await asyncio.gather(*(_issuer_page(client, start + i * 100) for i in range(batch)), return_exceptions=True)
        done = False
        for page in pages:
            if isinstance(page, BaseException):
                done = True
                continue
            for secid, emitent_id, title in page:
                if secid and emitent_id:
                    found[secid] = (int(emitent_id), title or "")
            if len(page) < 100:
                done = True
        if done:
            break
        start += batch * 100
    if found:
        _issuers.update(at=time.monotonic(), map=found)
    return found or _issuers["map"]  # type: ignore[return-value]


_SERIES = re.compile(r"[\s\-]*(?:\d|БО|ПБО|Б\d).*$")


_LEGAL = re.compile(
    r"(публичное|непубличное|открытое|закрытое)?\s*акционерное\s+общество|общество\s+с\s+ограниченной\s+ответственностью|"
    r"государственная\s+корпорация(\s+развития)?|(?<![А-Яа-яЁё])(?:ПАО|АО|ООО|ОАО|ЗАО|НАО)(?![А-Яа-яЁё])",
    re.I,
)


def short_issuer(title: str) -> str:
    """«Публичное акционерное общество "Мобильные ТелеСистемы"» → «Мобильные ТелеСистемы»."""
    quoted = re.search(r'["«“]([^"»”]{2,80})["»”]', title or "")
    if quoted:
        return quoted.group(1).strip()
    text = re.sub(r"[()]", " ", _LEGAL.sub(" ", title or ""))
    return re.sub(r"\s+", " ", text).strip(" ,.-") or title


def _issuer_stem(name: str) -> str:
    """Запасной вариант, если справочник эмитентов недоступен: «ГТЛК 1P-05» → «ГТЛК»."""
    return _SERIES.sub("", name).strip() or name


def enrich(rows: List[dict], curve: List[Tuple[float, float]], issuers: Dict[str, Tuple[int, str]]) -> List[dict]:
    """Спред к КБД, рыночный рейтинг, вероятность дефолта и эмитент; отсев проблемных выпусков."""
    curve = curve or _FALLBACK_CURVE
    result = []
    for r in rows:
        dur_years = (r["duration_days"] or 0) / 365 or max(0.1, (date.fromisoformat(r["offer_date"] or r["maturity"]) - date.today()).days / 365)
        if r["coupon_type"] == "floater":
            # купон флоатера пересматривается каждый период: сравниваем с короткой ставкой до ближайшего купона
            dur_years = min(dur_years, (r["coupon_period"] or 91) / 365)
        g = curve_yield(curve, dur_years)
        spread = round(r["ytm"] - g, 2)
        r["g_yield"] = round(g, 2)
        r["spread"] = spread
        issuer = issuers.get(r["secid"])
        if r["kind"] == "ofz":
            r.update(rating="SOV", pd=0.0, risk="safe", issuer_id="minfin", issuer="Минфин России")
            result.append(r)
            continue
        if r["ytm"] > YIELD_CEILING or spread > SPREAD_CEILING:
            continue
        rating, pd = implied_rating(spread)
        r["rating"] = rating
        r["pd"] = pd
        r["risk"] = "moderate" if rating in ("AAA", "AA", "A") and r["list_level"] <= 2 else "high"
        r["issuer_id"] = str(issuer[0]) if issuer else "n:" + _issuer_stem(r["name"]).lower()
        r["issuer"] = short_issuer(issuer[1]) if issuer else _issuer_stem(r["name"])
        result.append(r)
    return result


async def get_bond_universe() -> dict:
    """ОФЗ и корпоративные облигации с ценой, доходностью, спредом к КБД и эмитентом (кэш 30 минут)."""
    async with _lock:
        if _cache["rows"] and time.monotonic() - float(_cache["at"]) < _TTL:
            return _payload()
        async with httpx.AsyncClient(verify=ssl_context(), timeout=20.0, follow_redirects=True) as client:
            ofz, corp, zcyc, issuers = await asyncio.gather(
                _board(client, "TQOB"), _board(client, "TQCB"), _curve(client), _issuer_map(client), return_exceptions=True
            )
        rows: List[dict] = []
        for res in (ofz, corp):
            if isinstance(res, list):
                rows.extend(res)
        if not rows:
            return _payload()
        curve, curve_date = zcyc if isinstance(zcyc, tuple) else ([], None)
        issuer_map = issuers if isinstance(issuers, dict) else {}
        # неликвидные выпуски без сделок за день в подборку не берём
        rows = [r for r in rows if r["volume_today"] > 0 or r["kind"] == "ofz"]
        rows = enrich(rows, curve, issuer_map)
        _cache.update(
            at=time.monotonic(),
            rows=rows,
            curve=[{"t": t, "y": y} for t, y in curve],
            curve_date=curve_date,
            updated_at=datetime.utcnow().isoformat(timespec="seconds") + "Z",
        )
        return _payload()


def _payload() -> dict:
    return {
        "bonds": _cache["rows"],
        "curve": _cache.get("curve") or [],
        "curve_date": _cache.get("curve_date"),
        "updated_at": _cache.get("updated_at"),
        "lgd": LGD,
    }
