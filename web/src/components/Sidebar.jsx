import { Link, useLocation } from "react-router-dom";
import {
  BookOpen,
  History,
  Home,
  LayoutDashboard,
  Search,
  ShieldCheck,
} from "lucide-react";

const NAV_ITEMS = [
  { id: "home", label: "Home", to: "/", icon: Home },
  { id: "dashboard", label: "Dashboard", to: "/app", icon: LayoutDashboard },
  { id: "history", label: "History", to: "/app/history", icon: History },
  { id: "verify", label: "Verify", to: "/app/verify", icon: Search },
  { id: "docs", label: "Docs", to: "/docs", icon: BookOpen },
];

function isItemActive(id, pathname) {
  if (id === "home") return pathname === "/";
  if (id === "dashboard") return pathname === "/app" || pathname === "/app/";
  if (id === "history") {
    return pathname.startsWith("/app/history") || pathname.startsWith("/app/runs");
  }
  if (id === "verify") return pathname === "/app/verify" || pathname === "/app/verify/";
  if (id === "docs") return pathname === "/docs" || pathname.startsWith("/docs/");
  return false;
}

export default function Sidebar({ serverOnline }) {
  const { pathname } = useLocation();
  const statusClass =
    serverOnline === true ? "is-online" : serverOnline === false ? "is-offline" : "";
  const statusLabel =
    serverOnline === true
      ? "Server online"
      : serverOnline === false
        ? "Server offline"
        : "Checking server";

  return (
    <aside className="sidebar">
      <Link to="/" className="brand" aria-label="FixLoop home">
        <div className="brand-mark" aria-hidden="true">
          <ShieldCheck size={20} />
        </div>
        <div>
          <div className="brand-name">FixLoop</div>
          <div className="brand-sub">Contract hardening</div>
        </div>
      </Link>

      <nav className="nav" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = isItemActive(item.id, pathname);
          return (
            <Link
              key={item.id}
              to={item.to}
              className={`nav-item ${active ? "is-active" : ""}`}
              aria-current={active ? "page" : undefined}
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="sidebar-spacer" />

      <div className={`status-chip ${statusClass}`} title={statusLabel} aria-label={statusLabel}>
        <span className="status-dot" />
        <span>{statusLabel}</span>
      </div>
    </aside>
  );
}
