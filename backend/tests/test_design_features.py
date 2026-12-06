import os
import asyncio

os.environ.setdefault("SECRET_KEY", "test-secret-key-with-at-least-32-characters")
os.environ.setdefault("POSTGRES_SERVER", "localhost")
os.environ.setdefault("POSTGRES_USER", "test")
os.environ.setdefault("POSTGRES_PASSWORD", "test")
os.environ.setdefault("POSTGRES_DB", "test")
os.environ.setdefault("DATABASE_URL", "sqlite+aiosqlite:///:memory:")

from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.db.base import Base
from app.db.session import get_db
from app.main import app


def test_recurring_flag_and_preferences():
    asyncio.run(check_features())


async def check_features():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async def db_override():
        async with sessions() as session:
            yield session

    async def allow():
        return None

    app.dependency_overrides[get_db] = db_override
    for route in app.routes:
        if hasattr(route, "dependant"):
            for dependency in route.dependant.dependencies:
                if getattr(dependency.call, "__name__", "") == "rate_limiter":
                    app.dependency_overrides[dependency.call] = allow
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            response = await client.post("/api/v1/auth/register", json={"username": "carol", "email": "carol@example.com", "password": "Password123"})
            assert response.status_code == 201, response.text
            login = await client.post("/api/v1/auth/login", data={"username": "carol", "password": "Password123"})
            headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
            account = (await client.get("/api/v1/accounts/", headers=headers)).json()[0]

            # флаг «регулярная/обязательная» сохраняется и возвращается
            created = await client.post("/api/v1/transactions/", headers=headers, json={"accountId": account["id"], "type": "expense", "amount": 10, "category": "Housing", "isRecurring": True})
            assert created.status_code == 200, created.text
            assert created.json()["isRecurring"] is True
            plain = await client.post("/api/v1/transactions/", headers=headers, json={"accountId": account["id"], "type": "expense", "amount": 5, "category": "Food"})
            assert plain.json()["isRecurring"] is False
            listing = (await client.get("/api/v1/transactions/", headers=headers)).json()
            assert {item["category"]: item["isRecurring"] for item in listing} == {"Housing": True, "Food": False}
            updated = await client.put(f"/api/v1/transactions/{plain.json()['id']}", headers=headers, json={"isRecurring": True})
            assert updated.json()["isRecurring"] is True

            # накопительный счёт: ставка и банк сохраняются
            made = await client.post("/api/v1/accounts/", headers=headers, json={"name": "Vault", "type": "savings", "balance": 1000, "provider": "Tinkoff", "interest_rate": 12.5})
            assert made.status_code == 201 or made.status_code == 200, made.text
            assert made.json()["interest_rate"] == 12.5 and made.json()["provider"] == "Tinkoff"
            bad = await client.post("/api/v1/accounts/", headers=headers, json={"name": "Bad", "type": "savings", "interest_rate": 500})
            assert bad.status_code == 422
            changed = await client.put(f"/api/v1/accounts/{made.json()['id']}", headers=headers, json={"interest_rate": None, "provider": ""})
            assert changed.json()["interest_rate"] is None
            # «Учитывать в общем балансе»: по умолчанию да, можно выключить
            assert made.json()["include_in_total"] is True
            hidden = await client.put(f"/api/v1/accounts/{made.json()['id']}", headers=headers, json={"include_in_total": False})
            assert hidden.json()["include_in_total"] is False
            kept = await client.put(f"/api/v1/accounts/{made.json()['id']}", headers=headers, json={"include_in_total": None, "name": "Vault 2"})
            assert kept.status_code == 200 and kept.json()["include_in_total"] is False

            # настройки интерфейса
            assert (await client.get("/api/v1/user-items/preferences", headers=headers)).json() == {}
            prefs = {"plutus-tax-settings": {"tax": 15, "commission": 0.1}, "plutus-category-kinds": {"food": "out"}, "plutus-notifications": {"lim-over-1": "read"}, "plutus-bond-plan": {"amount": 2000, "day": 15, "months": {"2026-12": {"bought": {"SU26242RMFS3": [2, 1800]}}}}}
            saved = await client.put("/api/v1/user-items/preferences", headers=headers, json=prefs)
            assert saved.status_code == 200, saved.text
            assert (await client.get("/api/v1/user-items/preferences", headers=headers)).json() == prefs
            assert (await client.put("/api/v1/user-items/preferences", headers=headers, json={"evil": {}})).status_code == 422
            assert (await client.put("/api/v1/user-items/preferences", headers=headers, json={"plutus-tax-settings": "x"})).status_code == 422
            items = (await client.get("/api/v1/user-items/", headers=headers)).json()
            assert set(items) == {"limits", "positions", "recurringExpenses", "trades"}

            # журнал сделок: точки входа/выхода на графике бумаги
            trade = {"id": "t1", "symbol": "SBER", "side": "buy", "quantity": 10, "price": 250.5, "currency": "RUB", "accountId": account["id"], "date": "2026-01-15"}
            saved = await client.put("/api/v1/user-items/trades/t1", headers=headers, json=trade)
            assert saved.status_code == 200, saved.text
            assert (await client.get("/api/v1/user-items/", headers=headers)).json()["trades"] == [trade]
            assert (await client.put("/api/v1/user-items/trades/t2", headers=headers, json={**trade, "id": "t2", "accountId": 999999})).status_code == 403
            assert (await client.put("/api/v1/user-items/trades/t3", headers=headers, json={**trade, "id": "t3", "side": "short"})).status_code == 422
            assert (await client.put("/api/v1/user-items/trades/t4", headers=headers, json={**trade, "id": "t5"})).status_code == 422
    finally:
        app.dependency_overrides.clear()
        await engine.dispose()


