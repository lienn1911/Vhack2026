 import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import "./AdminDashboard.css";

// ─────────────────────────────────────────────────────────────────────────────
// DEMO SCENARIOS
// Each scenario explains: what it simulates, why it triggers, expected result
// amount: auto-filled into the transfer input via localStorage
// ─────────────────────────────────────────────────────────────────────────────
const SCENARIOS = [
  // ── APPROVE ────────────────────────────────────────────────────────────────
  {
    group:  "✅ APPROVE",
    color:  "#22c55e",
    bg:     "#f0fdf4",
    border: "#86efac",
    items: [
      {
        id: "approve_normal",
        name: "Normal Transfer",
        icon: "🏠",
        amount: 200,
        lat: 3.1390, lon: 101.6869,
        device_risk: 0.1, ip_risk: 0.1, location_risk: 0.0,
        why: "Home location · trusted device · clean IP · normal amount",
        trigger: "All signals low → Final score < 35 → APPROVE",
      },
      {
        id: "approve_ai_saves",
        name: "AI Overrides High Rule",
        icon: "🛡️",
        amount: 200,
        lat: 3.1390, lon: 101.6869,
        device_risk: 0.3, ip_risk: 0.25, location_risk: 0.2,
        why: "Slightly new device + minor IP flag, but AI sees normal pattern",
        trigger: "Rule score moderate, ML proba low → AI shifts weight → APPROVE",
      },
    ]
  },

  // ── OTP / FLAG ─────────────────────────────────────────────────────────────
  {
    group:  "⚠️ OTP REQUIRED",
    color:  "#f59e0b",
    bg:     "#fffbeb",
    border: "#fcd34d",
    items: [
      {
        id: "flag_tor",
        name: "TOR / Proxy IP",
        icon: "🌐",
        amount: 1,
        lat: 3.1390, lon: 101.6869,
        device_risk: 0.1, ip_risk: 0.9, location_risk: 0.1,
        why: "TOR/proxy detected (ip_risk 0.9) but device & location are normal, amount is small",
        trigger: "High ML score capped by Small Amount Guard (≤RM50) → OTP",
      },
      {
        id: "flag_night",
        name: "Late-Night + Away",
        icon: "🌙",
        amount: 800,
        lat: 3.2500, lon: 101.7500,
        device_risk: 0.2, ip_risk: 0.2, location_risk: 0.75,
        override_hour: 2,
        why: "Behavioral anomaly: off-hours (2AM) + location risk signal elevated",
        trigger: "Behavior score high + moderate rule score → 35–69 → OTP",
      },
      {
        id: "flag_london",
        name: "Travelling Abroad",
        icon: "✈️",
        amount: 1500,
        lat: 51.5074, lon: -0.1278,
        device_risk: 0.3, ip_risk: 0.2, location_risk: 0.8,
        why: "User is in London on a trip — far from home but device & IP are clean. Normal travel scenario.",
        trigger: "Distance raises score but no hard signals → capped at OTP zone → OTP only",
      },
      {
        id: "flag_large",
        name: "Unusually Large Amount",
        icon: "💸",
        amount: 50000,
        lat: 3.1390, lon: 101.6869,
        device_risk: 0.1, ip_risk: 0.1, location_risk: 0.0,
        why: "Amount is ~20× user's average transaction, approaches daily limit",
        trigger: "Amount score spikes → rule score elevated → OTP",
      },
    ]
  },

  // ── BLOCK ──────────────────────────────────────────────────────────────────
  {
    group:  "🚫 BLOCK",
    color:  "#ef4444",
    bg:     "#fef2f2",
    border: "#fca5a5",
    items: [
      {
        id: "block_severely_compromised",
        name: "Severely Compromised Device",
        icon: "💀",
        amount: 5000,
        lat: 3.1390, lon: 101.6869,
        device_risk: 0.9, ip_risk: 0.2, location_risk: 0.1,
        why: "Device integrity at 90% — the ONE signal strong enough to block alone (possible account takeover)",
        trigger: "Tier 1: device > 0.85 (single extremely strong signal) → floor 82 → BLOCK",
      },
      {
        id: "block_device_ip",
        name: "Compromised Device + Bad IP",
        icon: "🔐",
        amount: 5000,
        lat: 3.1390, lon: 101.6869,
        device_risk: 0.8, ip_risk: 0.8, location_risk: 0.3,
        why: "Compromised device AND malicious IP simultaneously — two strong independent signals",
        trigger: "Tier 2: device > 0.7 AND ip > 0.7 → floor 88 → BLOCK",
      },
      {
        id: "block_tor_travel",
        name: "TOR/Proxy + Far From Home",
        icon: "🌐",
        amount: 3000,
        lat: 40.7128, lon: -74.0060,
        device_risk: 0.2, ip_risk: 0.85, location_risk: 0.5,
        why: "High-risk IP + 15,000km from home — legitimate travellers don't use TOR/proxy",
        trigger: "Tier 2: ip > 0.75 AND dist > 3000km → floor 82 → BLOCK",
      },
      {
        id: "block_attacker",
        name: "Full Attacker Profile",
        icon: "🔴",
        amount: 10000,
        lat: 40.7128, lon: -74.0060,
        device_risk: 0.9, ip_risk: 0.88, location_risk: 0.9,
        why: "All signals critical: compromised device + malicious IP + far away + behavioral anomaly",
        trigger: "Tier 1 + Tier 2: multiple hard signals → ML 96%+ → Final 90+ → BLOCK",
      },
    ]
  },
];

