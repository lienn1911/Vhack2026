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

BASE_DIR            = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH          = os.path.join(BASE_DIR, "ml_models", "xgb_model.pkl")
MODEL_FALLBACK_PATH = os.path.join(BASE_DIR, "ml_models", "xgb_model_fallback.pkl")
CONFIG_PATH         = os.path.join(BASE_DIR, "ml_models", "risk_config.json")

model          = joblib.load(MODEL_PATH)          if os.path.exists(MODEL_PATH)          else None
model_fallback = joblib.load(MODEL_FALLBACK_PATH) if os.path.exists(MODEL_FALLBACK_PATH) else None

if os.path.exists(CONFIG_PATH):
    with open(CONFIG_PATH, 'r') as f:
        risk_config = json.load(f)
else:
    risk_config = {'thresholds': {'BLOCK': 70, 'FLAG': 35}}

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
    user_id       = Column(String, primary_key=True, index=True)
    password      = Column(String)
    custom_limit  = Column(Float)
    balance       = Column(Float)
    home_lat      = Column(Float)
    home_lon      = Column(Float)
    last_ip       = Column(String, default=None)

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

def get_distance(lat1, lon1, lat2, lon2) -> float:
    """Haversine distance in km."""
    if None in [lat1, lon1, lat2, lon2]:
        return 0.0
    R    = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a    = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))

def now_utc():  return dt.datetime.utcnow()
def now_myt():  return now_utc() + dt.timedelta(hours=MYT_OFFSET_HOURS)

def myt_day_window_as_utc():
    n         = now_myt()
    start_myt = n.replace(hour=0, minute=0, second=0, microsecond=0)
    start_utc = start_myt - dt.timedelta(hours=MYT_OFFSET_HOURS)
    return start_utc, start_utc + dt.timedelta(days=1)

def get_client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for", "")
    return xff.split(",")[0].strip() if xff else request.client.host

