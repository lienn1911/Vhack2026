import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import "./TrustSummaryPage.css";

const RULE_LAYERS = [
  { key: "location", label: "Location",           secureDesc: "You are transacting from your usual location.", weight: "12%" },
  { key: "network",  label: "Network Security",   secureDesc: "Your network connection looks normal.",         weight: "22%" },
  { key: "amount",   label: "Transaction Amount", secureDesc: "Amount is within your normal range.",           weight: "18%" },
  { key: "behavior", label: "Behavior & Time",    secureDesc: "No unusual activity detected.",                 weight: "18%" },
  { key: "device",   label: "Device Integrity",   secureDesc: "Your device is recognized and trusted.",        weight: "30%" },
];

const getBar = (score) => {
  if (score >= 70) return { color: "#ef4444", label: "HIGH",     bg: "#fef2f2", border: "#fca5a5" };
  if (score >= 50) return { color: "#f59e0b", label: "MODERATE", bg: "#fffbeb", border: "#fcd34d" };
  if (score >= 30) return { color: "#f59e0b", label: "LOW",      bg: "#fffbeb", border: "#fcd34d" };
  return                  { color: "#22c55e", label: "SECURE",   bg: "#f0fdf4", border: "#86efac" };
};

const getFinalColor = (s) =>
  s >= 70 ? "#ef4444" : s >= 35 ? "#f59e0b" : "#22c55e";

const getAiStyle = (verdict) => {
  if (verdict === "Trusted")    return { bg: "#f0fdf4", border: "#86efac", color: "#15803d", tag: "TRUSTED ▼",    emoji: "🛡️" };
  if (verdict === "Suspicious") return { bg: "#fef2f2", border: "#fca5a5", color: "#dc2626", tag: "SUSPICIOUS ▲", emoji: "🚨" };
  return                               { bg: "#f8fafc", border: "#e2e8f0", color: "#64748b", tag: "NEUTRAL —",    emoji: "🤖" };
};

