import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import "./ReceiptPage.css"; 

export default function ReceiptPage() {
  const { state } = useLocation();
  const navigate = useNavigate();

  if (!state) return null;

  const riskScore = Number(state.riskScore) || 0;
  const isFlagged = state.status === "FLAGGED" || state.riskLevel === "medium" || state.riskLevel === "high";

  const amountValue = Number(state.amount) || 0;
  const subtotal = amountValue / 1.06;
  const sst = amountValue - subtotal;

  return (
    <div className="receipt-root">
      <div className="receipt-container">
        <div className="receipt-card">
          
          <div className="receipt-header">
            <div className="status-badge">TRANSFER SUCCESSFUL</div>
            <h1 className="brand-logo">Nexus<span>Pay</span></h1>
            <p className="receipt-ts">{state.timestamp || new Date().toLocaleString()}</p>
          </div>

          <div className="receipt-divider"></div>

          <div className="details-minimal">
            <div className="detail-row">
              <span className="d-label">Sender</span>
              <span className="d-value">{state.guestName || "User1 (Micaela)"}</span>
            </div>
            <div className="detail-row">
              <span className="d-label">Transaction ID</span>
              <span className="d-value">{state.orderId || "#TRF-882930"}</span>
            </div>
            <div className="detail-row">
              <span className="d-label">Recipient</span>
              <span className="d-value">{state.merchant || "User2 (Demo Target)"}</span>
            </div>
            <div className="detail-row">
              <span className="d-label">Funding Source</span>
              <span className="d-value">{state.walletUsed || "ShopeePay"}</span>
            </div>

            {(riskScore > 20 || isFlagged) && (
              <div className="monitoring-notice">
                <div className="notice-icon">i</div>
                <div className="notice-content">
                  <strong>AI Security Note:</strong> This transfer is being monitored 
                  under our Digital Trust protocol to ensure your funds remain secure.
                </div>
              </div>
            )}
          </div>

          <div className="product-summary">
             <div className="p-item">
                <span className="p-name">Fund Transfer</span>
                <span className="p-price">RM {amountValue.toFixed(2)}</span>
             </div>
          </div>

          <div className="receipt-summary">
            <div className="sum-line">
              <span>Transfer Fee</span>
              <span>RM 0.00</span>
            </div>
            <div className="sum-line total">
              <span>Total Transferred</span>
              <span>RM {amountValue.toFixed(2)}</span>
            </div>
          </div>

          <div className="receipt-footer">
            <div className="security-tag">Secured by <strong>Nexus AI</strong></div>
          </div>
        </div>

        <div className="receipt-action-group">
          <button className="receipt-btn-sub" onClick={() => window.print()}>
            Save Receipt
          </button>
          <button className="receipt-btn-main" onClick={() => navigate("/dashboard")}>
            Analysis Dashboard
          </button>
        </div>
      </div>
    </div>
  );
}