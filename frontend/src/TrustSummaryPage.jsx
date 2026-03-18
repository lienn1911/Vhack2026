import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import "./TrustSummaryPage.css";

// Human-readable labels for each risk dimension
const DETAIL_LABELS = {
  location: "Location",
  network:  "Network Security",
  amount:   "Transaction Amount",
  behavior: "Behavioral Patterns",
  device:   "Device Integrity",
  aiModel:  "AI Score"
};

// Simple description for each dimension when pts = 0
const SECURE_DESCRIPTIONS = {
  location: "You are transacting from your usual location.",
  network:  "Your network connection looks normal.",
  amount:   "Transaction amount is within normal range.",
  behavior: "No unusual activity detected at this time.",
  device:   "Your device is recognized and trusted.",
  aiModel:  "AI model found no suspicious transaction pattern."
};

export default function TrustSummaryPage() {
  const { state: payload } = useLocation();
  const navigate = useNavigate();

  if (!payload) {
    return (
      <div className="risk-page-root">
        <div style={{ textAlign: "center", marginTop: "100px" }}>
          <p>No transaction data found.</p>
          <button className="btn-secondary" onClick={() => navigate("/")}>Back to Home</button>
        </div>
      </div>
    );
  }

  const { riskDetails, status, totalScore, amount, orderId } = payload;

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

  // Threshold: >= 40 High Risk, >= 20 Moderate, > 0 Low Risk, 0 Secure
  const getStatusConfig = (pts) => {
    const val = pts || 0;
    if (val >= 40) return { className: "status-warning", label: "High Risk",     itemClass: "warning" };
    if (val >= 20) return { className: "status-warning", label: "Moderate Risk", itemClass: "warning" };
    if (val > 0)   return { className: "status-low",     label: "Low Risk",      itemClass: "low"     };
    return               { className: "status-secure",   label: "Secure",        itemClass: "secure"  };
  };

  // Show secure description when pts = 0, otherwise show backend name
  const getDisplayName = (key, value) => {
    if (value.pts === 0) return SECURE_DESCRIPTIONS[key] || value.name;
    return value.name;
  };

  return (
    <div className="risk-page-root">
      <div className="risk-alert-wrapper">
        <div className="horizontal-layout-container">

          <div className="analysis-section-left">
            <h3 className="analysis-section-title">Digital Trust AI Analysis Report</h3>
            <div className="analysis-container">
              {Object.entries(safeDetails).map(([key, value], index) => {
                const config = getStatusConfig(value.pts);
                const label = DETAIL_LABELS[key] || key.toUpperCase();
                const displayName = getDisplayName(key, value);
                return (
                  <div key={key} className={`analysis-item ${config.itemClass}`}>
                    <div className="analysis-header">
                      <span className="analysis-label">{index + 1}. {label}</span>
                      <span className={`analysis-status ${config.className}`}>{config.label}</span>
                    </div>
                    <p className="analysis-desc">
                      <strong>{displayName}</strong>
                      {value.pts > 0
                        ? <strong style={{ color: "#ff4d4f" }}> (+{value.pts} pts)</strong>
                        : <span   style={{ color: "#8c8c8c" }}> (+{value.pts} pts)</span>
                      }
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="summary-section-right">
            <div className="status-header">
              <div className={`status-icon-wrap ${status === "SUCCESS" ? "success-icon" : "flagged"}`}>
                {status === "SUCCESS" ? "✓" : "⚠️"}
              </div>
              <h1 className="status-title">
                {status === "SUCCESS" ? "Transaction Approved" : "Transaction Flagged"}
              </h1>
              <p className="status-message">
                {status === "SUCCESS"
                  ? `All checks passed (Score: ${totalScore}/100). Your transfer has been cleared by Nexus AI.`
                  : `Risk detected (Score: ${totalScore}/100). Please review the flagged items on the left.`}
              </p>
            </div>

            <div className="transaction-brief">
              <div className="brief-item">
                <span className="brief-label">Reference ID:</span>
                <span className="brief-value">{orderId}</span>
              </div>
              <div className="brief-item">
                <span className="brief-label">Total Amount:</span>
                <strong className={`brief-amount ${status === "SUCCESS" ? "text-success" : "text-warning"}`}>
                  RM {amount ? amount.toFixed(2) : "0.00"}
                </strong>
              </div>
            </div>

            {status !== "SUCCESS" && (
              <div className="ai-security-note warning-note">
                <div className="note-header">
                  <span className="ai-pulse yellow"></span>
                  AI SECURITY INTERVENTION
                </div>
                <p>One or more risk factors were detected. Check the analysis on the left for details.</p>
              </div>
            )}

            <div className="action-group">
              <button className="btn-secondary" onClick={() => navigate("/receipt", { state: payload })} style={{ flex: 1 }}>
                View Receipt
              </button>
              <button className="btn-primary" onClick={() => navigate("/dashboard")} style={{ flex: 2 }}>
                View Trust Dashboard
              </button>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}