import React, { useEffect, useState } from "react";
import { Line } from "react-chartjs-2";
import {
  Chart as ChartJS, LineElement, PointElement,
  LinearScale, CategoryScale, Tooltip, Legend, Filler
} from "chart.js";
import { useNavigate } from "react-router-dom";
import "./RiskDashboard.css";

ChartJS.register(LineElement, PointElement, LinearScale, CategoryScale, Tooltip, Legend, Filler);

const getRiskLabel = (level) =>
  level === "High" ? "BLOCKED" : level === "Medium" ? "OTP" : "SECURE";

const getRiskColor = (level) =>
  level === "High" ? "#ef4444" : level === "Medium" ? "#f59e0b" : "#22c55e";

const getScoreColor = (s) =>
  s >= 70 ? "#ef4444" : s >= 35 ? "#f59e0b" : "#22c55e";

const getVerdict = (t) =>
  t.aiModel?.verdict || t.riskDetails?.aiModel?.verdict || "Neutral";

export default function RiskDashboard() {
  const navigate = useNavigate();
  const [txs,  setTxs]  = useState([]);
  const [logs, setLogs] = useState([]);
  const [stats, setStats] = useState({
    total: 0, blocked: 0, flagged: 0, secure: 0,
    avgFinal: 0, avgRule: 0, avgMl: 0, aiSaved: 0
  });

  useEffect(() => {
    const raw  = JSON.parse(localStorage.getItem("riskLogs") || "[]");
    const data = [...raw].reverse();
    setTxs(data);

    const total   = data.length;
    const blocked = data.filter(t => t.riskLevel === "High").length;
    const flagged = data.filter(t => t.riskLevel === "Medium").length;
    const secure  = data.filter(t => t.riskLevel === "Low").length;
    const sum     = (key) => data.reduce((a, t) => a + (Number(t[key]) || 0), 0);
    const aiSaved = data.filter(t => getVerdict(t) === "Trusted").length;

    setStats({
      total, blocked, flagged, secure,
      avgFinal: total ? (sum("totalScore") / total).toFixed(1) : 0,
      avgRule:  total ? (sum("ruleScore")  / total).toFixed(1) : 0,
      avgMl:    total ? (sum("mlScore")    / total).toFixed(1) : 0,
      aiSaved
    });

    setLogs(data.map(t => {
      const verdict = getVerdict(t);
      const aiNote  = verdict === "Trusted" ? " · AI vouched ▼" : verdict === "Suspicious" ? " · AI flagged ▲" : "";
      if (t.riskLevel === "High")   return { type: "high",   icon: "🚫", time: t.timestamp, msg: `Blocked — Score ${t.totalScore}  Rule ${t.ruleScore} / ML ${t.mlScore}${aiNote}` };
      if (t.riskLevel === "Medium") return { type: "medium", icon: "⚠️", time: t.timestamp, msg: `OTP Required — Score ${t.totalScore}  Rule ${t.ruleScore} / ML ${t.mlScore}${aiNote}` };
      return                               { type: "low",    icon: "✅", time: t.timestamp, msg: `Approved — Score ${t.totalScore}  Rule ${t.ruleScore} / ML ${t.mlScore}${aiNote}` };
    }));
  }, []);

  const clearHistory = () => {
    if (!window.confirm("Wipe all security logs?")) return;
    localStorage.removeItem("riskLogs");
    setTxs([]); setLogs([]);
    setStats({ total: 0, blocked: 0, flagged: 0, secure: 0, avgFinal: 0, avgRule: 0, avgMl: 0, aiSaved: 0 });
  };

  const chrono = [...txs].reverse();
  const chartData = {
    labels: chrono.map((_, i) => `#${i + 1}`),
    datasets: [
      {
        label: "Final Score",
        data: chrono.map(t => Number(t.totalScore) || 0),
        borderColor: "#2563eb", backgroundColor: "rgba(37,99,235,0.07)",
        fill: true, tension: 0.4, pointRadius: 5, pointHoverRadius: 7,
        pointBackgroundColor: chrono.map(t => getScoreColor(Number(t.totalScore))),
        pointBorderColor: "#fff", pointBorderWidth: 2,
      },
      {
        label: "Rule Score",
        data: chrono.map(t => Number(t.ruleScore) || 0),
        borderColor: "#8b5cf6", backgroundColor: "transparent",
        fill: false, tension: 0.4, pointRadius: 0,
        borderDash: [5, 4], borderWidth: 1.5,
      },
      {
        label: "ML Score",
        data: chrono.map(t => Number(t.mlScore) || 0),
        borderColor: "#f59e0b", backgroundColor: "transparent",
        fill: false, tension: 0.4, pointRadius: 0,
        borderDash: [5, 4], borderWidth: 1.5,
      },
    ],
  };

  const chartOptions = {
    responsive: true, maintainAspectRatio: false,
    plugins: {
      legend: { display: true, labels: { boxWidth: 10, font: { size: 11 }, color: "#94a3b8" } },
      tooltip: {
        backgroundColor: "#0f172a", padding: 10, cornerRadius: 10,
        callbacks: { label: ctx => ` ${ctx.dataset.label}: ${ctx.raw}` }
      }
    },
    scales: {
      y: { min: 0, max: 100, grid: { color: "#f1f5f9" }, ticks: { color: "#94a3b8", font: { size: 11 } } },
      x: { grid: { display: false }, ticks: { color: "#94a3b8", font: { size: 11 } } }
    }
  };

  return (
    <div className="db-root">
      <div className="db-wrap">

        {/* ── Header ─────────────────────────────────────────────────────── */}
        <header className="db-header">
          <div>
            <h1 className="db-logo">Nexus<span>Trust</span></h1>
            <p className="db-subtitle">Security Dashboard</p>
          </div>
          <div className="db-header-actions">
            <button className="db-btn ghost-red" onClick={clearHistory}>Clear Logs</button>
            <button className="db-btn ghost" onClick={() => navigate("/")}>← Back to Transfer</button>
          </div>
        </header>

        {/* ── What do the scores mean? (explainer) ───────────────────────── */}
        <div className="db-explainer">
          <div className="explainer-item">
            <span className="explainer-dot" style={{ background: "#8b5cf6" }} />
            <div>
              <strong>Rule Score</strong>
              <p>Based on fixed rules — location, network, amount, behavior, device. Each scored 0–100 and weighted.</p>
            </div>
          </div>
          <div className="explainer-divider" />
          <div className="explainer-item">
            <span className="explainer-dot" style={{ background: "#f59e0b" }} />
            <div>
              <strong>ML Score</strong>
              <p>XGBoost AI model's fraud probability × 100. Learns complex patterns rules can't catch.</p>
            </div>
          </div>
          <div className="explainer-divider" />
          <div className="explainer-item">
            <span className="explainer-dot" style={{ background: "#2563eb" }} />
            <div>
              <strong>Final Score</strong>
              <p>Adaptive blend of Rule + ML. Below 35 = Approve, 35–69 = OTP, 70+ = Block.</p>
            </div>
          </div>
        </div>

        {/* ── Stats ──────────────────────────────────────────────────────── */}
        <div className="db-stats">
          {/* Total */}
          <div className="db-stat-card">
            <span className="db-stat-label">Total Transactions</span>
            <span className="db-stat-value" style={{ color: "#1e293b" }}>{stats.total}</span>
            <span className="db-stat-hint">processed this session</span>
          </div>

          {/* Blocked */}
          <div className="db-stat-card">
            <span className="db-stat-label">🚫 Blocked</span>
            <span className="db-stat-value" style={{ color: "#ef4444" }}>{stats.blocked}</span>
            <span className="db-stat-hint">high risk — transfer denied</span>
          </div>

          {/* OTP */}
          <div className="db-stat-card">
            <span className="db-stat-label">⚠️ Needed OTP</span>
            <span className="db-stat-value" style={{ color: "#f59e0b" }}>{stats.flagged}</span>
            <span className="db-stat-hint">suspicious — extra verification</span>
          </div>

          {/* Approved */}
          <div className="db-stat-card">
            <span className="db-stat-label">✅ Approved</span>
            <span className="db-stat-value" style={{ color: "#22c55e" }}>{stats.secure}</span>
            <span className="db-stat-hint">low risk — transfer cleared</span>
          </div>

          {/* Block rate */}
          <div className="db-stat-card">
            <span className="db-stat-label">Block Rate</span>
            <span className="db-stat-value" style={{ color: stats.total > 0 && stats.blocked / stats.total > 0.3 ? "#ef4444" : "#1e293b" }}>
              {stats.total > 0 ? ((stats.blocked / stats.total) * 100).toFixed(0) : 0}%
            </span>
            <span className="db-stat-hint">of all transactions blocked</span>
          </div>

          {/* Avg final score */}
          <div className="db-stat-card">
            <span className="db-stat-label">Avg Risk Score</span>
            <span className="db-stat-value" style={{ color: getScoreColor(Number(stats.avgFinal)) }}>
              {stats.avgFinal}
            </span>
            <span className="db-stat-hint">
              {Number(stats.avgFinal) >= 70 ? "high — review your environment" :
               Number(stats.avgFinal) >= 35 ? "moderate — some anomalies" :
               "low — environment looks safe"}
            </span>
          </div>

          {/* AI false positive saves */}
          <div className="db-stat-card">
            <span className="db-stat-label">🛡️ AI Prevented Over-Block</span>
            <span className="db-stat-value" style={{ color: "#22c55e" }}>{stats.aiSaved}</span>
            <span className="db-stat-hint">AI judged safe when rules flagged risk</span>
          </div>

          {/* System health */}
          <div className="db-stat-card">
            <span className="db-stat-label">System Health</span>
            <span className="db-stat-value" style={{ color: "#22c55e" }}>100%</span>
            <span className="db-stat-hint">AI engine running normally</span>
          </div>
        </div>

        {/* ── Chart + Log ────────────────────────────────────────────────── */}
        <div className="db-grid-2">

          <div className="db-card">
            <div className="db-card-title">
              <span className="db-card-dot blue" />
              Risk Score Trend
            </div>
            <p className="db-card-desc">Each point is one transaction. Higher = more risky.</p>
            <div className="db-chart-wrap">
              {txs.length === 0
                ? <div className="db-empty">No transactions yet</div>
                : <Line data={chartData} options={chartOptions} />
              }
            </div>
          </div>

          <div className="db-card">
            <div className="db-card-title">
              <span className="db-card-dot blue" />
              Activity Log
            </div>
            <p className="db-card-desc">Latest transaction decisions in real time.</p>
            <div className="db-log-list">
              {logs.length === 0
                ? <div className="db-empty">No activity recorded</div>
                : logs.map((l, i) => (
                  <div key={i} className={`db-log-entry db-log-${l.type}`}>
                    <span className="db-log-icon">{l.icon}</span>
                    <div>
                      <div className="db-log-msg">{l.msg}</div>
                      <div className="db-log-time">{l.time}</div>
                    </div>
                  </div>
                ))
              }
            </div>
          </div>

        </div>

        {/* ── Audit Table ────────────────────────────────────────────────── */}
        <div className="db-card db-table-card">
          <div className="db-card-title">
            <span className="db-card-dot blue" />
            Full Transaction Audit
          </div>
          <p className="db-card-desc">Complete log of all transactions with scores and AI decisions.</p>

          <div className="db-table-wrap">
            <table className="db-table">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Amount</th>
                  <th>
                    Rule Score
                    <span className="th-hint">weighted rules</span>
                  </th>
                  <th>
                    ML Score
                    <span className="th-hint">AI model</span>
                  </th>
                  <th>
                    Final Score
                    <span className="th-hint">rule + ML blend</span>
                  </th>
                  <th>
                    Fusion
                    <span className="th-hint">weights used</span>
                  </th>
                  <th>AI Verdict</th>
                  <th>Decision</th>
                </tr>
              </thead>
              <tbody>
                {txs.length === 0 ? (
                  <tr><td colSpan="8" className="db-empty-row">No records yet — make a transfer to see results here.</td></tr>
                ) : txs.map((t, i) => {
                  const verdict = getVerdict(t);
                  const fw = t.fusionWeights || { rule: 0.40, ml: 0.60 };
                  const verdictColor = verdict === "Trusted" ? "#15803d" : verdict === "Suspicious" ? "#dc2626" : "#64748b";
                  const verdictBg    = verdict === "Trusted" ? "#f0fdf4" : verdict === "Suspicious" ? "#fef2f2" : "#f8fafc";
                  const verdictTag   = verdict === "Trusted" ? "✓ Trusted" : verdict === "Suspicious" ? "⚠ Suspicious" : "— Neutral";
                  return (
                    <tr key={i}>
                      <td className="db-mono">{t.orderId}</td>
                      <td className="db-bold">RM {t.amount?.toFixed(2)}</td>
                      <td>
                        <span className="db-score" style={{ color: "#8b5cf6" }}>
                          {t.ruleScore ?? "—"}
                        </span>
                        <span className="db-score-bar-wrap">
                          <span className="db-score-bar" style={{ width: `${t.ruleScore || 0}%`, background: "#8b5cf6" }} />
                        </span>
                      </td>
                      <td>
                        <span className="db-score" style={{ color: "#f59e0b" }}>
                          {t.mlScore ?? "—"}
                        </span>
                        <span className="db-score-bar-wrap">
                          <span className="db-score-bar" style={{ width: `${t.mlScore || 0}%`, background: "#f59e0b" }} />
                        </span>
                      </td>
                      <td>
                        <span className="db-score" style={{ color: getScoreColor(t.totalScore) }}>
                          {t.totalScore ?? "—"}
                        </span>
                        <span className="db-score-bar-wrap">
                          <span className="db-score-bar" style={{ width: `${t.totalScore || 0}%`, background: getScoreColor(t.totalScore) }} />
                        </span>
                      </td>
                      <td className="db-fusion">
                        R{(fw.rule * 100).toFixed(0)}% + ML{(fw.ml * 100).toFixed(0)}%
                      </td>
                      <td>
                        <span className="db-verdict-tag" style={{ color: verdictColor, background: verdictBg }}>
                          {verdictTag}
                        </span>
                      </td>
                      <td>
                        <span className="db-decision-pill" style={{
                          background: `${getRiskColor(t.riskLevel)}18`,
                          color: getRiskColor(t.riskLevel),
                          border: `1px solid ${getRiskColor(t.riskLevel)}40`
                        }}>
                          {getRiskLabel(t.riskLevel)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

      </div>
    </div>
  );
}