export default function AdminDashboard() {
  const navigate  = useNavigate();
  const [active,  setActive]  = useState(null);
  const [toast,   setToast]   = useState({ show: false, msg: "" });

  const showToast = (msg) => {
    setToast({ show: true, msg });
    setTimeout(() => setToast({ show: false, msg: "" }), 2500);
  };

  const applyScenario = (s) => {
    const cfg = {
      current_lat:   s.lat,
      current_lon:   s.lon,
      device_risk:   s.device_risk,
      ip_risk:       s.ip_risk,
      location_risk: s.location_risk,
      location_name: s.name,
      demo_amount:   s.amount,   // TransactionPage reads this to pre-fill
      ...(s.override_hour !== undefined ? { override_hour: s.override_hour } : {}),
    };
    localStorage.setItem("simulator_config", JSON.stringify(cfg));
    setActive(s.id);
    showToast(`✓ "${s.name}" loaded — amount RM ${s.amount.toLocaleString()} pre-filled`);
  };

  const goTransfer = () => navigate("/");

  return (
    <div className="admin-page-wrapper">

      {/* Toast */}
      {toast.show && (
        <div className="admin-toast">
          <span className="toast-pulse" />
          {toast.msg}
        </div>
      )}

      {/* Header */}
      <header className="admin-nav">
        <div className="admin-brand-group">
          <div className="admin-logo-dot" />
          <h1>Nexus<span>Lab</span> <small>DEMO SCENARIO LAUNCHER</small></h1>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button className="exit-btn" style={{ background: "#1e40af" }} onClick={goTransfer}>
            ← GO TO TRANSFER
          </button>
        </div>
      </header>
      {/* Scenario groups */}
      <main style={{ padding: "32px 36px 60px", display: "flex", flexDirection: "column", gap: 32 }}>
        {SCENARIOS.map(group => (
          <div key={group.group}>

            {/* Group header */}
            <div style={{
              display: "flex", alignItems: "center", gap: 10,
              marginBottom: 14,
            }}>
              <div style={{
                width: 4, height: 20, borderRadius: 3,
                background: group.color,
              }} />
              <h2 style={{
                margin: 0, fontSize: 13, fontWeight: 800,
                color: group.color, textTransform: "uppercase", letterSpacing: 1.5,
              }}>
                {group.group}
              </h2>
            </div>

            {/* Scenario cards */}
            <div style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
              gap: 14,
            }}>
              {group.items.map(s => {
                const isActive = active === s.id;
                return (
                  <div
                    key={s.id}
                    onClick={() => applyScenario(s)}
                    style={{
                      background: isActive ? `${group.color}14` : "rgba(255,255,255,0.03)",
                      border: `1.5px solid ${isActive ? group.color : "rgba(255,255,255,0.07)"}`,
                      borderRadius: 14,
                      padding: "18px 20px",
                      cursor: "pointer",
                      transition: "all 0.2s",
                      boxShadow: isActive
                        ? `0 0 0 3px ${group.color}22`
                        : "none",
                    }}
                    onMouseEnter={e => {
                      if (!isActive) { e.currentTarget.style.borderColor = group.color; e.currentTarget.style.background = `${group.color}0a`; }
                    }}
                    onMouseLeave={e => {
                      if (!isActive) { e.currentTarget.style.borderColor = "rgba(255,255,255,0.07)"; e.currentTarget.style.background = "rgba(255,255,255,0.03)"; }
                    }}
                  >
                    {/* Card header */}
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <span style={{
                          fontSize: 22,
                          background: group.bg,
                          border: `1px solid ${group.border}`,
                          borderRadius: 8,
                          width: 40, height: 40,
                          display: "flex", alignItems: "center", justifyContent: "center",
                        }}>
                          {s.icon}
                        </span>
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 14, color: "#f1f5f9" }}>
                            {s.name}
                          </div>
                          <div style={{
                            fontSize: 12, fontWeight: 700,
                            color: group.color, marginTop: 1,
                          }}>
                            RM {s.amount.toLocaleString()}
                          </div>
                        </div>
                      </div>
                      {isActive && (
                        <span style={{
                          fontSize: 10, fontWeight: 800,
                          background: group.color, color: "#fff",
                          padding: "3px 8px", borderRadius: 6,
                        }}>
                          ACTIVE
                        </span>
                      )}
                    </div>

                    {/* Why */}
                    <div style={{
                      fontSize: 13, color: "#cbd5e1",
                      marginBottom: 10, lineHeight: 1.6,
                    }}>
                      <strong style={{ color: "#f1f5f9" }}>Scenario: </strong>
                      {s.why}
                    </div>

                    {/* Trigger */}
                    <div style={{
                      fontSize: 11, padding: "7px 10px",
                      background: group.bg, border: `1px solid ${group.border}`,
                      borderRadius: 8, color: group.color, fontWeight: 600,
                      lineHeight: 1.4,
                    }}>
                      🎯 {s.trigger}
                    </div>

                    {/* Risk Signal Badges — plain-language, icon-driven */}
                    <div style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr 1fr",
                      gap: 7, marginTop: 14,
                      borderTop: "1px solid rgba(255,255,255,0.06)",
                      paddingTop: 12,
                    }}>
                      {[
                        {
                          icon:    s.device_risk >= 0.7 ? "💀" : s.device_risk >= 0.3 ? "❓" : "✅",
                          label:   "Phone",
                          val:     s.device_risk,
                          getText: v => v >= 0.7 ? "Hacked" : v >= 0.3 ? "Unknown" : "Safe",
                          getDesc: v => v >= 0.7 ? "Device is compromised" : v >= 0.3 ? "New device detected" : "Your usual device",
                        },
                        {
                          icon:    s.ip_risk >= 0.7 ? "🚨" : s.ip_risk >= 0.3 ? "⚠️" : "✅",
                          label:   "Network",
                          val:     s.ip_risk,
                          getText: v => v >= 0.7 ? "Danger" : v >= 0.3 ? "Risky" : "Safe",
                          getDesc: v => v >= 0.7 ? "Hidden / fake IP" : v >= 0.3 ? "Suspicious network" : "Normal connection",
                        },
                        {
                          icon:    s.location_risk >= 0.7 ? "🔴" : s.location_risk >= 0.3 ? "🟡" : "🟢",
                          label:   "Behaviour",
                          val:     s.location_risk,
                          getText: v => v >= 0.7 ? "Abnormal" : v >= 0.3 ? "Unusual" : "Normal",
                          getDesc: v => v >= 0.7 ? "Very odd pattern" : v >= 0.3 ? "Slightly odd" : "Looks like you",
                        },
                      ].map(r => {
                        const isHigh = r.val >= 0.7;
                        const isMid  = r.val >= 0.3 && r.val < 0.7;
                        const c      = isHigh ? "#ef4444" : isMid ? "#f59e0b" : "#22c55e";
                        const bg     = isHigh ? "rgba(239,68,68,0.08)" : isMid ? "rgba(245,158,11,0.08)" : "rgba(34,197,94,0.08)";
                        const border = isHigh ? "rgba(239,68,68,0.25)" : isMid ? "rgba(245,158,11,0.25)" : "rgba(34,197,94,0.25)";
                        return (
                          <div key={r.label} style={{
                            display: "flex", flexDirection: "column",
                            alignItems: "center", textAlign: "center",
                            background: bg,
                            border: `1px solid ${border}`,
                            borderRadius: 10,
                            padding: "8px 6px",
                            gap: 3,
                          }}>
                            <span style={{ fontSize: 18, lineHeight: 1 }}>{r.icon}</span>
                            <span style={{ fontSize: 11, fontWeight: 800, color: c, letterSpacing: 0.3 }}>
                              {r.getText(r.val)}
                            </span>
                            <span style={{ fontSize: 10, color: "#64748b", lineHeight: 1.3 }}>
                              {r.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </main>
    </div>
  );
}