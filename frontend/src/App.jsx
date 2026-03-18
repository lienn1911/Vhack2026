import React from "react";
import { BrowserRouter as Router, Routes, Route, useLocation } from "react-router-dom";
import TransactionPage from "./TransactionPage";
import RiskAlertPage from "./RiskAlertPage";
import RiskDashboard from "./RiskDashboard";
import ReceiptPage from "./ReceiptPage";
import TrustSummaryPage from "./TrustSummaryPage";
import AdminDashboard from "./AdminDashboard"; 
import Header from "./Header"; 

function AppContent() {
  const location = useLocation();
  const hideHeaderOn = ["/", "/risk", "/receipt", "/summary", "/admin", "/dashboard"];
  const shouldShowHeader = !hideHeaderOn.includes(location.pathname);

  return (
    <>
      {shouldShowHeader && <Header />}
      
      <Routes>
        <Route path="/" element={<TransactionPage />} />
        <Route path="/risk" element={<RiskAlertPage />} />
        <Route path="/summary" element={<TrustSummaryPage />} />
        <Route path="/receipt" element={<ReceiptPage />} /> 
        <Route path="/dashboard" element={<RiskDashboard />} />
        <Route path="/admin" element={<AdminDashboard />} />
      </Routes>
    </>
  );
}

function App() {
  return (
    <Router>
      <AppContent />
    </Router>
  );
}

export default App;