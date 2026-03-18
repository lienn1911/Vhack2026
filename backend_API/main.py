from fastapi import FastAPI, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import create_engine, Column, Integer, String, Float, DateTime, func, Boolean
from sqlalchemy.orm import sessionmaker, Session, declarative_base
import datetime as dt
import math
import numpy as np
import joblib
import os
import uuid
import json
from fastapi.middleware.cors import CORSMiddleware

# =========================
# Model & Config Loading
# =========================
BASE_DIR    = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH  = os.path.join(BASE_DIR, "ml_models", "xgb_model.pkl")
CONFIG_PATH = os.path.join(BASE_DIR, "ml_models", "risk_config.json")

model = joblib.load(MODEL_PATH) if os.path.exists(MODEL_PATH) else None

if os.path.exists(CONFIG_PATH):
    with open(CONFIG_PATH, 'r') as f:
        risk_config = json.load(f)
else:
    risk_config = {'thresholds': {'BLOCK': 80, 'FLAG': 20}}

DATABASE_URL = "sqlite:///./hackathon.db"
engine       = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base         = declarative_base()

MYT_OFFSET_HOURS = 8

# =========================
# Database Models
# =========================
class UserProfile(Base):
    __tablename__ = "user_profiles"
    user_id      = Column(String, primary_key=True, index=True)
    password     = Column(String)
    custom_limit = Column(Float)
    balance      = Column(Float)
    home_lat     = Column(Float)
    home_lon     = Column(Float)
    last_ip      = Column(String, default=None)

class TransactionRecord(Base):
    __tablename__ = "transactions"
    id          = Column(Integer, primary_key=True, index=True)
    sender_id   = Column(String, index=True)
    receiver_id = Column(String, index=True)
    amount      = Column(Float)
    timestamp   = Column(DateTime, default=dt.datetime.utcnow)

class PendingTransaction(Base):
    __tablename__ = "pending_transactions"
    id          = Column(Integer, primary_key=True, index=True)
    otp_token   = Column(String, unique=True, index=True)
    sender_id   = Column(String, index=True)
    receiver_id = Column(String, index=True)
    amount      = Column(Float)
    created_at  = Column(DateTime, default=dt.datetime.utcnow)
    expires_at  = Column(DateTime, index=True)
    otp_code    = Column(String)
    consumed    = Column(Boolean, default=False)

Base.metadata.create_all(bind=engine)

# =========================
# Utilities
# =========================
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def check_and_create_demo_users(db: Session):
    # Only creates users if they don't exist yet — never overwrites balance
    demo_users = [
        {"user_id": "user1", "pw": "123456",   "bal": 1000000.0, "limit": 150000.0},
        {"user_id": "user2", "pw": "password", "bal": 500.0,     "limit": 10000.0}
    ]
    for u in demo_users:
        if not db.query(UserProfile).filter(UserProfile.user_id == u["user_id"]).first():
            db.add(UserProfile(
                user_id=u["user_id"], password=u["pw"],
                balance=u["bal"], custom_limit=u["limit"],
                home_lat=3.1390, home_lon=101.6869
            ))
    db.commit()

def get_distance(lat1, lon1, lat2, lon2):
    if None in [lat1, lon1, lat2, lon2]: return 0
    R    = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a    = math.sin(dlat/2)**2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon/2)**2
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))

def now_utc(): return dt.datetime.utcnow()
def now_myt(): return now_utc() + dt.timedelta(hours=MYT_OFFSET_HOURS)

def myt_day_window_as_utc():
    n         = now_myt()
    start_myt = n.replace(hour=0, minute=0, second=0, microsecond=0)
    start_utc = start_myt - dt.timedelta(hours=MYT_OFFSET_HOURS)
    return start_utc, start_utc + dt.timedelta(days=1)

def get_client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for", "")
    return xff.split(",")[0].strip() if xff else request.client.host

# =========================
# Request / Response Schemas
# =========================
class UserProfileOut(BaseModel):
    user_id: str; balance: float; custom_limit: float; home_lat: float; home_lon: float
    class Config: from_attributes = True

class InitUserIn(BaseModel):
    user_id: str; password: str; custom_limit: float; balance: float
    home_lat: float; home_lon: float

class AnalyzeIn(BaseModel):
    sender_id:      str
    receiver_id:    str          = "user2"
    amount:         float        = Field(gt=0)
    input_password: str
    current_lat:    float
    current_lon:    float
    override_hour:  int | None   = None
    device_risk:    float | None = 0.1
    ip_risk:        float | None = 0.1
    location_risk:  float | None = 0.0

class AnalyzeOut(BaseModel):
    action:        str
    risk_score:    int
    ml_prediction: int
    reasons:       list[str]
    audit_info:    dict
    otp_token:     str | None   = None
    new_balance:   float | None = None

class ConfirmOtpIn(BaseModel):
    otp_token: str
    otp_code:  str