def clamp(val: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return max(lo, min(hi, float(val)))

def sigmoid_scale(x: float, midpoint: float = 50.0, steepness: float = 0.08) -> float:
    """
    Maps a raw [0,100] score through a sigmoid so that:
      - very low raw scores → still produce a small positive output (calibration floor)
      - very high raw scores → cap near 100 but not exactly 100
    Returns 0–100.
    """
    z = steepness * (x - midpoint)
    return clamp(100.0 / (1.0 + math.exp(-z)))

# =========================
# User transaction history helpers
# =========================
def get_user_tx_history(db: Session, sender_id: str):
    """
    Returns (avg_amount, max_amount, count) for the past 30 days.
    Used for relative amount scoring.
    """
    cutoff = now_utc() - dt.timedelta(days=30)
    rows   = db.query(TransactionRecord.amount).filter(
        TransactionRecord.sender_id == sender_id,
        TransactionRecord.timestamp >= cutoff
    ).all()
    amounts = [r[0] for r in rows]
    if not amounts:
        return None, None, 0
    return (
        float(np.mean(amounts)),
        float(np.max(amounts)),
        len(amounts)
    )

# =========================
# Feature-level scoring functions  (each returns 0–100 score + reason string)
# =========================

def score_location(dist_km: float) -> tuple[int, str]:
    """
    Location risk based solely on distance from home.
    Weight is LOW (12%) because location alone has high FP rate
    (user could be on holiday, using VPN, etc.).
    Dangerous signals are amplified only via hard-block overrides.
    """
    if dist_km <= 10:
        raw = 5
        msg = ""
    elif dist_km <= 50:
        raw = 18
        msg = ""
    elif dist_km <= 200:
        raw = 38
        msg = f"Unusual location ({int(dist_km)} km from home)"
    elif dist_km <= 1000:
        raw = 58
        msg = f"Far from home ({int(dist_km)} km)"
    elif dist_km <= 5000:
        raw = 72
        msg = f"Very far from home ({int(dist_km)} km)"
    else:
        raw = 92
        msg = f"Impossible travel detected ({int(dist_km)} km from home)"
    return int(round(raw)), msg


def score_network(ip_risk_val: float, new_ip: bool) -> tuple[int, str]:
    """
    Network / IP reputation risk.
    ip_risk_val: 0.0 (clean) → 1.0 (known-bad/TOR/proxy)
    new_ip: True if client is connecting from a never-seen IP

    Weight is HIGH (22%) — proxy/TOR is a very strong fraud signal.
    Calibrated: clean network → ~8, TOR/proxy → ~88.
    """
    # Base from ip_risk_val (non-linear)
    if ip_risk_val <= 0.10:
        base = 8
        msg  = ""
    elif ip_risk_val <= 0.25:
        base = 20
        msg  = ""
    elif ip_risk_val <= 0.45:
        base = 42
        msg  = "Suspicious network environment"
    elif ip_risk_val <= 0.65:
        base = 62
        msg  = "High-risk network / possible proxy"
    elif ip_risk_val <= 0.80:
        base = 78
        msg  = "High-risk IP / Proxy detected"
    else:
        base = 90
        msg  = "TOR / known-malicious IP detected"

    # New IP adds a moderate bump (not huge — new IP alone is normal)
    bump = 8 if (new_ip and ip_risk_val <= 0.25) else 0
    return int(round(clamp(base + bump))), msg


def score_amount(
    amount: float,
    custom_limit: float,
    today_spent: float,
    avg_30d: float | None,
    max_30d: float | None,
    tx_count: int
) -> tuple[int, str]:
    """
    RELATIVE amount scoring based on user's 30-day history.
    Avoids absolute thresholds that cause false positives for high-income users.

    Scoring dimensions:
    1. Ratio vs 30-day average  (primary)
    2. Ratio vs 30-day max      (secondary — catches unusual spike)
    3. % of daily limit consumed after this tx  (tertiary)
    4. First-ever transaction → moderate uncertainty

    Weight: 18%
    """
    reasons = []
    scores  = []

    # ── 1. vs 30-day average ──────────────────────────────────────────────────
    if avg_30d is not None and avg_30d > 0:
        ratio_avg = amount / avg_30d
        if ratio_avg <= 1.0:
            s1 = 8
        elif ratio_avg <= 2.0:
            s1 = 20
        elif ratio_avg <= 3.5:
            s1 = 42
            reasons.append(f"Amount is {ratio_avg:.1f}× your 30-day average")
        elif ratio_avg <= 6.0:
            s1 = 62
            reasons.append(f"Amount is {ratio_avg:.1f}× your 30-day average")
        else:
            s1 = 80
            reasons.append(f"Amount is {ratio_avg:.1f}× your 30-day average (anomalous)")
        scores.append(s1)

    # ── 2. vs 30-day max ─────────────────────────────────────────────────────
    if max_30d is not None and max_30d > 0:
        ratio_max = amount / max_30d
        if ratio_max <= 1.1:
            s2 = 8
        elif ratio_max <= 1.8:
            s2 = 25
        elif ratio_max <= 3.0:
            s2 = 48
        else:
            s2 = 70
            reasons.append(f"Amount exceeds your largest past transfer (×{ratio_max:.1f})")
        scores.append(s2)

    # ── 3. Daily limit saturation ─────────────────────────────────────────────
    if custom_limit > 0:
        saturation = (today_spent + amount) / custom_limit
        if saturation > 1.0:
            scores.append(88)
            reasons.append("Daily spending limit exceeded")
        elif saturation > 0.85:
            scores.append(60)
            reasons.append("Approaching daily limit (>85%)")
        elif saturation > 0.65:
            scores.append(35)
        else:
            scores.append(10)

    # ── 4. No history / first transaction ────────────────────────────────────
    if tx_count == 0:
        # First transfer ever — moderate uncertainty, not high risk
        if amount > 5000:
            scores.append(50)
            reasons.append("First transfer on account — very large amount")
        elif amount > 1000:
            scores.append(38)
            reasons.append("First transfer on account — large amount")
        else:
            scores.append(12)   

    if not scores:
        return 12, ""

    if not reasons:
        return 12, ""

    final_score = int(round(float(np.percentile(scores, 70))))
    msg = reasons[0] if reasons else ""
    return int(round(clamp(final_score))), msg


def score_behavior(hour: int, location_risk_val: float, dist_km: float) -> tuple[int, str]:
    """
    Behavioral / time-pattern risk.
    - location_risk_val is the Admin-injected behavioral anomaly signal (0–1)
      This is the ONLY place it is consumed (no double-counting with location scoring).
    - dist_km is used here to add context: off-hours + far from home = compounding risk.

    Weight: 18%
    """
    score = 0
    msg   = ""

    # ── Time window ──────────────────────────────────────────────────────────
    if 0 <= hour <= 5:
        score += 52
        msg    = "High-risk time window (late night)"
    elif hour in (6, 7, 8, 22, 23):
        score += 22
        msg    = "Off-hours transaction detected"
    else:
        score += 5

    # ── Behavioral anomaly signal (location_risk_val) ────────────────────────
    # This is deliberately kept moderate — it compounds with time but doesn't dominate
    if location_risk_val >= 0.60:
        score += 30
        msg    = "Behavioral anomaly pattern detected"
    elif location_risk_val > 0.40:
        score += 14
    elif location_risk_val > 0.20:
        score += 6

    # ── Compound: off-hours + far from home ─────────────────────────────────
    if hour in range(0, 6) and dist_km > 200:
        score += 10   # additional compounding — but capped via clamp

    return int(round(clamp(score))), msg


def score_device(device_risk_val: float) -> tuple[int, str]:
    """
    Device integrity risk.
    device_risk_val: 0.0 (known/trusted) → 1.0 (compromised/unknown)

    Weight is HIGHEST (30%) — a compromised device is the most direct fraud signal.
    Calibrated: trusted device → ~6, compromised → ~92.
    """
    if device_risk_val <= 0.10:
        return 6, ""
    elif device_risk_val <= 0.25:
        return 22, "New or unrecognized device"
    elif device_risk_val <= 0.45:
        return 44, "Unrecognized device environment"
    elif device_risk_val <= 0.65:
        return 64, "Suspicious device detected"
    elif device_risk_val <= 0.80:
        return 80, "Suspicious device — possible hijack"
    else:
        return 92, "Compromised device detected"


# =========================
# Schemas
# =========================
class UserProfileOut(BaseModel):
    user_id:      str
    balance:      float
    custom_limit: float
    home_lat:     float
    home_lon:     float
    class Config:
        from_attributes = True

class InitUserIn(BaseModel):
    user_id:      str
    password:     str
    custom_limit: float
    balance:      float
    home_lat:     float
    home_lon:     float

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
    ml_proba:      float
    reasons:       list[str]
    audit_info:    dict
    otp_token:     str | None   = None
    new_balance:   float | None = None

class ConfirmOtpIn(BaseModel):
    otp_token: str
    otp_code:  str

# =========================
# App
# =========================
app = FastAPI(title="NexusPay Hybrid Fraud Engine v2")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], allow_credentials=True,
    allow_methods=["*"], allow_headers=["*"]
)

