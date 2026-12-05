from sqlalchemy import Column, DateTime, Integer, String
from sqlalchemy.sql import func

from app.db.base_class import Base


class FundSource(Base):
    """Публичный справочник: страница фонда на investfunds.ru → ISIN паёв (без данных пользователей).

    Строка пишется для каждой проверенной страницы, даже если ISIN у фонда нет:
    так обход каталога продолжается с места остановки и не повторяется.
    """

    __tablename__ = "fund_sources"

    fund_id = Column(Integer, primary_key=True, autoincrement=False)
    isin = Column(String(12), nullable=True, index=True)
    checked_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
