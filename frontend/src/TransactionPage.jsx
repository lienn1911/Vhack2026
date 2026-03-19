import React, { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import "./TransactionPage.css";

import tngImg    from "./assets/tng.png";
import grabImg   from "./assets/grabpay.png";
import shopeeImg from "./assets/shopeepay.png";

export default function TransactionPage() {
  const navigate = useNavigate();
  const [loading,        setLoading]        = useState(false);
  const [isVerifying,    setIsVerifying]    = useState(false);
  const [analysisPhase,  setAnalysisPhase]  = useState("");

  const [selectedWallet,   setSelectedWallet]   = useState("ShopeePay");
  const [userInputAmount,  setUserInputAmount]   = useState("");
  const [otpInput,         setOtpInput]          = useState("");
  const [userBalance,      setUserBalance]        = useState(0);

  const transactionIdRef = useRef("TRF-" + Math.floor(Math.random() * 900000 + 100000));
  const transactionId    = transactionIdRef.current;

  const [modal, setModal] = useState({
    show: false, title: "", icon: "", type: "", payload: null
  });

  const totalAmount = parseFloat(userInputAmount) || 0;

  const syncBalanceWithBackend = useCallback(async () => {
    try {
      const res = await fetch("http://127.0.0.1:8000/api/v1/user/user1");
      if (res.ok) {
        const userData = await res.json();
        setUserBalance(userData.balance);
      }
    } catch (err) {
      console.error("Balance sync failed:", err);
    }
  }, []);

  useEffect(() => { syncBalanceWithBackend(); }, [syncBalanceWithBackend]);

  // Auto-fill amount from demo scenario if set
  useEffect(() => {
    const cfg = JSON.parse(localStorage.getItem("simulator_config") || "{}");
    if (cfg.demo_amount) {
      setUserInputAmount(String(cfg.demo_amount));
    }
  }, []);

  const saveToLocalStorage = (data) => {
    const existing = JSON.parse(localStorage.getItem("riskLogs") || "[]");
    localStorage.setItem(
      "riskLogs",
      JSON.stringify([...existing, data].slice(-20))
    );
  };

  const handlePayment = async () => {
    if (totalAmount <= 0) { alert("Please enter a valid amount."); return; }
    if (totalAmount > userBalance) {
      alert(
        `Insufficient balance. Your available balance is RM ` +
        `${userBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}.`
      );
      return;
    }

    const simConfig = JSON.parse(localStorage.getItem("simulator_config")) || {
      current_lat: 3.1390, current_lon: 101.6869,
      device_risk: 0.1, ip_risk: 0.1, location_risk: 0.0,
      location_name: "Kuala Lumpur (Home)"
    };

    setLoading(true);
    setOtpInput("");

    [
      "Securing Tunnel...",
      "Analyzing Behavioral Patterns...",
      "Nexus AI Identity Trust Check...",
      "Finalizing Security Result..."
    ].forEach((text, i) => setTimeout(() => setAnalysisPhase(text), i * 600));

    try {
      const response = await fetch("http://127.0.0.1:8000/api/v1/analyze", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sender_id:      "user1",
          receiver_id:    "user2",
          amount:         Number(totalAmount.toFixed(2)),
          input_password: "123456",
          current_lat:    simConfig.current_lat,
          current_lon:    simConfig.current_lon,
          device_risk:    simConfig.device_risk,
          ip_risk:        simConfig.ip_risk,
          location_risk:  simConfig.location_risk,
          ...(simConfig.override_hour != null ? { override_hour: simConfig.override_hour } : {})
        })
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Backend error");

      // ── Parse audit info ─────────────────────────────────────────────────
      const bd          = data.audit_info?.breakdown   || {};
      const aiVerdict   = data.audit_info?.ai_verdict  || "Neutral";
      const aiProba     = data.audit_info?.ai_proba    ?? data.ml_proba ?? 0.5;
      const ruleScore   = data.audit_info?.rule_score  ?? 0;
      const mlScore     = data.audit_info?.ml_score    ?? 0;
      const hardBlock   = data.audit_info?.hard_block  ?? false;
      const dist        = data.audit_info?.distance    || 0;
      const fusionW     = data.audit_info?.fusion_weights || { rule: 0.40, ml: 0.60 };
      const userHistory = data.audit_info?.user_history  || {};

      // Location
      const locationName =
        dist > 5000  ? `Impossible travel (${dist} km)` :
        dist > 1000  ? `Very far from home (${dist} km)` :
        dist > 200   ? `Far from home (${dist} km)` :
        dist > 50    ? `Away from home (${dist} km)` :
                       `Near home (${dist} km)`;

      // Device
      const deviceName =
        simConfig.device_risk > 0.80 ? "Compromised Device"        :
        simConfig.device_risk > 0.65 ? "Suspicious Device"         :
        simConfig.device_risk > 0.45 ? "Unrecognized Device Environment" :
        simConfig.device_risk > 0.25 ? "New / Unrecognized Device" :
                                       "Trusted Device";

      // Network
      const networkName =
        simConfig.ip_risk > 0.80 ? "TOR / Malicious IP Detected"  :
        simConfig.ip_risk > 0.65 ? "High-Risk IP / Proxy Detected" :
        simConfig.ip_risk > 0.45 ? "Suspicious Network"           :
        simConfig.ip_risk > 0.25 ? "Slightly Suspicious Network"  :
                                   "Trusted Network";

      // Amount (relative description — uses history when available)
      const amountName = (() => {
        const avg = userHistory.avg_30d;
        if (avg && avg > 0) {
          const ratio = totalAmount / avg;
          if (ratio > 6.0)  return `Very High Amount (${ratio.toFixed(1)}× your average)`;
          if (ratio > 3.5)  return `High Amount (${ratio.toFixed(1)}× your average)`;
          if (ratio > 2.0)  return `Above Average (${ratio.toFixed(1)}× your average)`;
          return "Amount is within your normal range.";
        }
        // No history — use absolute fallback
        if (totalAmount >= 10000) return "Large Transfer (≥ RM 10,000)";
        if (totalAmount >= 5000)  return "High-Value Transfer (≥ RM 5,000)";
        if (totalAmount >= 1000)  return "Moderate Transfer (≥ RM 1,000)";
        return "Normal Amount";
      })();

      // Behavior
      const hour = new Date().getHours();
      const behaviorName =
        hour >= 0 && hour <= 5  ? "Late-Night Transaction (High-Risk Hour)" :
        hour >= 22 || hour <= 7 ? "Off-Hours Transaction"                  :
        simConfig.location_risk > 0.6 ? "Behavioral Anomaly Detected"      :
                                         "Normal Behavioral Pattern";

      // ── Risk level thresholds: 0–34 Low, 35–69 Medium, 70+ High ─────────
      const riskLevel =
        data.risk_score >= 70 ? "High" :
        data.risk_score >= 35 ? "Medium" :
                                "Low";

      // ── Build payload (feature scores use `score` key to avoid pts confusion)
      const payload = {
        totalScore:  data.risk_score,
        ruleScore,
        mlScore,
        riskLevel,
        hardBlock,
        fusionWeights: fusionW,
        userHistory,
        status: (
          data.action === "ALLOW"             ? "SUCCESS"  :
          data.action === "BLOCK_TRANSACTION" ? "BLOCKED"  :
          "FLAGGED"
        ),
        riskDetails: {
          location: { name: locationName,   score: bd.location || 0 },
          network:  { name: networkName,    score: bd.network  || 0 },
          amount:   { name: amountName,     score: bd.amount   || 0 },
          behavior: { name: behaviorName,   score: bd.behavior || 0 },
          device:   { name: deviceName,     score: bd.device   || 0 },
        },
        aiModel: {
          verdict: aiVerdict,
          proba:   aiProba,
          mlScore
        },
        amount:       totalAmount,
        orderId:      transactionId,
        merchant:     "User2 (Recipient)",
        walletUsed:   selectedWallet,
        timestamp:    new Date().toLocaleString(),
        reasons:      data.reasons,
        otpToken:     data.otp_token,
        mlPrediction: data.ml_prediction,
        mlProba:      aiProba
      };

      saveToLocalStorage(payload);
      setLoading(false);

      if (data.action === "BLOCK_TRANSACTION") {
        navigate("/risk", { state: payload });
      } else if (data.action === "REQUIRE_OTP") {
        setModal({ show: true, title: "Security Verification", icon: "🔒", type: "otp", payload });
      } else {
        if (data.new_balance !== undefined) setUserBalance(data.new_balance);
        setModal({ show: true, title: "Transfer Approved", icon: "✅", type: "success", payload });
      }

    } catch (error) {
      setLoading(false);
      alert(`Error: ${error.message}`);
    }
  };

  const handleVerifyOTP = async () => {
    if (otpInput.length !== 6) { alert("Please enter 6-digit OTP."); return; }
    setIsVerifying(true);
    try {
      const response = await fetch("http://127.0.0.1:8000/api/v1/confirm-otp", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          otp_token: modal.payload.otpToken,
          otp_code:  otpInput
        })
      });
      const data = await response.json();
      if (response.ok) {
        setIsVerifying(false);
        if (data.new_balance !== undefined) setUserBalance(data.new_balance);
        setModal({ ...modal, show: false });
        navigate("/summary", { state: modal.payload });
      } else {
        throw new Error(data.detail || "Invalid OTP");
      }
    } catch (error) {
      setIsVerifying(false);
      alert(`Verification failed: ${error.message}`);
    }
  };

  const handleModalClose = () => {
    if (modal.type === "otp") return;
    navigate("/summary", { state: modal.payload });
  };

  return (
    <div className="transaction-page-wrapper">
      <div className="admin-floating-trigger" onClick={() => navigate("/admin")}>
        <span className="admin-pulse"></span>
        <span className="trigger-text">LAB</span>
      </div>

      <div
        onClick={() => navigate("/dashboard")}
        style={{
          position: "fixed", bottom: 24, right: 24, zIndex: 999,
          background: "#1e293b", color: "#fff",
          padding: "10px 18px", borderRadius: 12,
          fontSize: 12, fontWeight: 700, cursor: "pointer",
          boxShadow: "0 4px 16px rgba(15,23,42,0.2)",
          display: "flex", alignItems: "center", gap: 7,
          transition: "transform 0.2s",
        }}
        onMouseEnter={e => e.currentTarget.style.transform = "translateY(-2px)"}
        onMouseLeave={e => e.currentTarget.style.transform = "translateY(0)"}
      >
        📊 Dashboard
      </div>

      {loading && (
        <div className="loading-overlay">
          <div className="loading-spinner-box">
            <div className="spinner"></div>
            <p className="loading-phase">{analysisPhase}</p>
          </div>
        </div>
      )}

      {modal.show && (
        <div className="custom-modal-overlay">
          <div className="custom-modal-box">
            <div className="modal-icon">{modal.icon}</div>
            <h2 className="modal-title">{modal.title}</h2>

            {modal.type === "otp" ? (
              <div className="otp-modal-content">
                <p className="modal-desc">
                  Nexus AI detected a{" "}
                  <strong>Risk Score of {modal.payload.totalScore}</strong>.
                  Extra verification required.
                </p>
                <input
                  type="text"
                  className="otp-input-field"
                  maxLength="6"
                  placeholder="Enter 123456"
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ""))}
                />
                <div className="modal-btn-group">
                  <button
                    className="modal-action-btn verify-btn"
                    onClick={handleVerifyOTP}
                    disabled={isVerifying}
                  >
                    {isVerifying ? "VERIFYING..." : "AUTHORIZE"}
                  </button>
                  <button
                    className="modal-cancel-btn"
                    onClick={() => setModal({ ...modal, show: false })}
                  >
                    CANCEL
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="modal-desc">
                  Identity trust verified. Transfer of{" "}
                  <strong>RM {totalAmount.toFixed(2)}</strong> complete.
                </p>
                <button className="modal-action-btn" onClick={handleModalClose}>
                  VIEW SUMMARY
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <header className="brand-header">
        <div className="header-inner">
          <div className="brand-group">
            <h1 className="main-logo">Nexus<span>Pay</span></h1>
            <p className="nexus-tag">SECURE AI TRANSFER</p>
          </div>
          <div className="header-right">
            <div className="user-profile-info">
              <span className="u-label">SENDER</span>
              <span className="u-name">User1 (Micaela)</span>
            </div>
            <div className="user-avatar">U1</div>
          </div>
        </div>
      </header>

      <main className="checkout-container">
        <div className="card-panel left-panel">
          <section className="balance-display-card">
            <div className="balance-label">Available Balance</div>
            <div className="balance-amount">
              RM{" "}
              {userBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </div>
            <div className="balance-badge">Main Wallet</div>
          </section>

          <section className="transfer-input-section">
            <h3 className="panel-title">RECIPIENT</h3>
            <div className="recipient-box">
              <div className="recipient-avatar">U2</div>
              <div className="recipient-info">
                <p className="r-name">User2 (Demo Target)</p>
                <p className="r-id">ID: 8820-9912-001</p>
              </div>
            </div>

            <h3 className="panel-title" style={{ marginTop: "25px" }}>
              TRANSFER AMOUNT
            </h3>
            <div className="amount-input-container">
              <span className="currency-prefix">RM</span>
              <input
                type="number"
                className="user-amount-input"
                placeholder="0.00"
                value={userInputAmount}
                onChange={(e) => setUserInputAmount(e.target.value)}
              />
            </div>
          </section>

          <section className="wallet-section">
            <h3 className="panel-title">FUNDING SOURCE</h3>
            <div className="wallet-grid">
              {[
                { id: "ShopeePay", img: shopeeImg, name: "ShopeePay"  },
                { id: "TnG",       img: tngImg,    name: "TnG eWallet" },
                { id: "GrabPay",   img: grabImg,   name: "GrabPay"    },
              ].map((w) => (
                <div
                  key={w.id}
                  className={`wallet-item ${selectedWallet === w.id ? "active" : ""}`}
                  onClick={() => setSelectedWallet(w.id)}
                >
                  <div className="img-holder">
                    <img src={w.img} alt={w.name} />
                  </div>
                  <span>{w.name}</span>
                </div>
              ))}
            </div>
          </section>
        </div>

        <div className="card-panel right-panel">
          <div className="order-summary-top">
            <h3 className="panel-title">REVIEW</h3>
            <div className="summary-card-inner">
              <div className="summary-line">
                <span>To</span>
                <strong>User2</strong>
              </div>
              <div className="summary-line">
                <span>Via</span>
                <strong>{selectedWallet}</strong>
              </div>
            </div>
          </div>

          <div className="order-summary-bottom">
            <div className="price-breakdown">
              <div className="price-row total">
                <span>Total Amount</span>
                <span className="total-price">RM {totalAmount.toFixed(2)}</span>
              </div>
            </div>
            <button
              className="pay-btn"
              onClick={handlePayment}
              disabled={loading}
            >
              {loading
                ? "AI PROCESSING..."
                : `SEND RM ${totalAmount.toFixed(2)}`}
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}