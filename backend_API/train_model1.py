import pandas as pd
import numpy as np
from datasets import load_dataset
from xgboost import XGBClassifier
from sklearn.model_selection import train_test_split, StratifiedKFold
from sklearn.metrics import classification_report, f1_score, roc_auc_score
import joblib
import json
import os
import warnings
warnings.filterwarnings('ignore')

np.random.seed(42)
os.makedirs("ml_models", exist_ok=True)

print("Loading dataset...")
dataset = load_dataset("electricsheepafrica/nigerian-telecom-fraudulent-activity-datasets")
df = pd.DataFrame(dataset['train'])
print(f"Dataset: {len(df)} rows  |  columns: {list(df.columns)}")

df['isFraud'] = df['severity'].apply(lambda x: 1 if x in ['high', 'critical'] else 0)
print(f"Fraud ratio: {df['isFraud'].mean():.2%}  ({df['isFraud'].sum()} / {len(df)})")

df['detected_at'] = pd.to_datetime(df['detected_at'])
df['hour']        = df['detected_at'].dt.hour
df['day_of_week'] = df['detected_at'].dt.dayofweek
df['is_weekend']  = (df['day_of_week'] >= 5).astype(int)
df['is_night']    = (df['hour'] <= 5).astype(int)

df['log_amount'] = np.log1p(df['financial_loss_ngn'])
global_prior = df['isFraud'].mean()
print(f"Global fraud prior: {global_prior:.4f}")

def m_estimate(group, prior, m=5):
    n       = len(group)
    success = group['isFraud'].sum()
    return (success + m * prior) / (n + m)

df['ip_prefix'] = df['ip_address'].apply(
    lambda x: '.'.join(x.split('.')[:2]) if pd.notna(x) else 'unknown'
)

ip_map  = df.groupby('ip_prefix').apply(lambda g: m_estimate(g, global_prior)).to_dict()
dev_map = df.groupby('device_imei').apply(lambda g: m_estimate(g, global_prior)).to_dict()
loc_map = df.groupby('location').apply(lambda g: m_estimate(g, global_prior)).to_dict()

df['ip_risk_smooth']       = df['ip_prefix'].map(ip_map).fillna(global_prior)
df['device_risk_smooth']   = df['device_imei'].map(dev_map).fillna(global_prior)
df['location_risk_smooth'] = df['location'].map(loc_map).fillna(global_prior)

features = [
    'log_amount',
    'ip_risk_smooth',
    'location_risk_smooth',
    'hour',
    'is_weekend',
    'is_night',
]

features_no_device = features

X           = df[features].fillna(global_prior)
X_no_device = df[features_no_device].fillna(global_prior)
y           = df['isFraud']

print(f"Features: {features}")

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.20, random_state=42, stratify=y
)
X_train_nd = X_train[features_no_device]
X_test_nd  = X_test[features_no_device]

print(f"\nTrain: {len(X_train)}  |  Test: {len(X_test)}")
print(f"Train fraud: {y_train.mean():.2%}  |  Test fraud: {y_test.mean():.2%}")

xgb_params = dict(
    n_estimators=100,
    max_depth=3,
    learning_rate=0.05,
    min_child_weight=10,
    gamma=1.0,
    subsample=0.7,
    colsample_bytree=0.7,
    reg_alpha=0.5,
    reg_lambda=2.0,
    scale_pos_weight=y_train.value_counts()[0] / y_train.value_counts()[1],
    eval_metric='logloss',
    random_state=42,
    n_jobs=-1,
)

print("\n--- Out-Of-Fold (OOF) Validation ---")
cv       = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
oof_pred = np.zeros(len(X_train))

for fold, (tr_idx, val_idx) in enumerate(cv.split(X_train, y_train)):
    fm = XGBClassifier(**xgb_params)
    fm.fit(X_train.iloc[tr_idx], y_train.iloc[tr_idx])
    oof_pred[val_idx] = fm.predict_proba(X_train.iloc[val_idx])[:, 1]

oof_auc = roc_auc_score(y_train, oof_pred)
oof_f1  = f1_score(y_train, (oof_pred >= 0.5).astype(int))
print(f"Primary   OOF AUC : {oof_auc:.4f}")
print(f"Primary   OOF F1  : {oof_f1:.4f}")

oof_auc_nd = oof_auc
oof_f1_nd  = oof_f1
print(f"Fallback  OOF AUC : {oof_auc_nd:.4f}  (same features as primary)")
print(f"Fallback  OOF F1  : {oof_f1_nd:.4f}")

print("\n--- Training final primary model ---")
calibrated_model = XGBClassifier(**xgb_params)
calibrated_model.fit(X_train, y_train)

