import React, { useEffect, useState } from "react";
import { Line } from "react-chartjs-2";
import {
  Chart as ChartJS,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Tooltip,
  Legend,
  Filler
} from "chart.js";
import { useNavigate } from "react-router-dom";
import "./RiskDashboard.css";

ChartJS.register(LineElement, PointElement, LinearScale, CategoryScale, Tooltip, Legend, Filler);

export default function RiskDashboard() {
  const navigate = useNavigate();

  const [transactions, setTransactions] = useState([]);
  const [riskLogs, setRiskLogs] = useState([]);
  const [stats, setStats] = useState({ blocked: 0, total: 0, uptime: "100%", avgScore: 0 });

  useEffect(() => {
    const loadData = () => {
      // Load and reverse logs so newest appears first
      const rawData = JSON.parse(localStorage.getItem("riskLogs") || "[]");
      const savedData = [...rawData].reverse();

      setTransactions(savedData);

      const blockedCount  = savedData.filter(t => t.riskLevel === "High").length;
      const totalCount    = savedData.length;
      const totalScoreSum = savedData.reduce((acc, t) => acc + (Number(t.totalScore) || 0), 0);
      const avg = totalCount > 0 ? (totalScoreSum / totalCount).toFixed(1) : 0;

      setStats({ blocked: blockedCount, total: totalCount, uptime: "100%", avgScore: avg });

      // Map each transaction into a terminal log entry
      const logs = savedData.map(t => {
        let type = "low";
        let icon = "✅";
        let displayMsg = "";

        if (t.riskLevel === "High") {
          type       = "high";
          icon       = "🚫";
          displayMsg = `[CRITICAL] Fraud Attempt Blocked: Score ${t.totalScore || 0} - High Risk Behavior`;
        } else if (t.riskLevel === "Medium") {
          type       = "medium";
          icon       = "⚠️";
          displayMsg = `[WARNING] Anomaly Detected: Score ${t.totalScore || 0} - OTP Verification Required`;
        } else {
          type       = "low";
          icon       = "🛡️";
          displayMsg = `[SECURE] Trust Verified: Score ${t.totalScore || 0} - Identity Confirmed`;
        }

        return { time: t.timestamp, type, msg: `${icon} ${displayMsg}` };
      });

      setRiskLogs(logs);
    };

    loadData();
  }, []);

  const clearHistory = () => {
    if (window.confirm("Are you sure you want to wipe all security logs?")) {
      localStorage.removeItem("riskLogs");
      setTransactions([]);
      setRiskLogs([]);
      setStats({ blocked: 0, total: 0, uptime: "100%", avgScore: 0 });
    }
  };

  const chartData = {
    labels: transactions.length > 0
      ? transactions.slice().reverse().map(t => t.timestamp?.split(',')[1] || "")
      : ["No Data"],
    datasets: [
      {
        label: "Risk Score",
        data: transactions.length > 0
          ? transactions.slice().reverse().map(t => Number(t.totalScore) || 0)
          : [0],
        borderColor: "#2563eb",
        backgroundColor: "rgba(37, 99, 235, 0.1)",
        fill: true,
        tension: 0.4,
        pointRadius: 6,
        pointHoverRadius: 8,
        // Color each point by risk level
        pointBackgroundColor: (context) => {
          const score = context.raw;
          if (score >= 60) return "#ef4444";
          if (score >= 25) return "#f59e0b";
          return "#22c55e";
        },
        pointBorderColor: "#fff",
        pointBorderWidth: 2,
      },
    ],
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: { backgroundColor: '#0f172a', padding: 12, cornerRadius: 12 }
    },
    scales: {
      y: { min: 0, max: 100, grid: { color: "#f1f5f9" }, ticks: { color: "#94a3b8" } },
      x: { grid: { display: false }, ticks: { display: false } }
    },
  };

  return (
    <div className="dashboard-root">
      <div className="dashboard-wrapper">
        <header className="dashboard-header-row">
          <div className="header-info">
            <h1 className="main-logo">Nexus<span>Trust</span></h1>
            <p className="nexus-tag">REAL-TIME RISK SURVEILLANCE</p>
          </div>
          <div className="header-actions">
            <button className="btn-outline-red" onClick={clearHistory}>WIPE LOGS</button>
            <button className="btn-outline" onClick={() => navigate("/")}>BACK TO TRANSFER</button>
          </div>
        </header>

        <div className="stats-grid">
          <div className="stat-card">
            <span className="stat-label">Total Validated</span>
            <span className="stat-value">{stats.total}</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Threats Blocked</span>
            <span className="stat-value text-red">{stats.blocked}</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">AI System Health</span>
            <span className="stat-value text-green">{stats.uptime}</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Avg Trust Score</span>
            <span className="stat-value">{stats.avgScore}</span>
          </div>
        </div>

        <div className="main-content-grid">
          <div className="card chart-card">
            <h3>Identity Trust Trend</h3>
            <div className="chart-wrapper">
              <Line data={chartData} options={chartOptions} />
            </div>
          </div>

          <div className="card log-card">
            <h3>AI Risk-Control Terminal</h3>
            <div className="log-list">
              {riskLogs.length === 0 ? (
                <div className="log-placeholder">Scanning for network anomalies...</div>
              ) : (
                riskLogs.map((log, i) => (
                  <div key={i} className={`log-entry ${log.type}`}>
                    <span className="log-time">{log.time}</span>
                    <span className="log-msg">{log.msg}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="card table-card">
          <h3>Full Audit Trail - Security Logs</h3>
          <table className="audit-table">
            <thead>
              <tr>
                <th>Reference ID</th>
                <th>Recipient</th>
                <th>Funding Source</th>
                <th>Amount</th>
                <th>Risk Status</th>
              </tr>
            </thead>
            <tbody>
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan="5" className="empty-row">No security logs recorded.</td>
                </tr>
              ) : (
                transactions.map((t, idx) => (
                  <tr key={idx}>
                    <td className="font-mono">{t.orderId}</td>
                    <td>{t.merchant || "Unknown"}</td>
                    <td>
                      <span className="channel-badge">{t.walletUsed || "Digital Wallet"}</span>
                    </td>
                    <td className="font-bold">RM {t.amount?.toFixed(2)}</td>
                    <td>
                      <span className={`status-pill ${t.riskLevel?.toLowerCase()}`}>
                        {t.riskLevel === "High" ? "BLOCKED" : (t.riskLevel === "Medium" ? "VERIFIED (OTP)" : "SECURE")}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}