# =========================
# App Setup
# =========================
app = FastAPI(title="NexusPay Hybrid Fraud Engine")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], allow_credentials=True,
    allow_methods=["*"], allow_headers=["*"]
)

@app.get("/api/v1/user/{user_id}", response_model=UserProfileOut)
def get_user(user_id: str, db: Session = Depends(get_db)):
    check_and_create_demo_users(db)
    user = db.query(UserProfile).filter(UserProfile.user_id == user_id).first()
    if not user: raise HTTPException(status_code=404, detail="User not found")
    return user

# FIX: init-user now only creates the user if they don't exist yet.
# If user already exists, balance is preserved — not overwritten.
# This prevents balance from resetting to 1,000,000 on every page load.
@app.post("/api/v1/init-user")
def init_user(payload: InitUserIn, db: Session = Depends(get_db)):
    existing = db.query(UserProfile).filter(UserProfile.user_id == payload.user_id).first()
    if existing:
        # User already exists — return current balance, do NOT overwrite anything
        return {"message": "User already exists", "balance": existing.balance}
    # First time only — create the user with starting balance
    db.add(UserProfile(
        user_id=payload.user_id,
        password=payload.password,
        custom_limit=payload.custom_limit,
        balance=payload.balance,
        home_lat=payload.home_lat,
        home_lon=payload.home_lon,
    ))
    db.commit()
    return {"message": "User created", "balance": payload.balance}

