"""
Выплаты по паям фондов МосБиржи (ЗПИФ, интервальные ПИФ), торгующимся под ISIN.

Ни бесплатный ISS, ни Smart-Lab не отдают выплаты по паям, поэтому источник —
страницы фондов investfunds.ru (таблица «История выплат»: период, дата выплаты,
дата фиксации реестра, сумма на пай). Поиск по сайту закрыт robots.txt, поэтому
соответствие «ISIN → страница фонда» собирается двумя путями:

* пользователь вставляет ссылку на страницу фонда — страница проверяется,
  ISIN на ней должен совпасть с бумагой;
* фоновый обход карты сайта (sitemap) с паузой Crawl-delay из robots.txt.
  Обход идёт, только пока есть фонды, которые ищут пользователи, читает лишь
  начало страницы (до заголовка с ISIN) и сохраняет каждую проверенную страницу
  в ``fund_sources`` — после перезапуска он продолжается с места остановки.

Данные публичные и общие для всех: в справочник не попадает ничего о пользователях.
"""

from __future__ import annotations

import asyncio
import logging
import re
import time
from datetime import datetime, timezone
from typing import Dict, List, Optional, Set, Tuple

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.http import ssl_context
from app.db.session import AsyncSessionLocal
from app.models.fund_source import FundSource
from app.services.moex_dividends import Dividend, _clean, _parse_date

log = logging.getLogger(__name__)

BASE = "https://investfunds.ru"
SOURCE = "investfunds.ru"
UA = "PlutusBot/1.0 (+self-hosted personal finance app; respects robots.txt)"
CRAWL_DELAY = 2.0  # investfunds.ru/robots.txt: Crawl-delay: 2
PAGE_TTL = 12 * 60 * 60
MISS_RETRY = 24 * 60 * 60  # фонд не нашёлся за полный проход — снова ищем не раньше чем через сутки
FAIL_COOLDOWN = 10 * 60  # сайт недоступен — пауза перед новой попыткой обхода
HEAD_LIMIT = 200_000
KIND_TTL = 7 * 24 * 60 * 60

MOEX_FUND_ISIN = re.compile(r"^RU000[A-Z0-9]{7}$")
_ISIN_RE = re.compile(r"\b([A-Z]{2}[A-Z0-9]{9}[0-9])\b")
_H1_RE = re.compile(r"<h1[^>]*>(.*?)</h1>", re.S)
_ISIN_ITEM_RE = re.compile(r'<span class="name">\s*ISIN\s*</span>\s*<div class="value">\s*([A-Z0-9]{12})\s*</div>')
_TABLE_RE = re.compile(r'<table class="[^"]*\bdividends_table\b[^"]*"[^>]*>(.*?)</table>', re.S)
_ROW_RE = re.compile(r"<tr[^>]*>(.*?)</tr>", re.S)
_CELL_RE = re.compile(r"<t([dh])[^>]*>(.*?)</t[dh]>", re.S)
_AMOUNT_CUR_RE = re.compile(r",\s*([A-Z]{3})\s*$")
_LINK_RE = re.compile(r"^(?:https?://)?(?:www\.)?investfunds\.ru/funds/(\d{1,7})/?(?:[?#].*)?$", re.I)
_LOC_RE = re.compile(r"<loc>\s*https://investfunds\.ru/funds/(\d{1,7})/\s*</loc>")
_SITEMAP_RE = re.compile(r"<loc>\s*(https://investfunds\.ru/sitemap_funds_\d+\.xml)\s*</loc>")


