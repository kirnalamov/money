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
            prefs = {"plutus-tax-settings": {"tax": 15, "commission": 0.1}, "plutus-category-kinds": {"food": "out"}, "plutus-notifications": {"lim-over-1": "read"}}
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

    def row(secid, kind, ytm, level=1, ctype="fixed"):
        return {"secid": secid, "name": secid, "kind": kind, "list_level": level, "coupon_type": ctype, "ytm": ytm, "volume_today": 1000.0}

    async def fake_board(client, board):
        if board == "TQOB":
            return [row("OFZ1", "ofz", 15.0), row("OFZ2", "ofz", 16.0), row("OFZ3", "ofz", 17.0)]
        return [
            row("CORP1", "corp", 19.0),
            row("CORP2", "corp", 19.0, level=3),
            row("CORP3", "corp", 30.0),
            row("JUNK", "corp", 80.0, level=3),
            {**row("DEAD", "corp", 18.0), "volume_today": 0.0},
        ]

    monkeypatch.setattr(bs, "_board", fake_board)
    bs._cache.update(at=0.0, rows=[])
    risk = {r["secid"]: r["risk"] for r in asyncio.run(bs.get_bond_universe())["bonds"]}
    assert risk == {"OFZ1": "safe", "OFZ2": "safe", "OFZ3": "safe", "CORP1": "moderate", "CORP2": "high", "CORP3": "high"}