@app.post("/api/v1/analyze", response_model=AnalyzeOut)
def analyze_transaction(payload: AnalyzeIn, request: Request, db: Session = Depends(get_db)):
    check_and_create_demo_users(db)
    client_ip = get_client_ip(request)
    sender   = db.query(UserProfile).filter(UserProfile.user_id == payload.sender_id).first()
    receiver = db.query(UserProfile).filter(UserProfile.user_id == payload.receiver_id).first()

    if not sender or not receiver:
        raise HTTPException(status_code=404, detail="User information error")

    # ── Layer 1: Credential check ─────────────────────────────────────────────
    if payload.input_password != sender.password:
        return AnalyzeOut(
            action="BLOCK_TRANSACTION", risk_score=100, ml_prediction=0,
            reasons=["Security Alert: Incorrect credentials"],
            audit_info={"ip": client_ip, "distance": 0,
                        "breakdown": {"location": 0, "network": 0,
                                      "amount": 0, "behavior": 0, "device": 0, "ai": 0}}
        )

    risk_score = 0
    reasons    = []
    breakdown  = {"location": 0, "network": 0, "amount": 0, "behavior": 0, "device": 0, "ai": 0}

    ip_risk_val       = payload.ip_risk       or 0.0
    device_risk_val   = payload.device_risk   or 0.0
    location_risk_val = payload.location_risk or 0.0

    # ── Layer 2: Daily spending limit ─────────────────────────────────────────
    start_utc, end_utc = myt_day_window_as_utc()
    today_spent = db.query(
        func.coalesce(func.sum(TransactionRecord.amount), 0.0)
    ).filter(
        TransactionRecord.sender_id == payload.sender_id,
        TransactionRecord.timestamp >= start_utc,
        TransactionRecord.timestamp <  end_utc
    ).scalar() or 0.0

    if today_spent + payload.amount > sender.custom_limit:
        risk_score += 40; breakdown["amount"] += 40
        reasons.append("Daily limit exceeded")

    # ── Layer 3: Geographic distance risk ─────────────────────────────────────
    dist = get_distance(
        payload.current_lat, payload.current_lon,
        sender.home_lat,     sender.home_lon
    )
    if dist > 50:
        pts = min(60, int((dist / 100) * 10))
        risk_score += pts; breakdown["location"] += pts
        reasons.append(f"Unusual location ({int(dist)}km from home)")

    # ── Layer 4: Network / IP reputation ──────────────────────────────────────
    net_pts = 0
    if sender.last_ip and sender.last_ip != client_ip:
        net_pts += 10
        reasons.append("New network environment detected")
    if ip_risk_val > 0.3:
        net_pts += int(ip_risk_val * 40)
        reasons.append(
            "High-risk IP / Proxy detected" if ip_risk_val > 0.7
            else "Suspicious network environment"
        )
    if net_pts > 0:
        risk_score += net_pts; breakdown["network"] += net_pts

    # ── Layer 5: Behavioral anomaly ───────────────────────────────────────────
    hour    = payload.override_hour if payload.override_hour is not None else now_myt().hour
    beh_pts = 0
    if 0 <= hour <= 5:
        beh_pts += 20
        reasons.append("High-risk time window (late night)")
    if location_risk_val > 0.3:
        beh_pts += int(location_risk_val * 30)
        reasons.append("Behavioral anomaly pattern detected")
    if beh_pts > 0:
        risk_score += beh_pts; breakdown["behavior"] += beh_pts

    # ── Layer 6: Large amount trigger ─────────────────────────────────────────
    if payload.amount >= 500:
        risk_score += 50; breakdown["amount"] += 50
        reasons.append("Large amount security trigger (≥RM500)")

    # ── Layer 6b: Device integrity ────────────────────────────────────────────
    if device_risk_val > 0.3:
        dev_pts = int(device_risk_val * 40)
        risk_score += dev_pts; breakdown["device"] += dev_pts
        reasons.append(
            "Compromised device detected" if device_risk_val > 0.7
            else "Unrecognized device environment"
        )

    # ── Layer 7: XGBoost — PaySim balance pattern scoring ────────────────────
    sender_balance        = sender.balance
    insufficient_balance  = int(sender_balance < payload.amount)
    balance_exact         = int(
        sender_balance >= payload.amount and
        (sender_balance - payload.amount) < 1000
    )
    zero_balance_transfer = int(sender_balance == 0 and payload.amount > 0)
    large_zero_balance    = int(zero_balance_transfer == 1 and payload.amount > 20000)
    balance_drain_ratio   = payload.amount / (sender_balance + 1)
    dest_balance_unchanged = 0

    paysim_risk_score = 0
    if insufficient_balance:  paysim_risk_score -= 1
    if balance_exact:         paysim_risk_score += 2
    if large_zero_balance:    paysim_risk_score += 3

    ml_prediction, ai_pts = 0, 0
    if model:
        try:
            feat = np.array([[
                payload.amount,
                insufficient_balance,
                balance_exact,
                zero_balance_transfer,
                large_zero_balance,
                balance_drain_ratio,
                dest_balance_unchanged,
                paysim_risk_score,
            ]])
            proba         = model.predict_proba(feat)[0][1]
            ml_prediction = 1 if proba > 0.5 else 0
            ai_pts        = int(proba * 100) // 2
            risk_score   += ai_pts
            breakdown["ai"] = ai_pts
            if ai_pts > 10:
                reasons.append("AI Trust: Behavioral pattern anomaly detected")
        except Exception:
            ai_pts = 5
            risk_score += ai_pts; breakdown["ai"] = ai_pts
    else:
        ai_pts = 5
        risk_score += ai_pts; breakdown["ai"] = ai_pts

    # ── Final decision ─────────────────────────────────────────────────────────
    action = (
        "BLOCK_TRANSACTION" if risk_score >= risk_config['thresholds']['BLOCK'] else
        "REQUIRE_OTP"       if risk_score >= risk_config['thresholds']['FLAG']  else
        "ALLOW"
    )

    if action == "ALLOW" and sender.balance < payload.amount:
        action = "BLOCK_TRANSACTION"
        reasons.append("Insufficient funds")

    otp_token = None
    if action == "ALLOW":
        sender.balance   -= payload.amount
        receiver.balance += payload.amount
        db.add(TransactionRecord(
            sender_id=payload.sender_id,
            receiver_id=payload.receiver_id,
            amount=payload.amount
        ))
    elif action == "REQUIRE_OTP":
        otp_token = str(uuid.uuid4())
        db.add(PendingTransaction(
            otp_token=otp_token,
            sender_id=payload.sender_id,
            receiver_id=payload.receiver_id,
            amount=payload.amount,
            otp_code="123456",
            expires_at=now_utc() + dt.timedelta(minutes=5)
        ))

    sender.last_ip = client_ip
    db.commit()

    return AnalyzeOut(
        action=action,
        risk_score=int(risk_score),
        ml_prediction=ml_prediction,
        reasons=reasons,
        audit_info={"ip": client_ip, "distance": int(dist), "breakdown": breakdown},
        otp_token=otp_token,
        new_balance=sender.balance
    )

@app.post("/api/v1/confirm-otp")
def confirm_otp(payload: ConfirmOtpIn, db: Session = Depends(get_db)):
    p = db.query(PendingTransaction).filter(
        PendingTransaction.otp_token == payload.otp_token,
        PendingTransaction.consumed  == False
    ).first()

    if not p:
        raise HTTPException(status_code=400, detail="Transaction session not found")
    if now_utc() > p.expires_at:
        raise HTTPException(status_code=400, detail="OTP has expired")
    if payload.otp_code != p.otp_code:
        raise HTTPException(status_code=400, detail="Invalid OTP code")

    sender   = db.query(UserProfile).filter(UserProfile.user_id == p.sender_id).first()
    receiver = db.query(UserProfile).filter(UserProfile.user_id == p.receiver_id).first()

    if sender.balance < p.amount:
        raise HTTPException(status_code=400, detail="Insufficient funds")

    sender.balance   -= p.amount
    receiver.balance += p.amount
    db.add(TransactionRecord(
        sender_id=p.sender_id,
        receiver_id=p.receiver_id,
        amount=p.amount
    ))
    p.consumed = True
    db.commit()

    return {"status": "CONFIRMED", "new_balance": sender.balance}