def test_security_search_ranking_and_merge(monkeypatch):
    from app.services import security_search as ss

    async def fake_moex(client, q):
        return [
            {"symbol": "SBERP", "name": "Сбербанк-п", "hint": "moex", "asset_class": "stock", "exchange": "МосБиржа"},
            {"symbol": "SBER", "name": "Сбербанк", "hint": "moex", "asset_class": "stock", "exchange": "МосБиржа"},
        ]

    async def fake_yahoo(client, q):
        return [{"symbol": "SBRCY", "name": "Sberbank ADR", "hint": "global", "asset_class": "stock", "exchange": "OTC"}]

    async def fake_crypto(client, q):
        return []

    monkeypatch.setattr(ss, "_search_moex", fake_moex)
    monkeypatch.setattr(ss, "_search_yahoo", fake_yahoo)
    monkeypatch.setattr(ss, "_search_crypto", fake_crypto)
    ss._CACHE.clear()
    result = asyncio.run(ss.search_securities("sber"))
    assert [item["symbol"] for item in result] == ["SBER", "SBERP", "SBRCY"]
    assert asyncio.run(ss.search_securities("  ")) == []


def test_bond_universe_risk_levels(monkeypatch):
    from app.services import bond_screener as bs

    def row(secid, kind, ytm, level=1, ctype="fixed", dur=365):
        return {
            "secid": secid, "name": secid, "kind": kind, "list_level": level, "coupon_type": ctype, "ytm": ytm,
            "volume_today": 1000.0, "duration_days": dur, "maturity": "2030-01-01", "offer_date": None, "coupon_period": 182,
        }

    async def fake_board(client, board):
        if board == "TQOB":
            return [row("OFZ1", "ofz", 15.0), row("OFZ2", "ofz", 16.0, dur=1825)]
        return [
            row("CORP1", "corp", 15.8),  # спред 0,8 к КБД 15% → AAA
            row("CORP2", "corp", 18.0, level=3),  # спред 3 → A, но 3-й уровень листинга → «доходный»
            row("CORP3", "corp", 21.0),  # спред 6 → BBB
            row("FLOAT", "corp", 17.0, ctype="floater", dur=900),  # флоатер сравнивается с короткой ставкой 14%
            row("JUNK", "corp", 80.0, level=3),  # выше потолка доходности — исключается
            row("DIST", "corp", 34.0),  # спред 19 → B
            {**row("DEAD", "corp", 18.0), "volume_today": 0.0},  # без оборота — исключается
        ]

    async def fake_curve(client):
        return [(0.25, 14.0), (1.0, 15.0), (5.0, 17.0)], "2026-12-04"

    async def fake_issuers(client):
        return {"CORP1": (7, 'Публичное акционерное общество "Пример"')}

    monkeypatch.setattr(bs, "_board", fake_board)
    monkeypatch.setattr(bs, "_curve", fake_curve)
    monkeypatch.setattr(bs, "_issuer_map", fake_issuers)
    bs._cache.update(at=0.0, rows=[])
    universe = asyncio.run(bs.get_bond_universe())
    rows = {r["secid"]: r for r in universe["bonds"]}
    assert set(rows) == {"OFZ1", "OFZ2", "CORP1", "CORP2", "CORP3", "FLOAT", "DIST"}
    assert {k: r["rating"] for k, r in rows.items()} == {
        "OFZ1": "SOV", "OFZ2": "SOV", "CORP1": "AAA", "CORP2": "A", "CORP3": "BBB", "FLOAT": "A", "DIST": "B",
    }
    assert {k: r["risk"] for k, r in rows.items()} == {
        "OFZ1": "safe", "OFZ2": "safe", "CORP1": "moderate", "CORP2": "high", "CORP3": "high", "FLOAT": "moderate", "DIST": "high",
    }
    assert rows["CORP1"]["spread"] == 0.8 and rows["CORP1"]["g_yield"] == 15.0
    assert rows["OFZ2"]["g_yield"] == 17.0  # дюрация 5 лет → точка КБД 5 лет
    assert rows["CORP1"]["issuer"] == "Пример" and rows["CORP1"]["issuer_id"] == "7"
    assert rows["CORP3"]["issuer_id"] == "n:corp"  # без справочника — по названию выпуска
    assert rows["DIST"]["pd"] > rows["CORP3"]["pd"] > rows["CORP1"]["pd"] > 0
    assert universe["curve"][0] == {"t": 0.25, "y": 14.0} and universe["lgd"] == bs.LGD


