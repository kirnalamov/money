import time
from typing import Dict, List, Literal, Optional, Tuple

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_active_user
from app.db.session import get_db
from app.models.user import User
from app.services import fund_payouts as funds

from app.services.logos import get_logo
from app.services.market_prices import get_bond_info, get_history, get_quotes, get_us_dividends
from app.services.moex_dividends import get_dividends
from app.services.bond_screener import get_bond_universe
from app.services.security_search import search_securities

router = APIRouter()


class DividendOut(BaseModel):
    date: str
    value: float
    currency: str


class FundLookupOut(BaseModel):
    """Где искать выплаты пая фонда: страница найдена, ищется по каталогу или её нет."""
    state: Literal["found", "searching", "not_found"]
    page: Optional[str] = None
    done: Optional[int] = None
    total: Optional[int] = None


class DividendsResponse(BaseModel):
    secid: str
    source: str
    dividends: List[DividendOut]
    fund: Optional[FundLookupOut] = None


@router.get("/dividends/{secid}", response_model=DividendsResponse)
async def read_dividends(secid: str, db: AsyncSession = Depends(get_db)) -> DividendsResponse:
    """Публичная история выплат по бумаге МосБиржи (без данных пользователя).

    Акции — Smart-Lab; паи фондов под ISIN (ЗПИФ, интервальные ПИФ) — investfunds.ru.
    """
    key = secid.strip().upper()
    if await funds.is_moex_fund(key):
        payouts, info = await funds.fund_payouts(db, key)
        return DividendsResponse(
            secid=key,
            source=funds.SOURCE,
            dividends=[DividendOut(**d.__dict__) for d in payouts],
            fund=FundLookupOut(**info),
        )
    dividends = await get_dividends(secid)
    return DividendsResponse(
        secid=key,
        source="smart-lab.ru",
        dividends=[DividendOut(**d.__dict__) for d in dividends],
    )


class FundLinkIn(BaseModel):
    url: str = Field(min_length=1, max_length=300)


_link_calls: Dict[int, float] = {}


@router.put("/fund-source/{isin}", response_model=DividendsResponse)
async def set_fund_source(
    isin: str,
    body: FundLinkIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
) -> DividendsResponse:
    """Привязать к паю фонда его страницу на investfunds.ru (ISIN на странице должен совпасть).

    Справочник общий: ссылка не связана с пользователем и помогает всем, у кого этот фонд.
    """
    key = isin.strip().upper()
    if not funds.MOEX_FUND_ISIN.match(key):
        raise HTTPException(status_code=422, detail="bad_isin")
    now = time.monotonic()
    if now - _link_calls.get(user.id, 0.0) < 3.0:
        raise HTTPException(status_code=429, detail="too_many_requests")
    _link_calls[user.id] = now
    try:
        fund_id, payouts = await funds.link_fund_page(db, key, body.url)
    except funds.FundLinkError as exc:
        raise HTTPException(status_code=422, detail=exc.code)
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="source_unavailable")
    return DividendsResponse(
        secid=key,
        source=funds.SOURCE,
        dividends=[DividendOut(**d.__dict__) for d in payouts],
        fund=FundLookupOut(state="found", page=funds.page_url(fund_id)),
    )


@router.get("/us-dividends/{symbol}", response_model=DividendsResponse)
async def read_us_dividends(symbol: str) -> DividendsResponse:
    """История дивидендов по бумагам США (Yahoo Finance), на одну бумагу."""
    dividends = await get_us_dividends(symbol)
    return DividendsResponse(
        secid=symbol.strip().upper(),
        source="yahoo",
        dividends=[DividendOut(**d) for d in dividends],
    )


@router.get("/logo/{symbol}")
async def read_logo(
    symbol: str,
    hint: str = Query("global", pattern="^(moex|global|crypto)$"),
) -> Response:
    """Логотип бумаги (проксируется и кэшируется); 404, если логотипа нет."""
    logo = await get_logo(symbol, hint)
    if logo is None:
        raise HTTPException(status_code=404, detail="Logo not found")
    body, content_type = logo
    return Response(
        content=body,
        media_type=content_type,
        headers={"Cache-Control": "public, max-age=604800"},
    )


class QuoteOut(BaseModel):
    symbol: str
    price: float
    currency: str
    source: str


class PricesResponse(BaseModel):
    prices: Dict[str, QuoteOut]


@router.get("/prices", response_model=PricesResponse)
async def read_prices(
    q: str = Query(
        ...,
        max_length=600,
        description="Список вида SBER:moex,VOO:global,BTC:crypto (hint: moex|global|crypto)",
    ),
) -> PricesResponse:
    """Текущие котировки из публичных источников (MOEX / Binance / Yahoo)."""
    items: List[Tuple[str, str]] = []
    for part in q.split(",")[:30]:
        bits = part.strip().split(":")
        if not bits or not bits[0]:
            continue
        hint = bits[1].strip().lower() if len(bits) > 1 else "global"
        if hint not in ("moex", "global", "crypto"):
            hint = "global"
        items.append((bits[0], hint))
    quotes = await get_quotes(items)
    return PricesResponse(prices={k: QuoteOut(**v) for k, v in quotes.items()})


class FoundOut(BaseModel):
    symbol: str
    name: str
    hint: str
    asset_class: str
    exchange: str


class SearchResponse(BaseModel):
    results: List[FoundOut]


@router.get("/search", response_model=SearchResponse)
async def search(q: str = Query(..., min_length=1, max_length=40, description="Тикер или название бумаги")) -> SearchResponse:
    """Подходящие бумаги (МосБиржа, мировые рынки, крипто) для выбора пользователем."""
    return SearchResponse(results=[FoundOut(**item) for item in await search_securities(q)])


class BondOut(BaseModel):
    secid: str
    name: str
    currency: str
    face_value: float
    price_pct: float
    price: float
    accrued_interest: float
    coupon_value: float | None = None
    coupon_period: int | None = None
    next_coupon: str | None = None
    maturity: str | None = None


@router.get("/bond/{secid}", response_model=BondOut)
async def read_bond(secid: str) -> BondOut:
    """Облигация: цена в валюте, НКД, купон и ближайшая выплата."""
    info = await get_bond_info(secid)
    if not info:
        raise HTTPException(status_code=404, detail="Bond not found")
    return BondOut(**info)


class CloseOut(BaseModel):
    date: str
    close: float


class HistoryResponse(BaseModel):
    history: Dict[str, List[CloseOut]]


@router.get("/history", response_model=HistoryResponse)
async def read_history(
    q: str = Query(..., max_length=600, description="Список вида SBER:moex,VOO:global,BTC:crypto"),
    days: int = Query(100, ge=7, le=1900, description="Глубина истории в днях; больше ~400 — недельные свечи"),
) -> HistoryResponse:
    """Цены закрытия за ``days`` дней (по умолчанию ~3 месяца) для изменения за период и графиков."""
    items: List[Tuple[str, str]] = []
    for part in q.split(",")[:30]:
        bits = part.strip().split(":")
        if not bits or not bits[0]:
            continue
        hint = bits[1].strip().lower() if len(bits) > 1 else "global"
        items.append((bits[0], hint if hint in ("moex", "global", "crypto") else "global"))
    return HistoryResponse(history=await get_history(items, days))


@router.get("/bonds")
async def read_bonds() -> dict:
    """Рублёвые облигации МосБиржи для подбора: цена, доходность, купоны, оценка риска (без данных пользователя)."""
    return await get_bond_universe()
