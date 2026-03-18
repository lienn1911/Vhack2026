# NexusPay Fraud Detection Model — PaySim Training
# VSCode version — run from backend_API folder:
#   cd "D:\vhack_case_study2\backend_API"
#   python train_model1.py

import pandas as pd
import numpy as np
from imblearn.over_sampling import SMOTE
from xgboost import XGBClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import classification_report, confusion_matrix, roc_auc_score
import joblib
import os

# ── 1. Load data ──────────────────────────────────────────────────────────────
print("Loading data...")
df = pd.read_csv('PS_20174392719_1491204439457_log.csv')
print(f"  Total rows: {len(df):,}")

# ── 2. Filter: fraud only in CASH_OUT and TRANSFER ────────────────────────────
df_model = df[df['type'].isin(['CASH_OUT', 'TRANSFER'])].copy()
print(f"  After filter: {len(df_model):,} rows")
print(f"  Fraud cases: {df_model['isFraud'].sum():,} ({df_model['isFraud'].mean()*100:.3f}%)")

# ── 3. Feature engineering (PaySim balance signals) ───────────────────────────
# All features derived from transaction data only — no label leakage

df_model['insufficient_balance'] = (
    df_model['oldbalanceOrg'] < df_model['amount']
).astype(int)

df_model['balance_exact'] = (
    (df_model['oldbalanceOrg'] >= df_model['amount']) &
    (df_model['oldbalanceOrg'] - df_model['amount'] < 1000)
).astype(int)

df_model['zero_balance_transfer'] = (
    (df_model['oldbalanceOrg'] == 0) & (df_model['amount'] > 0)
).astype(int)

df_model['large_zero_balance'] = (
    (df_model['zero_balance_transfer'] == 1) & (df_model['amount'] > 20000)
).astype(int)

# How much of sender's balance was drained — fraud = close to 1.0
df_model['balance_drain_ratio'] = (
    df_model['amount'] / (df_model['oldbalanceOrg'] + 1)
)

# In PaySim, fraud transactions leave dest balance unchanged (money moved out)
df_model['dest_balance_unchanged'] = (
    df_model['oldbalanceDest'] == df_model['newbalanceDest']
).astype(int)

# Risk score from domain knowledge
df_model['risk_score'] = 0
df_model.loc[df_model['insufficient_balance'] == 1, 'risk_score'] -= 1
df_model.loc[df_model['balance_exact'] == 1,        'risk_score'] += 2
df_model.loc[df_model['large_zero_balance'] == 1,   'risk_score'] += 3

# ── 4. Features and target ────────────────────────────────────────────────────
# IMPORTANT: This list must match exactly what main.py feeds into the model
features = [
    'amount',
    'insufficient_balance',
    'balance_exact',
    'zero_balance_transfer',
    'large_zero_balance',
    'balance_drain_ratio',
    'dest_balance_unchanged',
    'risk_score',
]

X = df_model[features]
y = df_model['isFraud']

# ── 5. Train/test split BEFORE SMOTE (critical!) ──────────────────────────────
X_train, X_test, y_train, y_test = train_test_split(
    X, y,
    test_size=0.2,
    random_state=42,
    stratify=y
)
print(f"\nTrain: {len(X_train):,} rows | fraud: {y_train.sum():,}")
print(f"Test:  {len(X_test):,} rows  | fraud: {y_test.sum():,}")

# ── 6. SMOTE on training set only ─────────────────────────────────────────────
print("\nApplying SMOTE on training set only...")
smote = SMOTE(random_state=42)
X_train_res, y_train_res = smote.fit_resample(X_train, y_train)
print(f"  After SMOTE — legit: {(y_train_res==0).sum():,} | fraud: {(y_train_res==1).sum():,}")

# ── 7. Train XGBoost ──────────────────────────────────────────────────────────
print("\nTraining XGBoost...")
model = XGBClassifier(
    n_estimators=200,
    max_depth=6,
    learning_rate=0.1,
    random_state=42,
    eval_metric='logloss',
    verbosity=0,
)
model.fit(X_train_res, y_train_res)

# ── 8. Evaluate on held-out test set ─────────────────────────────────────────
print("\n" + "="*55)
print("MODEL EVALUATION — Test Set (unseen data)")
print("="*55)

y_pred = model.predict(X_test)
y_prob = model.predict_proba(X_test)[:, 1]

print("\nClassification Report:")
print(classification_report(y_test, y_pred, target_names=['Legit', 'Fraud']))

cm = confusion_matrix(y_test, y_pred)
tn, fp, fn, tp = cm.ravel()
print("Confusion Matrix:")
print(f"  True Negatives  (legit correctly allowed): {tn:,}")
print(f"  False Positives (legit wrongly blocked):    {fp:,}")
print(f"  False Negatives (fraud missed):             {fn:,}")
print(f"  True Positives  (fraud correctly caught):   {tp:,}")

roc = roc_auc_score(y_test, y_prob)
print(f"\nROC-AUC Score: {roc:.4f}")

# ── 9. Save model and features ────────────────────────────────────────────────
os.makedirs('ml_models', exist_ok=True)

joblib.dump(model, 'ml_models/xgb_model.pkl')
print("\n✅ Model saved to ml_models/xgb_model.pkl")

with open('ml_models/features.txt', 'w') as f:
    for feat in features:
        f.write(f"{feat}\n")
print("✅ Features saved to ml_models/features.txt")