def test_bond_helpers():
    from app.services import bond_screener as bs

    curve = [(1.0, 10.0), (3.0, 14.0)]
    assert bs.curve_yield(curve, 0.5) == 10.0
    assert bs.curve_yield(curve, 2.0) == 12.0
    assert bs.curve_yield(curve, 9.0) == 14.0
    assert bs.implied_rating(-0.5)[0] == "AAA"
    assert bs.implied_rating(11.5)[0] == "B"
    assert bs.implied_rating(25.0)[0] == "D"
    assert bs.short_issuer("Банк ВТБ (публичное акционерное общество)") == "Банк ВТБ"
    assert bs.short_issuer("ПАО Газпром нефть") == "Газпром нефть"
    assert bs._issuer_stem("ГТЛК 1P-05") == "ГТЛК"



FUND_PAGE = """
<html><body>
<h1 class="widget_info_ttl">ЗПИФ: Парус-Нордвей (Парус Управление Активами), 4570-СД, RU000A104KU3</h1>
<ul class="param_list"><li class="item"><span class="name">ISIN</span> <div class="value">RU000A104KU3</div></li></ul>
<table class="table table_data dividends_table full" border="0">
<thead><tr><th>Период</th><th>Дата выплаты</th><th>Дата фиксации</th><th class="text_right">Сумма, RUB</th><th class="text_right">Доходность</th></tr></thead>
<tbody>
<tr ><td>Сентябрь 2026 </td><td>12.10.2026</td><td>30.09.2026</td><td class="text_right">12.67</td><td class="text_right">0.98</td></tr>
<tr ><td>Декабрь 2025 </td><td>22.01.2026</td><td>30.12.2025</td><td class="text_right">12,5</td><td class="text_right">1.03</td></tr>
<tr ><td>Пусто</td><td>—</td><td>—</td><td class="text_right">—</td><td></td></tr>
</tbody></table></body></html>
"""


def test_fund_page_parsing():
    from app.services import fund_payouts as fp

    assert fp.parse_fund_isin(FUND_PAGE) == "RU000A104KU3"
    assert fp.parse_fund_isin('<h1 class="x">ЗПИФ: Фонд, 1-СД, RU000A108UH0</h1>') == "RU000A108UH0"
    assert fp.parse_fund_isin("<h1>Без ISIN</h1>") is None
    payouts = fp.parse_fund_payouts(FUND_PAGE)
    assert [(p.date, p.value, p.currency) for p in payouts] == [("2025-12-30", 12.5, "RUB"), ("2026-09-30", 12.67, "RUB")]
    assert fp.parse_fund_payouts("<p>нет таблицы</p>") == []
    assert fp.parse_link("https://investfunds.ru/funds/7295/") == 7295
    assert fp.parse_link("investfunds.ru/funds/7295") == 7295
    assert fp.parse_link(" 7295 ") == 7295
    assert fp.parse_link("https://evil.example/funds/7295/") is None
    assert fp.parse_link("https://investfunds.ru/stocks/1/") is None


