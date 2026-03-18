import React from "react";
import "./Header.css";

export default function Header() {
  return (
    <header className="brand-header">
      <div className="header-inner">
        <div className="brand-group">
          <h1 className="nexus-text-logo">Nexus<span>AI</span></h1>
        </div>
      
        <div className="header-right">
          <span className="header-username">Micaela Patel</span>
          <div className="user-avatar">MP</div>
        </div>
      </div>
    </header>
  );
}