@app.get("/api/v1/user/{user_id}", response_model=UserProfileOut)
def get_user(user_id: str, db: Session = Depends(get_db)):
    check_and_create_demo_users(db)
    user = db.query(UserProfile).filter(UserProfile.user_id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return user

@app.post("/api/v1/init-user")
def init_user(payload: InitUserIn, db: Session = Depends(get_db)):
    existing = db.query(UserProfile).filter(UserProfile.user_id == payload.user_id).first()
    if existing:
        return {"message": "User already exists", "balance": existing.balance}
    db.add(UserProfile(
        user_id=payload.user_id, password=payload.password,
        custom_limit=payload.custom_limit, balance=payload.balance,
        home_lat=payload.home_lat, home_lon=payload.home_lon,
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

    # ── Layer 0: Credential check (hard gate — not part of scoring) ────────────
    if payload.input_password != sender.password:
        return AnalyzeOut(
            action="BLOCK_TRANSACTION", risk_score=100, ml_prediction=1, ml_proba=1.0,
            reasons=["Security Alert: Incorrect credentials"],
            audit_info={
                "ip": client_ip, "distance": 0,
                "breakdown": {"location": 0, "network": 0, "amount": 0, "behavior": 0, "device": 0},
                "rule_score": 100, "ml_score": 100, "final_score": 100,
                "ai_verdict": "N/A", "ai_proba": 1.0, "hard_block": True,
                "fusion_weights": {"rule": 0.0, "ml": 0.0}
            }
        )

    # ── Raw input signals ──────────────────────────────────────────────────────
    ip_risk_val       = clamp(payload.ip_risk       or 0.0, 0.0, 1.0)
    device_risk_val   = clamp(payload.device_risk   or 0.0, 0.0, 1.0)
    location_risk_val = clamp(payload.location_risk or 0.0, 0.0, 1.0)
    hour              = payload.override_hour if payload.override_hour is not None else now_myt().hour
    is_weekend        = int(now_myt().weekday() >= 5)

    # ── Daily spend ────────────────────────────────────────────────────────────
    start_utc, end_utc = myt_day_window_as_utc()
    today_spent = db.query(
        func.coalesce(func.sum(TransactionRecord.amount), 0.0)
    ).filter(
        TransactionRecord.sender_id == payload.sender_id,
        TransactionRecord.timestamp >= start_utc,
        TransactionRecord.timestamp <  end_utc
    ).scalar() or 0.0

    # ── 30-day transaction history for relative amount scoring ─────────────────
    avg_30d, max_30d, tx_count = get_user_tx_history(db, payload.sender_id)

    # ── Geographic distance ────────────────────────────────────────────────────
    dist     = get_distance(payload.current_lat, payload.current_lon,
                            sender.home_lat, sender.home_lon)
    new_ip   = bool(sender.last_ip and sender.last_ip != client_ip)

    # ══════════════════════════════════════════════════════════════════════════
    # A. Feature-Level Scores  (0–100 each, independent signals)
    # Each signal feeds ONLY its own dimension — no double-counting.
    # ══════════════════════════════════════════════════════════════════════════
    L_score, L_msg = score_location(dist)
    N_score, N_msg = score_network(ip_risk_val, new_ip)
    A_score, A_msg = score_amount(
        payload.amount, sender.custom_limit, today_spent,
        avg_30d, max_30d, tx_count
    )
    B_score, B_msg = score_behavior(hour, location_risk_val, dist)
    D_score, D_msg = score_device(device_risk_val)

    breakdown = {
        "location": int(round(L_score)),
        "network":  int(round(N_score)),
        "amount":   int(round(A_score)),
        "behavior": int(round(B_score)),
        "device":   int(round(D_score)),
    }

    reasons = [m for m in [L_msg, N_msg, A_msg, B_msg, D_msg] if m]

    # ══════════════════════════════════════════════════════════════════════════
    # B. Rule Score  =  weighted sum of calibrated sub-scores
    #
    # Weights (must sum to 1.0):
    #   Location   12%  — reduced; high FP rate when used alone
    #   Network    22%  — elevated; proxy/TOR is very strong signal
    #   Amount     18%  — moderate; relative scoring reduces FP
    #   Behavior   18%  — moderate; time anomaly + composite
    #   Device     30%  — highest;  compromised device = clearest signal
    #
    # Each sub-score is sigmoid-scaled before weighting so the
    # distribution stays well-spread (avoids score collapse at 0 or 100).
    # ══════════════════════════════════════════════════════════════════════════
    rule_score = clamp(
        0.12 * sigmoid_scale(L_score) +
        0.22 * sigmoid_scale(N_score) +
        0.18 * sigmoid_scale(A_score) +
        0.18 * sigmoid_scale(B_score) +
        0.30 * sigmoid_scale(D_score)
    )

    ml_proba      = 0.50  
    ml_prediction = 0
    ai_verdict    = "Neutral"

    if model is not None:
        try:
            log_amount = float(np.log1p(payload.amount))
            is_night   = int(hour <= 5)
            feat = np.array([[
                log_amount,         
                ip_risk_val,        
                location_risk_val,  
                float(hour),       
                float(is_weekend), 
                float(is_night),    
            ]])
            ml_proba      = float(model.predict_proba(feat)[0][1])
            ml_prediction = 1 if ml_proba > 0.5 else 0
        except Exception as e:
            if model_fallback is not None:
                try:
                    log_amount = float(np.log1p(payload.amount))
                    is_night   = int(hour <= 5)
                    feat_fb = np.array([[
                        log_amount, ip_risk_val, location_risk_val,
                        float(hour), float(is_weekend), float(is_night),
                    ]])
                    ml_proba      = float(model_fallback.predict_proba(feat_fb)[0][1])
                    ml_prediction = 1 if ml_proba > 0.5 else 0
                except Exception:
                    pass   

    ml_score = clamp(ml_proba * 100)

    # AI verdict label
    if ml_proba < 0.30:
        ai_verdict = "Trusted"
        reasons.append("AI: Low fraud probability — behaviour consistent with normal user")
    elif ml_proba > 0.70:
        ai_verdict = "Suspicious"
        reasons.append("AI: High fraud probability — anomalous pattern detected")
    else:
        ai_verdict = "Neutral"

    # ══════════════════════════════════════════════════════════════════════════
    # D. Adaptive Fusion
    #
    # Base blend: 40% Rule + 60% ML
    # Adjusts dynamically based on ML confidence:
    #   ml_proba < 0.25  → ML is very confident it's legit → trust it more
    #                      shift to 55% Rule / 45% ML
    #                      (rule score anchors against ML over-trust)
    #   ml_proba > 0.75  → ML is very confident it's fraud → trust it more
    #                      shift to 30% Rule / 70% ML
    #   otherwise        → balanced 40/60
    #
    # This avoids a fixed-weight failure mode where a confident ML verdict
    # is diluted by a noisy rule score (or vice versa).
    # ══════════════════════════════════════════════════════════════════════════
    if ml_proba < 0.25:
        w_rule, w_ml = 0.55, 0.45
    elif ml_proba > 0.75:
        w_rule, w_ml = 0.30, 0.70
    else:
        w_rule, w_ml = 0.40, 0.60

    final_score = clamp(w_rule * rule_score + w_ml * ml_score)

    # ══════════════════════════════════════════════════════════════════════════
    # E. Hard-Block Override Layer
    #
    # Applied AFTER fusion. Certain high-certainty signals impose a score
    # FLOOR regardless of what the ML model output.  This prevents a low ML
    # probability from "saving" a transaction with clear hard-evidence fraud.
    #
    # Floors are intentionally not ceilings — if fusion already produced a
    # higher score, it is kept.
    # ══════════════════════════════════════════════════════════════════════════
    hard_block = False

    # ── Hard Block Logic ──────────────────────────────────────────────────────
    # Principle: BLOCK requires ≥2 strong signals, OR 1 extremely strong signal
    # Priority: Device+IP > Device+Behavior > IP+Distance > Device alone
    # Distance alone is NEVER a hard block — users travel legitimately
    #
    # Signal strength:
    #   Device compromised (>0.8)  = extremely strong (can block alone)
    #   Device+IP both high        = strongest combination
    #   IP high (>0.7)             = strong (needs companion signal)
    #   Distance far               = weak alone, amplifier when combined
    #   Behavior anomaly (>0.6)    = medium (needs companion signal)

    # ── Tier 1: Extremely strong single signal ─────────────────────────────
    if device_risk_val > 0.85:
        # Device severely compromised = almost certainly stolen/hijacked device
        # This is the ONE signal strong enough to block alone
        final_score = max(final_score, 82)
        hard_block  = True
        reasons.append("HARD BLOCK: Device severely compromised — possible account takeover")

    # ── Tier 2: Two strong signals together ────────────────────────────────
    elif device_risk_val > 0.70 and ip_risk_val > 0.70:
        # Compromised device + malicious IP = clearest fraud combination
        final_score = max(final_score, 88)
        hard_block  = True
        reasons.append("HARD BLOCK: Compromised device + high-risk IP")

    elif ip_risk_val > 0.75 and dist > 3000:
        # Malicious IP + very far from home = likely remote attacker
        # (Not just travelling — legitimate travellers don't use TOR/proxy)
        final_score = max(final_score, 82)
        hard_block  = True
        reasons.append(f"HARD BLOCK: High-risk IP + far from home ({int(dist)} km)")

    elif device_risk_val > 0.70 and ip_risk_val > 0.55:
        # Suspicious device + moderately risky IP = compounding signal
        final_score = max(final_score, 76)
        hard_block  = True
        reasons.append("HARD BLOCK: Suspicious device + suspicious network")

    elif ip_risk_val > 0.80 and location_risk_val > 0.65:
        # TOR/proxy + strong behavioral anomaly = two independent red flags
        final_score = max(final_score, 76)
        hard_block  = True
        reasons.append("HARD BLOCK: High-risk IP + behavioral anomaly")

    # ── Tier 3: Single moderate signals → OTP only ─────────────────────────
    elif device_risk_val > 0.70:
        # Suspicious device alone → verify identity, don't block
        # Could be new phone, factory reset, etc.
        final_score = max(final_score, 55)
        reasons.append("Suspicious device — OTP verification required")

    elif ip_risk_val > 0.75:
        # High-risk IP alone → could be VPN, public wifi, etc.
        final_score = max(final_score, 50)
        reasons.append("High-risk / proxy IP detected — OTP verification required")

    elif dist > 5000:
        # Far from home alone → travelling is normal, just verify
        final_score = max(final_score, 48)
        reasons.append(f"Far from home ({int(dist)} km) — OTP verification required")

    elif device_risk_val > 0.45 and dist > 1000:
        # Unrecognized device while away from home → mild compounding
        final_score = max(final_score, 50)
        reasons.append("Unrecognized device + away from home — OTP required")

    # ── G. High Amount Floor ─────────────────────────────────────────────────
    # When the transaction amount is flagged HIGH by the rule engine (A_score ≥ 70),
    # the final score must reach at least OTP zone.
    # ML is trained on telecom fraud data and learns amount signals weakly —
    # a very low ML proba (e.g. 3%) must never suppress a clear high-amount signal.
    if not hard_block and A_score >= 70:
        final_score = max(final_score, 35)
        if not any("amount" in r.lower() for r in reasons):
            reasons.append("Unusually high transaction amount — OTP verification required")

    # ── H. Late-Night Behavioral Floor ───────────────────────────────────────
    # Late-night transactions (00:00–05:59) with any behavioral anomaly OR
    # user is away from home must at minimum trigger OTP verification.
    # The ML model is trained on transaction-level data and learns time patterns
    # weakly — this rule ensures the strong behavioral signal is never suppressed.
    if not hard_block and hour <= 5:
        if location_risk_val >= 0.60 or dist > 50:
            final_score = max(final_score, 35)
            if not any("late-night" in r.lower() or "night" in r.lower() for r in reasons):
                reasons.append("Late-night transaction with anomalous context — OTP required")

    # ── I. ML Dominance Guard ─────────────────────────────────────────────────
    # Prevents ML alone from pushing Final into BLOCK when rule score is low.
    # Only applies when no hard block condition was triggered.
    if rule_score < 40 and not hard_block:
        final_score = min(final_score, 65)

    # ── J. Small Amount Protection ────────────────────────────────────────────
    # Low-value transfers (≤ RM 50) capped at OTP zone unless hard block fired.
    if payload.amount <= 50 and not hard_block:
        final_score = min(final_score, 65)

    final_score = int(round(clamp(final_score)))

    # ══════════════════════════════════════════════════════════════════════════
    # F. Decision
    #   0–34  → ALLOW
    #   35–69 → REQUIRE_OTP
    #   70–100→ BLOCK_TRANSACTION
    # ══════════════════════════════════════════════════════════════════════════
    BLOCK_THRESHOLD = risk_config['thresholds'].get('BLOCK', 70)
    FLAG_THRESHOLD  = risk_config['thresholds'].get('FLAG',  35)

    action = (
        "BLOCK_TRANSACTION" if final_score >= BLOCK_THRESHOLD else
        "REQUIRE_OTP"       if final_score >= FLAG_THRESHOLD  else
        "ALLOW"
    )

    if action == "ALLOW" and sender.balance < payload.amount:
        action = "BLOCK_TRANSACTION"
        reasons.append("Insufficient funds")

    # ── Execute transaction ────────────────────────────────────────────────────
    otp_token = None
    if action == "ALLOW":
        sender.balance   -= payload.amount
        receiver.balance += payload.amount
        db.add(TransactionRecord(
            sender_id=payload.sender_id, receiver_id=payload.receiver_id,
            amount=payload.amount
        ))
    elif action == "REQUIRE_OTP":
        otp_token = str(uuid.uuid4())
        db.add(PendingTransaction(
            otp_token=otp_token, sender_id=payload.sender_id,
            receiver_id=payload.receiver_id, amount=payload.amount,
            otp_code="123456", expires_at=now_utc() + dt.timedelta(minutes=5)
        ))

    sender.last_ip = client_ip
    db.commit()

    return AnalyzeOut(
        action=action,
        risk_score=final_score,
        ml_prediction=ml_prediction,
        ml_proba=round(ml_proba, 3),
        reasons=reasons,
        audit_info={
            "ip":          client_ip,
            "distance":    int(dist),
            "breakdown":   breakdown,
            "rule_score":  int(round(rule_score)),
            "ml_score":    int(round(ml_score)),
            "final_score": final_score,
            "ai_verdict":  ai_verdict,
            "ai_proba":    round(ml_proba, 3),
            "hard_block":  hard_block,
            "fusion_weights": {"rule": round(w_rule, 2), "ml": round(w_ml, 2)},
            "user_history": {
                "avg_30d":  round(avg_30d, 2) if avg_30d is not None else None,
                "max_30d":  round(max_30d, 2) if max_30d is not None else None,
                "tx_count": tx_count
            }
        },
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
        sender_id=p.sender_id, receiver_id=p.receiver_id, amount=p.amount
    ))
    p.consumed = True
    db.commit()
    return {"status": "CONFIRMED", "new_balance": sender.balance}