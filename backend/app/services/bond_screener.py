"""Список рублёвых облигаций МосБиржи для подбора (ОФЗ и корпоративные).

Публичный ISS не отдаёт кредитные рейтинги, поэтому риск оценивается приближённо:
ОФЗ — надёжные; корпоративные первого уровня листинга с умеренной доходностью — умеренный риск;
остальные корпоративные (кроме явно проблемных с доходностью выше потолка) — доходные.
"""
import asyncio
import time
from datetime import date, datetime
from typing import Dict, List, Optional

import httpx

from app.core.http import ssl_context

_ISS = "https://iss.moex.com/iss/engines/stock/markets/bonds/boards/{board}/securities.json"
_SEC_COLS = (
    "SECID,SHORTNAME,SECNAME,FACEUNIT,FACEVALUE,COUPONVALUE,COUPONPERCENT,COUPONPERIOD,NEXTCOUPON,"
    "MATDATE,OFFERDATE,ACCRUEDINT,LOTSIZE,LISTLEVEL,STATUS,BONDTYPE,COUPON_DETAILS,FACEVALUE_TYPE,PREVPRICE"
)
_MD_COLS = "SECID,LAST,MARKETPRICE,YIELD,DURATION,VALTODAY"
_TTL = 30 * 60
_cache: Dict[str, object] = {"at": 0.0, "rows": []}
_lock = asyncio.Lock()

# корпоративные выпуски с доходностью выше этого уровня обычно уже в дефолте или около него
YIELD_CEILING = 35.0
# «умеренный» риск: первый уровень листинга и спред к медиане ОФЗ не больше этого, п.п.
MODERATE_SPREAD = 6.0
_EXCLUDED_TYPES = ("Структурная", "Амортизируемая", "неизвестным", "Валютная")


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
    if "плавающ" in (row.get("BONDTYPE") or "") or any(k in details for k in ("Ключевая", "RUONIA", "ИПЦ")):
        return "floater"
    return "fixed"


async def _board(client: httpx.AsyncClient, board: str) -> List[dict]:
    r = await client.get(
        _ISS.format(board=board),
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
        if any(k in (s.get("BONDTYPE") or "") for k in _EXCLUDED_TYPES):
            continue
        maturity = _parse_date(s.get("MATDATE"))
        offer = _parse_date(s.get("OFFERDATE"))
        price_pct = m.get("MARKETPRICE") or m.get("LAST") or s.get("PREVPRICE")
        ytm = m.get("YIELD")
        face = s.get("FACEVALUE") or 0
        if not maturity or (maturity - today).days < 30 or not price_pct or not ytm or ytm <= 0 or face <= 0:
            continue
        period = s.get("COUPONPERIOD") or 0
        out.append(
            {
                "secid": s["SECID"],
                "name": s.get("SHORTNAME") or s["SECID"],
                "kind": "ofz" if board == "TQOB" else "corp",
                "list_level": s.get("LISTLEVEL") or 3,
                "coupon_type": _coupon_type(s),
                "coupon_pct": s.get("COUPONPERCENT"),
                "coupon_value": s.get("COUPONVALUE"),
                "coupon_period": period or None,
                "freq": round(365 / period) if period else 0,
                "next_coupon": str(_parse_date(s.get("NEXTCOUPON")) or "") or None,
                "maturity": maturity.isoformat(),
                "offer_date": offer.isoformat() if offer and offer > today else None,
                "face_value": float(face),
                "price_pct": float(price_pct),
                "accrued": float(s.get("ACCRUEDINT") or 0),
                "ytm": float(ytm),
                "duration_days": m.get("DURATION") or None,
                "lot_size": s.get("LOTSIZE") or 1,
                "volume_today": float(m.get("VALTODAY") or 0),
            }
        )
    return out


def _with_risk(rows: List[dict]) -> List[dict]:
    ofz = sorted(r["ytm"] for r in rows if r["kind"] == "ofz" and r["coupon_type"] == "fixed")
    base = ofz[len(ofz) // 2] if ofz else 15.0
    result = []
    for r in rows:
        if r["kind"] == "ofz":
            r["risk"] = "safe"
        elif r["ytm"] > YIELD_CEILING:
            continue
        elif r["list_level"] == 1 and r["ytm"] - base <= MODERATE_SPREAD:
            r["risk"] = "moderate"
        else:
            r["risk"] = "high"
        result.append(r)
    return result


async def get_bond_universe() -> dict:
    """Рублёвые ОФЗ и корпоративные облигации с ценой, доходностью и купонами (кэш 30 минут)."""
    async with _lock:
        if _cache["rows"] and time.monotonic() - float(_cache["at"]) < _TTL:
            return {"bonds": _cache["rows"], "updated_at": _cache.get("updated_at")}
        async with httpx.AsyncClient(verify=ssl_context(), timeout=20.0, follow_redirects=True) as client:
            results = await asyncio.gather(_board(client, "TQOB"), _board(client, "TQCB"), return_exceptions=True)
        rows: List[dict] = []
        for res in results:
            if isinstance(res, list):
                rows.extend(res)
        if not rows:
            return {"bonds": _cache["rows"], "updated_at": _cache.get("updated_at")}
        # неликвидные выпуски без сделок за день в подборку не берём
        rows = [r for r in rows if r["volume_today"] > 0 or r["kind"] == "ofz"]
        rows = _with_risk(rows)
        _cache.update(at=time.monotonic(), rows=rows, updated_at=datetime.utcnow().isoformat(timespec="seconds") + "Z")
        return {"bonds": rows, "updated_at": _cache["updated_at"]}