export default function TrustSummaryPage() {
  const { state: payload } = useLocation();
  const navigate = useNavigate();

  if (!payload) return (
    <div style={{ textAlign: "center", padding: "80px 20px" }}>
      <p style={{ color: "#64748b" }}>No transaction data found.</p>
      <button onClick={() => navigate("/")} style={{ marginTop: 16, padding: "10px 24px", borderRadius: 8, background: "#1e293b", color: "#fff", border: "none", cursor: "pointer" }}>
        Back to Home
      </button>
    </div>
  );

  const {
    riskDetails = {}, status, totalScore = 0, amount = 0, orderId,
    ruleScore = 0, mlScore = 0, hardBlock = false,
    fusionWeights = { rule: 0.40, ml: 0.60 },
    userHistory = {},
    aiModel = { verdict: "Neutral", proba: 0.5 }
  } = payload;

  const safe = {
    location: { score: 0, name: "" }, network:  { score: 0, name: "" },
    amount:   { score: 0, name: "" }, behavior: { score: 0, name: "" },
    device:   { score: 0, name: "" }, ...riskDetails
  };

  const verdict  = aiModel?.verdict || "Neutral";
  const aiProba  = aiModel?.proba   ?? 0.5;
  const ai       = getAiStyle(verdict);
  const approved = status === "SUCCESS";

  // Fusion label
  const fusionNote =
    verdict === "Trusted"    ? `shifted toward Rule (${(fusionWeights.rule*100).toFixed(0)}/${(fusionWeights.ml*100).toFixed(0)})` :
    verdict === "Suspicious" ? `shifted toward AI (${(fusionWeights.rule*100).toFixed(0)}/${(fusionWeights.ml*100).toFixed(0)})` :
                               `balanced (${(fusionWeights.rule*100).toFixed(0)}/${(fusionWeights.ml*100).toFixed(0)})`;

  return (
    <div className="risk-page-root">
      <div className="risk-alert-wrapper">
        <div className="horizontal-layout-container">

          {/* ── LEFT PANEL ─────────────────────────────────────────────────── */}
          <div className="analysis-section-left">
            <h3 className="analysis-section-title">AI Risk Analysis</h3>

            <div className="analysis-container">
              {RULE_LAYERS.map(({ key, label, secureDesc, weight }) => {
                const score   = safe[key]?.score ?? 0;
                const rawDesc = safe[key]?.name || "";
                const isNormal = !rawDesc || rawDesc === secureDesc;
                const desc  = isNormal ? secureDesc : rawDesc;
                const bar   = isNormal ? getBar(0) : getBar(score);
                return (
                  <div key={key} style={{
                    padding: "12px 14px", marginBottom: 8, borderRadius: 10,
                    background: bar.bg, border: `1px solid ${bar.border}`
                  }}>
                    {/* Header row */}
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: "#1e293b" }}>
                        {label}
                        <span style={{ fontWeight: 400, fontSize: 11, color: "#94a3b8", marginLeft: 5 }}>({weight})</span>
                      </span>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontSize: 15, fontWeight: 800, color: bar.color }}>{score}</span>
                        <span style={{
                          fontSize: 10, fontWeight: 700, padding: "2px 7px",
                          borderRadius: 4, background: "#fff",
                          color: bar.color, border: `1px solid ${bar.border}`
                        }}>
                          {bar.label}
                        </span>
                      </div>
                    </div>

                    {/* Description */}
                    <p style={{ margin: "0 0 7px", fontSize: 12, color: "#475569" }}>{desc}</p>

                    {/* Progress bar */}
                    <div style={{ height: 5, borderRadius: 3, background: "#e2e8f0", overflow: "hidden" }}>
                      <div style={{
                        height: "100%", width: `${Math.min(100, score)}%`,
                        background: bar.color, borderRadius: 3,
                        transition: "width 0.5s ease"
                      }} />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Rule formula */}
            <div style={{
              marginTop: 10, padding: "8px 12px", borderRadius: 8,
              background: "#f8fafc", border: "1px solid #e2e8f0",
              fontSize: 11, color: "#64748b"
            }}>
              Rule = 0.12·L + 0.22·N + 0.18·A + 0.18·B + 0.30·D =&nbsp;
              <strong style={{ color: "#1e293b" }}>{ruleScore}/100</strong>
            </div>


          </div>

          {/* ── RIGHT PANEL ────────────────────────────────────────────────── */}
          <div className="summary-section-right">

            {/* Status badge */}
            <div style={{ textAlign: "center", marginBottom: 20 }}>
              <div style={{
                width: 64, height: 64, borderRadius: 16, margin: "0 auto 12px",
                display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: 28,
                background: approved ? "#f0fdf4" : "#fffbeb",
                border:     approved ? "2px solid #86efac" : "2px solid #fcd34d"
              }}>
                {approved ? "✓" : "⚠️"}
              </div>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: "#1e293b" }}>
                {approved ? "Transfer Approved" : "Transfer Flagged"}
              </h2>
              <p style={{ margin: "4px 0 0", fontSize: 13, color: "#64748b" }}>
                {approved
                  ? "All checks passed — cleared by Nexus AI"
                  : "Risk detected — please review the analysis"}
              </p>

              {/* Explain why AI is high but still flagged not blocked */}
              {!approved && !hardBlock && mlScore >= 70 && (
                <div style={{
                  marginTop: 12, padding: "10px 14px", borderRadius: 8,
                  background: "#fffbeb", border: "1px solid #fcd34d",
                  fontSize: 12, color: "#92400e", textAlign: "left"
                }}>
                  <div style={{ fontWeight: 700, marginBottom: 6 }}>⚠ Why flagged instead of blocked?</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    {amount <= 50 && (
                      <div>• Low transfer amount (RM {amount?.toFixed(2)}) — small amount protection applied</div>
                    )}
                    {ruleScore < 40 && (
                      <div>• Rule engine overall risk is low ({ruleScore}/100) — ML alone cannot trigger a block</div>
                    )}
                    <div>• OTP verification was required as a precaution</div>
                  </div>
                </div>
              )}

            </div>

            {/* Ref + Amount */}
            <div style={{
              padding: "12px 16px", borderRadius: 10,
              background: "#f8fafc", border: "1px solid #e2e8f0",
              marginBottom: 14
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ fontSize: 12, color: "#64748b" }}>Reference</span>
                <span style={{ fontSize: 12, fontWeight: 700, color: "#1e293b", fontFamily: "monospace" }}>{orderId}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ fontSize: 12, color: "#64748b" }}>Amount</span>
                <span style={{ fontSize: 16, fontWeight: 800, color: getFinalColor(totalScore) }}>
                  RM {amount?.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Score fusion card */}
            <div style={{
              padding: "14px 16px", borderRadius: 10,
              background: "#f8fafc", border: "1px solid #e2e8f0", marginBottom: 14
            }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", marginBottom: 12 }}>
                Adaptive Fusion — {fusionNote}
              </div>

              {/* Three boxes */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 16px 1fr 16px 1fr", alignItems: "center", gap: 4 }}>
                {/* Rule */}
                <div style={{ textAlign: "center", padding: "10px 4px", borderRadius: 8, background: "#fff", border: "1px solid #e2e8f0" }}>
                  <div style={{ fontSize: 10, color: "#94a3b8", marginBottom: 2 }}>RULE</div>
                  <div style={{ fontSize: 24, fontWeight: 800, color: getFinalColor(ruleScore), lineHeight: 1 }}>{ruleScore}</div>
                  <div style={{ fontSize: 10, color: "#94a3b8", marginTop: 2 }}>×{(fusionWeights.rule*100).toFixed(0)}%</div>
                </div>

                <div style={{ textAlign: "center", color: "#cbd5e1", fontWeight: 700, fontSize: 16 }}>+</div>

                {/* ML */}
                <div style={{ textAlign: "center", padding: "10px 4px", borderRadius: 8, background: ai.bg, border: `1px solid ${ai.border}` }}>
                  <div style={{ fontSize: 10, color: ai.color, marginBottom: 2 }}>AI/ML</div>
                  <div style={{ fontSize: 24, fontWeight: 800, color: ai.color, lineHeight: 1 }}>{mlScore}</div>
                  <div style={{ fontSize: 10, color: ai.color, marginTop: 2 }}>×{(fusionWeights.ml*100).toFixed(0)}%</div>
                </div>

                <div style={{ textAlign: "center", color: "#cbd5e1", fontWeight: 700, fontSize: 16 }}>=</div>

                {/* Final */}
                <div style={{
                  textAlign: "center", padding: "10px 4px", borderRadius: 8,
                  background: getFinalColor(totalScore),
                  border: `1px solid ${getFinalColor(totalScore)}`
                }}>
                  <div style={{ fontSize: 10, color: "#fff", marginBottom: 2, opacity: 0.8 }}>FINAL</div>
                  <div style={{ fontSize: 24, fontWeight: 800, color: "#fff", lineHeight: 1 }}>{totalScore}</div>
                  <div style={{ fontSize: 10, color: "#fff", marginTop: 2, opacity: 0.8 }}>/100</div>
                </div>
              </div>

              {/* Hard block */}
              {hardBlock && (
                <div style={{
                  marginTop: 10, padding: "6px 10px", borderRadius: 6,
                  background: "#fef2f2", border: "1px solid #fca5a5",
                  fontSize: 11, color: "#dc2626", fontWeight: 600
                }}>
                  ⚠ Hard Block Override Active
                </div>
              )}

              {/* Thresholds */}
              <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
                {[
                  { label: "0–34 ALLOW", bg: "#f0fdf4", color: "#15803d" },
                  { label: "35–69 OTP",  bg: "#fffbeb", color: "#b45309" },
                  { label: "70+ BLOCK",  bg: "#fef2f2", color: "#dc2626" },
                ].map(t => (
                  <span key={t.label} style={{
                    fontSize: 10, fontWeight: 700, padding: "3px 8px",
                    borderRadius: 4, background: t.bg, color: t.color
                  }}>{t.label}</span>
                ))}
              </div>
            </div>

            {/* AI Witness */}
            <div style={{
              padding: "12px 14px", borderRadius: 10,
              background: ai.bg, border: `1.5px solid ${ai.border}`, marginBottom: 16
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: ai.color }}>
                  {ai.emoji} AI TRUST WITNESS
                </span>
                <span style={{
                  fontSize: 10, fontWeight: 700, padding: "2px 8px",
                  borderRadius: 4, background: "#fff",
                  color: ai.color, border: `1px solid ${ai.border}`
                }}>
                  {ai.tag}
                </span>
              </div>

              {/* Fraud prob bar */}
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 11, color: "#94a3b8", whiteSpace: "nowrap" }}>Fraud prob.</span>
                <div style={{ flex: 1, height: 7, borderRadius: 4, background: "#e2e8f0", overflow: "hidden" }}>
                  <div style={{
                    height: "100%", width: `${Math.round(aiProba * 100)}%`,
                    background: ai.color, borderRadius: 4, transition: "width 0.6s ease"
                  }} />
                </div>
                <span style={{ fontSize: 13, fontWeight: 700, color: ai.color, minWidth: 34 }}>
                  {Math.round(aiProba * 100)}%
                </span>
              </div>
            </div>

            {/* Actions */}
            <div style={{ display: "flex", gap: 10 }}>
              <button
                onClick={() => navigate("/")}
                style={{
                  flex: 1, padding: "12px 0", borderRadius: 10, cursor: "pointer",
                  background: "#f8fafc", border: "1.5px solid #e2e8f0",
                  fontSize: 13, fontWeight: 700, color: "#475569"
                }}
              >
                ← New Transfer
              </button>
              <button
                onClick={() => navigate("/dashboard")}
                style={{
                  flex: 2, padding: "12px 0", borderRadius: 10, cursor: "pointer",
                  background: "#1e293b", border: "none",
                  fontSize: 13, fontWeight: 700, color: "#fff"
                }}
              >
                View Dashboard
              </button>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}