def test_fund_payout_endpoints(monkeypatch):
    asyncio.run(check_fund_endpoints(monkeypatch))


async def check_fund_endpoints(monkeypatch):
    from app.services import fund_payouts as fp
    from app.api.api_v1.endpoints import moex as moex_ep

    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async def db_override():
        async with sessions() as session:
            yield session

    async def is_fund(secid):
        return secid.startswith("RU000A")

    fetched = []

    async def fake_fetch(client, fund_id, head_only):
        fetched.append(fund_id)
        if fund_id == 7295:
            return 200, FUND_PAGE
        if fund_id == 1:
            return 200, FUND_PAGE.replace("RU000A104KU3", "RU000A999999")
        return 404, ""

    wanted = []
    monkeypatch.setattr(fp, "is_moex_fund", is_fund)
    monkeypatch.setattr(fp, "_fetch", fake_fetch)
    monkeypatch.setattr(fp, "_want", lambda isin: wanted.append(isin))
    monkeypatch.setattr(moex_ep, "_link_calls", {})
    fp._pages.clear()
    app.dependency_overrides[get_db] = db_override
    for route in app.routes:
        if hasattr(route, "dependant"):
            for dependency in route.dependant.dependencies:
                if getattr(dependency.call, "__name__", "") == "rate_limiter":
                    async def allow():
                        return None
                    app.dependency_overrides[dependency.call] = allow
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            # страница фонда ещё не известна — запускается поиск по каталогу
            first = (await client.get("/api/v1/moex/dividends/RU000A104KU3")).json()
            assert first["source"] == "investfunds.ru" and first["dividends"] == []
            assert first["fund"]["state"] == "searching" and wanted == ["RU000A104KU3"]

            # привязка ссылки — только для вошедших пользователей
            body = {"url": "https://investfunds.ru/funds/7295/"}
            assert (await client.put("/api/v1/moex/fund-source/RU000A104KU3", json=body)).status_code == 401
            await client.post("/api/v1/auth/register", json={"username": "fundy", "email": "fundy@example.com", "password": "Password123"})
            login = await client.post("/api/v1/auth/login", data={"username": "fundy", "password": "Password123"})
            headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

            wrong = await client.put("/api/v1/moex/fund-source/RU000A104KU3", headers=headers, json={"url": "https://investfunds.ru/funds/1/"})
            assert wrong.status_code == 422 and wrong.json()["detail"] == "isin_mismatch"
            moex_ep._link_calls.clear()
            bad = await client.put("/api/v1/moex/fund-source/RU000A104KU3", headers=headers, json={"url": "https://example.com/x"})
            assert bad.status_code == 422 and bad.json()["detail"] == "bad_link"
            moex_ep._link_calls.clear()
            assert (await client.put("/api/v1/moex/fund-source/SBER", headers=headers, json=body)).status_code == 422
            moex_ep._link_calls.clear()

            linked = await client.put("/api/v1/moex/fund-source/RU000A104KU3", headers=headers, json=body)
            assert linked.status_code == 200, linked.text
            assert linked.json()["fund"] == {"state": "found", "page": "https://investfunds.ru/funds/7295/", "done": None, "total": None}
            assert [d["value"] for d in linked.json()["dividends"]] == [12.5, 12.67]
            # слишком частые привязки отклоняются
            assert (await client.put("/api/v1/moex/fund-source/RU000A104KU3", headers=headers, json=body)).status_code == 429

            # теперь выплаты отдаются всем по ISIN (из кэша страницы, без повторного запроса)
            calls = len(fetched)
            again = (await client.get("/api/v1/moex/dividends/RU000A104KU3")).json()
            assert again["fund"]["state"] == "found" and len(again["dividends"]) == 2 and len(fetched) == calls
    finally:
        app.dependency_overrides.clear()
        await engine.dispose()
