from sqlalchemy import Boolean, Column, Integer, String, Numeric, ForeignKey, DateTime, true
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.db.base_class import Base

class Account(Base):
    __tablename__ = "accounts"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    type = Column(String, nullable=False)  # bank, savings, cash, investment, etc.
    balance = Column(Numeric, default=0)
    currency = Column(String, default="USD", nullable=False)
    provider = Column(String, nullable=True)  # банк или брокер
    interest_rate = Column(Numeric, nullable=True)  # ставка по накопительному счёту, % годовых
    include_in_total = Column(Boolean, nullable=False, default=True, server_default=true())  # учитывать в общем капитале
    
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    user = relationship("User", back_populates="accounts")
    
    transactions = relationship("Transaction", back_populates="account", cascade="all, delete-orphan", foreign_keys="[Transaction.account_id]")
    
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now(), server_default=func.now())
