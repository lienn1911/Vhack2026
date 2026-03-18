import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import "./AdminDashboard.css";

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [toast, setToast] = useState({ show: false, message: "" });

  const [config, setConfig] = useState(() => {
    const saved = localStorage.getItem("simulator_config");
    return saved ? JSON.parse(saved) : {
      current_lat: 3.1390,
      current_lon: 101.6869,
      device_risk: 0.1,
      ip_risk: 0.1,
      location_risk: 0.0,
      location_name: "Kuala Lumpur (Home)"
    };
  });

  const scenarios = [
    { id: "safe",   name: "Home (KL)",  icon: "🏠", lat: 3.1390,  lon: 101.6869, d: 0.1, i: 0.1, l: 0.0, desc: "Standard local access" },
    { id: "london", name: "London",     icon: "🇬🇧", lat: 51.5074, lon: -0.1278,  d: 0.3, i: 0.2, l: 0.8, desc: "Remote distance trigger" },
    { id: "proxy",  name: "Proxy/VPN",  icon: "🌐", lat: 3.1390,  lon: 101.6869, d: 0.2, i: 0.9, l: 0.4, desc: "Network masking detected" },
    { id: "hacker", name: "Attacker",   icon: "💀", lat: 40.7128, lon: -74.0060, d: 0.9, i: 0.8, l: 0.9, desc: "Critical environment risk" }
  ];

  const showToast = (msg) => {
    setToast({ show: true, message: msg });
    setTimeout(() => setToast({ show: false, message: "" }), 2500);
  };

  // Persist config to localStorage and show injection toast
  const updateConfig = (newConfig, scenarioName) => {
    setConfig(newConfig);
    localStorage.setItem("simulator_config", JSON.stringify(newConfig));
    if (scenarioName) {
      showToast(`System Overridden: ${scenarioName} parameters injected.`);
    }
  };

  const handleManualUpdate = (e) => {
    const { name, value } = e.target;
    const val = name.includes("risk") || name.includes("lat") || name.includes("lon")
      ? parseFloat(value)
      : value;
    updateConfig({ ...config, [name]: val });
  };

  const getRiskColor = (val) => {
    if (val < 0.3) return "#4ade80";
    if (val < 0.7) return "#fbbf24";
    return "#f87171";
  };

  return (
    <div className="admin-page-wrapper">
      {toast.show && (
        <div className="admin-toast">
          <span className="toast-pulse"></span>
          {toast.message}
        </div>
      )}

      <header className="admin-nav">
        <div className="admin-brand-group">
          <div className="admin-logo-dot"></div>
          <h1>Nexus<span>Lab</span> <small>RISK CONTROL CENTER</small></h1>
        </div>
        <button className="exit-btn" onClick={() => navigate("/")}>
          EXIT TO TRANSFER →
        </button>
      </header>

      <main className="admin-main-panel">
        <div className="admin-col left-col">
          <h3 className="col-title">SCENARIO PRESETS</h3>
          <div className="scenario-vertical-list">
            {scenarios.map((s) => (
              <div
                key={s.id}
                className={`scenario-item-dark ${config.location_name === s.name ? "active" : ""}`}
                onClick={() => updateConfig({
                  current_lat: s.lat,
                  current_lon: s.lon,
                  device_risk: s.d,
                  ip_risk: s.i,
                  location_risk: s.l,
                  location_name: s.name
                }, s.name)}
              >
                <div className="s-icon-circle">{s.icon}</div>
                <div className="s-info">
                  <p className="s-name">{s.name}</p>
                  <p className="s-desc">{s.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="admin-col right-col">
          <h3 className="col-title">PARAMETER INJECTION</h3>
          <div className="param-group-box">
            <label className="group-label">📍 GEOGRAPHIC COORDINATES</label>
            <div className="admin-input-grid">
              <div className="input-item">
                <span className="input-tag">LAT</span>
                <input name="current_lat" type="number" value={config.current_lat} onChange={handleManualUpdate} />
              </div>
              <div className="input-item">
                <span className="input-tag">LON</span>
                <input name="current_lon" type="number" value={config.current_lon} onChange={handleManualUpdate} />
              </div>
            </div>
          </div>

          <div className="param-group-box">
            <label className="group-label">🛡️ SECURITY RISK PILLARS</label>
            {[
              { id: "device_risk",   label: "Device Integrity",      icon: "📱" },
              { id: "ip_risk",       label: "Network/IP Reputation", icon: "🌐" },
              { id: "location_risk", label: "Behavioral Anomaly",    icon: "🧠" }
            ].map((item) => (
              <div key={item.id} className="risk-slider-row">
                <div className="slider-header">
                  <span>{item.icon} {item.label}</span>
                  <strong style={{ color: getRiskColor(config[item.id]) }}>
                    {(config[item.id] * 100).toFixed(0)}%
                  </strong>
                </div>
                <input
                  name={item.id}
                  type="range" min="0" max="1" step="0.05"
                  value={config[item.id]}
                  onChange={handleManualUpdate}
                  style={{ "--accent": getRiskColor(config[item.id]) }}
                />
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}