class FundLinkError(ValueError):
    """Ссылку нельзя привязать: ``code`` — bad_link | not_found | isin_mismatch."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def page_url(fund_id: int) -> str:
    return f"{BASE}/funds/{fund_id}/"


def parse_link(raw: str) -> Optional[int]:
    raw = raw.strip()
    if raw.isdigit() and len(raw) <= 7:
        return int(raw)
    m = _LINK_RE.match(raw)
    return int(m.group(1)) if m else None


def parse_fund_isin(html: str) -> Optional[str]:
    """ISIN паёв со страницы фонда: строка «ISIN» в параметрах или конец заголовка."""
    m = _ISIN_ITEM_RE.search(html)
    if m:
        return m.group(1)
    h = _H1_RE.search(html)
    if h:
        found = _ISIN_RE.findall(_clean(h.group(1)))
        if found:
            return found[-1]
    return None


def _number(raw: str) -> Optional[float]:
    num = re.sub(r"[\s\xa0]", "", raw).replace(",", ".")
    try:
        value = float(num)
    except ValueError:
        return None
    return value if value > 0 else None


def parse_fund_payouts(html: str) -> List[Dividend]:
    """Таблица «История выплат»: [период, дата выплаты, дата фиксации, сумма, доходность]."""
    table = _TABLE_RE.search(html)
    if not table:
        return []
    currency = "RUB"
    out: Dict[str, Dividend] = {}
    for row in _ROW_RE.findall(table.group(1)):
        cells = _CELL_RE.findall(row)
        if any(kind == "h" for kind, _ in cells):
            if len(cells) > 3:
                m = _AMOUNT_CUR_RE.search(_clean(cells[3][1]))
                if m:
                    currency = m.group(1)
            continue
        texts = [_clean(c) for _, c in cells]
        if len(texts) < 4:
            continue
        # дата фиксации — как у дивидендов акций (дата отсечки); иначе дата выплаты
        date = _parse_date(texts[2]) or _parse_date(texts[1])
        value = _number(texts[3])
        if date and value:
            out[date] = Dividend(date=date, value=value, currency=currency)
    return sorted(out.values(), key=lambda d: d.date)


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(verify=ssl_context(), timeout=15.0, follow_redirects=True, headers={"User-Agent": UA})


async def _fetch(client: httpx.AsyncClient, fund_id: int, head_only: bool) -> Tuple[int, str]:
    """(HTTP-статус, HTML). ``head_only`` — читаем только начало страницы, до заголовка с ISIN."""
    url = page_url(fund_id)
    if not head_only:
        resp = await client.get(url)
        return resp.status_code, resp.content.decode("utf-8", errors="replace") if resp.status_code == 200 else ""
    async with client.stream("GET", url) as resp:
        if resp.status_code != 200:
            return resp.status_code, ""
        buf = bytearray()
        async for chunk in resp.aiter_bytes():
            buf += chunk
            if b"</h1>" in buf or len(buf) > HEAD_LIMIT:
                break
        return 200, buf.decode("utf-8", errors="replace")


# ---------- является ли бумага паем фонда (MOEX ISS) ----------

_kinds: Dict[str, Tuple[float, bool]] = {}


async def is_moex_fund(secid: str) -> bool:
    """Пай ПИФ на МосБирже (группа stock_ppif). Бумаги под ISIN бывают и облигациями."""
    secid = secid.strip().upper()
    if not MOEX_FUND_ISIN.match(secid):
        return False
    hit = _kinds.get(secid)
    if hit and time.monotonic() - hit[0] < KIND_TTL:
        return hit[1]
    url = f"https://iss.moex.com/iss/securities/{secid}.json"
    try:
        async with httpx.AsyncClient(verify=ssl_context(), timeout=10.0) as client:
            resp = await client.get(url, params={"iss.only": "description", "iss.meta": "off"})
        if resp.status_code != 200:
            return False
        block = resp.json().get("description") or {}
        cols = block.get("columns") or []
        ni, vi = cols.index("name"), cols.index("value")
        desc = {row[ni]: row[vi] for row in block.get("data") or []}
    except (httpx.HTTPError, ValueError, KeyError, AttributeError):
        return False
    fund = desc.get("GROUP") == "stock_ppif" or str(desc.get("TYPE") or "").endswith("_ppif")
    if len(_kinds) > 2000:
        _kinds.clear()
    _kinds[secid] = (time.monotonic(), fund)
    return fund


# ---------- выплаты со страницы фонда ----------

_pages: Dict[int, Tuple[float, List[Dividend]]] = {}


async def payouts_for_page(fund_id: int) -> List[Dividend]:
    now = time.monotonic()
    cached = _pages.get(fund_id)
    if cached and now - cached[0] < PAGE_TTL:
        return cached[1]
    try:
        async with _client() as client:
            status, html = await _fetch(client, fund_id, head_only=False)
    except httpx.HTTPError:
        return cached[1] if cached else []
    payouts = parse_fund_payouts(html) if status == 200 else []
    if len(_pages) > 500:
        _pages.pop(next(iter(_pages)))
    _pages[fund_id] = (now, payouts)
    return payouts


async def _fund_id_for(db: AsyncSession, isin: str) -> Optional[int]:
    stmt = select(FundSource.fund_id).where(FundSource.isin == isin).order_by(FundSource.checked_at.desc()).limit(1)
    return (await db.execute(stmt)).scalar_one_or_none()


async def _save(db: AsyncSession, fund_id: int, isin: Optional[str]) -> None:
    await db.merge(FundSource(fund_id=fund_id, isin=isin, checked_at=datetime.now(timezone.utc)))
    await db.commit()


# ---------- фоновый поиск страницы фонда по карте сайта ----------

_sessions = AsyncSessionLocal  # подменяется в тестах
_wanted: Set[str] = set()
_missed: Dict[str, float] = {}
_progress = {"done": 0, "total": 0}
_task: Optional[asyncio.Task] = None
_cooldown_until = 0.0


def lookup_state(isin: str) -> dict:
    if isin in _missed:
        return {"state": "not_found"}
    state: dict = {"state": "searching"}
    if _progress["total"]:
        state.update(done=_progress["done"], total=_progress["total"])
    return state


def _want(isin: str) -> None:
    global _task
    missed = _missed.get(isin)
    if missed is not None:
        if time.monotonic() - missed < MISS_RETRY:
            return
        _missed.pop(isin, None)
    _wanted.add(isin)
    if (_task is None or _task.done()) and time.monotonic() >= _cooldown_until:
        _task = asyncio.create_task(_crawl())


async def _sitemap_ids(client: httpx.AsyncClient) -> List[int]:
    resp = await client.get(f"{BASE}/sitemap.xml")
    if resp.status_code != 200:
        return []
    ids: List[int] = []
    for url in _SITEMAP_RE.findall(resp.text):
        await asyncio.sleep(CRAWL_DELAY)
        part = await client.get(url)
        if part.status_code == 200:
            ids.extend(int(x) for x in _LOC_RE.findall(part.text))
    return ids


async def _crawl() -> None:
    global _cooldown_until
    failures = 0
    try:
        async with _client() as client:
            ids = await _sitemap_ids(client)
            if not ids:
                _cooldown_until = time.monotonic() + FAIL_COOLDOWN
                return
            async with _sessions() as db:
                checked = set((await db.execute(select(FundSource.fund_id))).scalars().all())
            # новые фонды (большие номера) — первыми: свежие ЗПИФ ищут чаще
            todo = sorted(set(ids) - checked, reverse=True)
            _progress.update(done=len(set(ids)) - len(todo), total=len(set(ids)))
            for fund_id in todo:
                if not _wanted:
                    return
                await asyncio.sleep(CRAWL_DELAY)
                try:
                    status, html = await _fetch(client, fund_id, head_only=True)
                except httpx.HTTPError:
                    status, html = 0, ""
                if status == 0 or status == 429 or status >= 500:
                    failures += 1
                    if failures >= 5:
                        _cooldown_until = time.monotonic() + FAIL_COOLDOWN
                        return
                    await asyncio.sleep(CRAWL_DELAY * 5)
                    continue
                failures = 0
                isin = parse_fund_isin(html) if status == 200 else None
                async with _sessions() as db:
                    await _save(db, fund_id, isin)
                _progress["done"] += 1
                if isin:
                    _wanted.discard(isin)
            # проверены все страницы каталога: остальных фондов на сайте нет
            now = time.monotonic()
            for isin in _wanted:
                _missed[isin] = now
            _wanted.clear()
    except Exception:  # обход не должен ронять приложение
        log.exception("investfunds crawl failed")
        _cooldown_until = time.monotonic() + FAIL_COOLDOWN


# ---------- публичные функции ----------

async def fund_payouts(db: AsyncSession, isin: str) -> Tuple[List[Dividend], dict]:
    """Выплаты пая и состояние поиска страницы фонда: found | searching | not_found."""
    fund_id = await _fund_id_for(db, isin)
    if fund_id is None:
        _want(isin)
        return [], lookup_state(isin)
    return await payouts_for_page(fund_id), {"state": "found", "page": page_url(fund_id)}


async def link_fund_page(db: AsyncSession, isin: str, raw_link: str) -> Tuple[int, List[Dividend]]:
    """Привязать страницу фонда, которую указал пользователь (ISIN на странице должен совпасть)."""
    fund_id = parse_link(raw_link)
    if fund_id is None:
        raise FundLinkError("bad_link")
    async with _client() as client:
        status, html = await _fetch(client, fund_id, head_only=False)
    if status != 200:
        raise FundLinkError("not_found")
    if parse_fund_isin(html) != isin:
        raise FundLinkError("isin_mismatch")
    await _save(db, fund_id, isin)
    payouts = parse_fund_payouts(html)
    _pages[fund_id] = (time.monotonic(), payouts)
    _wanted.discard(isin)
    _missed.pop(isin, None)
    return fund_id, payouts