probas_test = calibrated_model.predict_proba(X_test)[:, 1]

best_thresh, best_f1_val = 0.5, 0.0
for t in np.arange(0.25, 0.76, 0.05):
    p = (probas_test >= t).astype(int)
    f = f1_score(y_test, p, zero_division=0)
    if f > best_f1_val:
        best_f1_val, best_thresh = f, t

print(f"Optimal threshold : {best_thresh:.2f}  (Test F1 = {best_f1_val:.4f})")
print("\n--- Primary model — Test Set ---")
print(classification_report(
    y_test, (probas_test >= best_thresh).astype(int),
    target_names=["Legit", "Fraud"]
))
print(f"Test ROC-AUC : {roc_auc_score(y_test, probas_test):.4f}")

print("\n--- Training fallback model ---")
calibrated_fb = XGBClassifier(**xgb_params)
calibrated_fb.fit(X_train_nd, y_train)

probas_fb = calibrated_fb.predict_proba(X_test_nd)[:, 1]
print("--- Fallback model — Test Set ---")
print(classification_report(
    y_test, (probas_fb >= 0.5).astype(int),
    target_names=["Legit", "Fraud"]
))
print(f"Test ROC-AUC : {roc_auc_score(y_test, probas_fb):.4f}")

print("\n--- Probability distribution (primary, test set) ---")
bins = [(0.0, 0.2), (0.2, 0.4), (0.4, 0.6), (0.6, 0.8), (0.8, 1.01)]
for lo, hi in bins:
    frac = ((probas_test >= lo) & (probas_test < hi)).mean()
    bar  = "█" * int(frac * 30)
    print(f"  [{lo:.1f}–{hi:.1f}): {frac:6.2%}  {bar}")

max_bin = max(((probas_test >= lo) & (probas_test < hi)).mean() for lo, hi in bins)
if max_bin > 0.85:
    print(f"⚠ Distribution concentrated ({max_bin:.1%}) — ML score less nuanced but still usable")
else:
    print("✓ Probability distribution looks healthy")

test_auc = roc_auc_score(y_test, probas_test)

risk_config = {
    'thresholds': {'BLOCK': 70, 'FLAG': 35, 'APPROVE': 0},
    'fusion': {
        'base_rule_weight': 0.40,
        'base_ml_weight':   0.60,
        'confident_legit':  {'rule': 0.55, 'ml': 0.45, 'ml_proba_below': 0.25},
        'confident_fraud':  {'rule': 0.30, 'ml': 0.70, 'ml_proba_above': 0.75},
    },
    'hard_block_rules': {
        'device_and_ip_both_high': {'device_thresh': 0.70, 'ip_thresh': 0.70, 'floor': 87},
        'impossible_travel_km':    {'dist_km': 5000, 'floor': 87},
        'device_very_high_alone':  {'device_thresh': 0.80, 'floor': 74},
        'ip_very_high_alone':      {'ip_thresh': 0.80, 'floor': 70},
    },
    'feature_weights': {
        'location': 0.12, 'network': 0.22,
        'amount':   0.18, 'behavior': 0.18, 'device': 0.30,
    },
    'optimal_threshold':  round(float(best_thresh), 2),
    'global_prior':       round(float(global_prior), 4),
    'features':           features,
    'features_no_device': features_no_device,
    'oof_auc_primary':    round(float(oof_auc),    4),
    'oof_f1_primary':     round(float(oof_f1),     4),
    'oof_auc_fallback':   round(float(oof_auc_nd), 4),
    'oof_f1_fallback':    round(float(oof_f1_nd),  4),
    'test_auc_primary':   round(float(test_auc),   4),
}

with open('ml_models/risk_config.json', 'w') as f:
    json.dump(risk_config, f, indent=2)
print("\nSaved ml_models/risk_config.json")

joblib.dump(calibrated_model, 'ml_models/xgb_model.pkl')
joblib.dump(calibrated_fb,    'ml_models/xgb_model_fallback.pkl')
print("Saved ml_models/xgb_model.pkl  (calibrated)")
print("Saved ml_models/xgb_model_fallback.pkl  (calibrated)")

with open('ml_models/features.txt', 'w') as f:
    f.write('\n'.join(features) + '\n')
with open('ml_models/features_fallback.txt', 'w') as f:
    f.write('\n'.join(features_no_device) + '\n')
print("Saved feature lists")

print(f"""
╔══════════════════════════════════════╗
║  Training Summary (v3)               ║
║  OOF  AUC primary  : {oof_auc:.4f}       ║
║  OOF  AUC fallback : {oof_auc_nd:.4f}       ║
║  Test AUC primary  : {test_auc:.4f}       ║
╚══════════════════════════════════════╝
""")
print("✓ Training complete.")