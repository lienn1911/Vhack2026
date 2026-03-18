import React, { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import "./TransactionPage.css";

import tngImg from "./assets/tng.png";
import grabImg from "./assets/grabpay.png";
import shopeeImg from "./assets/shopeepay.png";

export default function TransactionPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [analysisPhase, setAnalysisPhase] = useState("");

  const [selectedWallet, setSelectedWallet] = useState("ShopeePay");
  const [userInputAmount, setUserInputAmount] = useState("");
  const [otpInput, setOtpInput] = useState("");
  const [userBalance, setUserBalance] = useState(0);

  // Fix transaction ID with useRef to prevent regeneration on re-render
  const transactionIdRef = useRef("TRF-" + Math.floor(Math.random() * 900000 + 100000));
  const transactionId = transactionIdRef.current;

  const [modal, setModal] = useState({
    show: false,
    title: "",
    icon: "",
    type: "",
    payload: null
  });

  const totalAmount = parseFloat(userInputAmount) || 0;

  // Sync user balance from backend on mount
  // FIX: removed init-user call here — init-user now only creates user if not exists
  // calling it every mount was resetting balance back to 1,000,000 on every page load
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

  useEffect(() => {
    syncBalanceWithBackend();
  }, [syncBalanceWithBackend]);

  const saveToLocalStorage = (data) => {
    const existingLogs = JSON.parse(localStorage.getItem("riskLogs") || "[]");
    const updatedLogs = [...existingLogs, data].slice(-20);
    localStorage.setItem("riskLogs", JSON.stringify(updatedLogs));
  };

  // Submit transaction for AI risk analysis
  const handlePayment = async () => {
    if (totalAmount <= 0) {
      alert("Please enter a valid amount.");
      return;
    }

    // Check if amount exceeds available balance
    if (totalAmount > userBalance) {
      alert(`Insufficient balance. Your available balance is RM ${userBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}.`);
      return;
    }

    // Read simulator config from Admin Lab
    const simConfig = JSON.parse(localStorage.getItem("simulator_config")) || {
      current_lat: 3.1390,
      current_lon: 101.6869,
      device_risk: 0.1,
      ip_risk: 0.1,
      location_risk: 0.0,
      location_name: "Kuala Lumpur (Home)"
    };

    setLoading(true);
    setOtpInput("");

    const phases = [
      "Securing Tunnel...",
      "Analyzing Behavioral Patterns...",
      "Nexus AI Identity Trust Check...",
      "Finalizing Security Result..."
    ];
    phases.forEach((text, index) => {
      setTimeout(() => setAnalysisPhase(text), index * 600);
    });

    try {
      const response = await fetch("http://127.0.0.1:8000/api/v1/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sender_id: "user1",
          receiver_id: "user2",
          amount: Number(totalAmount.toFixed(2)),
          input_password: "123456",
          current_lat: simConfig.current_lat,
          current_lon: simConfig.current_lon,
          device_risk: simConfig.device_risk,
          ip_risk: simConfig.ip_risk,
          location_risk: simConfig.location_risk
        })
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Backend error");

      // Extract breakdown scores from backend response
      const bd = data.audit_info?.breakdown || {};

      // Derive human-readable labels from simulator risk values
      const deviceName =
        simConfig.device_risk > 0.7 ? "Compromised Device" :
        simConfig.device_risk > 0.3 ? "Unrecognized Device" :
        "Trusted Device";

      const networkName =
        simConfig.ip_risk > 0.7 ? "High-Risk / Proxy Network" :
        simConfig.ip_risk > 0.3 ? "Suspicious Network" :
        "Trusted Network";

      const dist = data.audit_info?.distance || 0;
      const locationName = dist > 50 ? `Away from home (${dist}km)` : `Near home (${dist}km)`;

      // Build full risk payload passed to summary/risk pages
      const payload = {
        totalScore: data.risk_score,
        riskLevel: data.risk_score >= 80 ? "High" : (data.risk_score >= 20 ? "Medium" : "Low"),
        status: data.action === "ALLOW" ? "SUCCESS" : (data.action === "BLOCK_TRANSACTION" ? "BLOCKED" : "FLAGGED"),
        riskDetails: {
          location: { name: locationName,                                                        pts: bd.location || 0 },
          network:  { name: networkName,                                                         pts: bd.network  || 0 },
          amount:   { name: totalAmount >= 500 ? "High Value Alert (≥RM500)" : "Normal Amount", pts: bd.amount   || 0 },
          behavior: { name: "Time / Behavior Pattern",                                           pts: bd.behavior || 0 },
          device:   { name: deviceName,                                                          pts: bd.device   || 0 },
          aiModel:  { name: "AI Score",                                                          pts: bd.ai       || 0 }
        },
        amount: totalAmount,
        orderId: transactionId,
        merchant: "User2 (Recipient)",
        walletUsed: selectedWallet,
        timestamp: new Date().toLocaleString(),
        reasons: data.reasons,
        otpToken: data.otp_token
      };

      saveToLocalStorage(payload);
      setLoading(false);

      // Route based on risk decision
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

  // Verify OTP and complete pending transaction
  const handleVerifyOTP = async () => {
    if (otpInput.length !== 6) {
      alert("Please enter 6-digit OTP.");
      return;
    }
    setIsVerifying(true);
    try {
      const response = await fetch("http://127.0.0.1:8000/api/v1/confirm-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          otp_token: modal.payload.otpToken,
          otp_code: otpInput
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
                  Nexus AI detected a <strong>Risk Score of {modal.payload.totalScore}</strong>. Extra verification required.
                </p>
                <input
                  type="text" className="otp-input-field" maxLength="6" placeholder="Enter 123456"
                  value={otpInput} onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ""))}
                />
                <div className="modal-btn-group">
                  <button className="modal-action-btn verify-btn" onClick={handleVerifyOTP} disabled={isVerifying}>
                    {isVerifying ? "VERIFYING..." : "AUTHORIZE"}
                  </button>
                  <button className="modal-cancel-btn" onClick={() => setModal({ ...modal, show: false })}>CANCEL</button>
                </div>
              </div>
            ) : (
              <>
                <p className="modal-desc">Identity trust verified. Transfer of <strong>RM {totalAmount.toFixed(2)}</strong> complete.</p>
                <button className="modal-action-btn" onClick={handleModalClose}>VIEW SUMMARY</button>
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
            <div className="balance-amount">RM {userBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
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

            <h3 className="panel-title" style={{ marginTop: "25px" }}>TRANSFER AMOUNT</h3>
            <div className="amount-input-container">
              <span className="currency-prefix">RM</span>
              <input
                type="number" className="user-amount-input" placeholder="0.00"
                value={userInputAmount} onChange={(e) => setUserInputAmount(e.target.value)}
              />
            </div>
          </section>

          <section className="wallet-section">
            <h3 className="panel-title">FUNDING SOURCE</h3>
            <div className="wallet-grid">
              {[
                { id: "ShopeePay", img: shopeeImg, name: "ShopeePay" },
                { id: "TnG",       img: tngImg,    name: "TnG eWallet" },
                { id: "GrabPay",   img: grabImg,   name: "GrabPay" },
              ].map((w) => (
                <div key={w.id} className={`wallet-item ${selectedWallet === w.id ? "active" : ""}`} onClick={() => setSelectedWallet(w.id)}>
                  <div className="img-holder"><img src={w.img} alt={w.name} /></div>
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
              <div className="summary-line"><span>To</span><strong>User2</strong></div>
              <div className="summary-line"><span>Via</span><strong>{selectedWallet}</strong></div>
            </div>
          </div>

          <div className="order-summary-bottom">
            <div className="price-breakdown">
              <div className="price-row total">
                <span>Total Amount</span>
                <span className="total-price">RM {totalAmount.toFixed(2)}</span>
              </div>
            </div>
            <button className="pay-btn" onClick={handlePayment} disabled={loading}>
              {loading ? "AI PROCESSING..." : `SEND RM ${totalAmount.toFixed(2)}`}
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}