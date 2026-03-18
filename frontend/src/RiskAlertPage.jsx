import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import "./RiskAlertPage.css";

// Human-readable labels for each risk dimension
const DETAIL_LABELS = {
  location: "Location",
  network:  "Network Security",
  amount:   "Transaction Amount",
  behavior: "Behavioral Patterns",
  device:   "Device Integrity",
  aiModel:  "AI Score"
};

// Simple description when pts = 0
const SECURE_DESCRIPTIONS = {
  location: "You are transacting from your usual location.",
  network:  "Your network connection looks normal.",
  amount:   "Transaction amount is within normal range.",
  behavior: "No unusual activity detected at this time.",
  device:   "Your device is recognized and trusted.",
  aiModel:  "AI model found no suspicious transaction pattern."
};

export default function RiskAlertPage() {
  const { state } = useLocation();
  const navigate = useNavigate();

  if (!state) {
    return (
      <div className="risk-page-root">
        <div style={{ textAlign: "center", marginTop: "100px" }}>
          <p>Session expired. Please restart your transaction.</p>
          <button onClick={() => navigate("/")}>Back to Home</button>
        </div>
      </div>
    );
  }

  const { amount, orderId, riskDetails, totalScore } = state;

  // Fallback defaults to prevent crash if any field is missing
  const safeDetails = {
    location: { name: "Unknown", pts: 0 },
    network:  { name: "Unknown", pts: 0 },
    amount:   { name: "Unknown", pts: 0 },
    behavior: { name: "Unknown", pts: 0 },
    device:   { name: "Unknown", pts: 0 },
    aiModel:  { name: "Unknown", pts: 0 },
    ...(riskDetails || {})
  };

  // Map risk points to status label and CSS class
  const getStatusConfig = (pts) => {
    const val = pts || 0;
    if (val >= 40) return { className: "status-warning", label: "HIGH RISK", itemClass: "warning" };
    if (val > 0)   return { className: "status-warning", label: "ANOMALY",   itemClass: "warning" };
    return               { className: "status-secure",   label: "SECURE",    itemClass: "secure"  };
  };

  // Show secure description when pts = 0, otherwise show backend name
  const getDisplayName = (key, value) => {
    if (value.pts === 0) return SECURE_DESCRIPTIONS[key] || value.name;
    return value.name;
  };

  const renderPts = (pts) => {
    const val = pts || 0;
    if (val > 0) return <strong style={{ color: "#ff4d4f" }}> (+{val} pts)</strong>;
    return <span style={{ color: "#8c8c8c" }}> (+{val} pts)</span>;
  };

  return (
    <div className="risk-page-root">
      <div className="risk-alert-wrapper">
        <div className="horizontal-layout-container">

          <div className="analysis-section-left">
            <h3 className="analysis-section-title">DIGITAL TRUST AI ANALYSIS REPORT</h3>

            <div className="analysis-container">
              {Object.entries(safeDetails).map(([key, value], index) => {
                const cfg = getStatusConfig(value.pts);
                const label = DETAIL_LABELS[key] || key.toUpperCase();
                const displayName = getDisplayName(key, value);
                return (
                  <div key={key} className={`analysis-item ${cfg.itemClass}`}>
                    <div className="analysis-header">
                      <span className="analysis-label">{index + 1}. {label}</span>
                      <span className={`analysis-status ${cfg.className}`}>{cfg.label}</span>
                    </div>
                    <p className="analysis-desc">
                      <strong>{displayName}</strong>{renderPts(value.pts)}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="summary-section-right">
            <div className="status-header">
              <div className="status-icon-wrap">🚫</div>
              <h1 className="status-title">Transaction Blocked</h1>
              <p className="status-message">
                Risk detected (Score: {totalScore}/100).
                <strong> This transaction has been blocked</strong> to protect your account.
              </p>
            </div>

            <div className="transaction-brief">
              <div className="brief-item">
                <span className="brief-label">Reference ID:</span>
                <span className="brief-value">{orderId}</span>
              </div>
              <div className="brief-item">
                <span className="brief-label">Total Amount:</span>
                <strong className="brief-amount">RM {amount ? amount.toFixed(2) : "0.00"}</strong>
              </div>
            </div>

            <div className="security-intervention-box">
              <div className="intervention-label">
                <span className="intervention-dot"></span>
                AI SECURITY INTERVENTION
              </div>
              <p className="intervention-msg">
                Nexus AI detected high-risk signals. Check the flagged items on the left for details.
              </p>
            </div>

            <div className="action-group">
              <button className="btn-secondary" onClick={() => navigate("/")}>
                Cancel &amp; Exit
              </button>
              <button className="btn-primary" onClick={() => navigate("/dashboard")}>
                View Trust Dashboard
              </button>
            </div>

          </div>

        </div>
      </div>
    </div>
  );
}