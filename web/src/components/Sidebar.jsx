import { BookOpen, History, LayoutDashboard, ShieldCheck } from "lucide-react";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "history", label: "History", icon: History },
  { id: "docs", label: "Docs", icon: BookOpen },
];

export default function Sidebar({ view, onNavigate, serverOnline }) {
  const activeView = view === "saved" ? "history" : view;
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
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          <ShieldCheck size={20} />
        </div>
        <div>
          <div className="brand-name">FixLoop</div>
          <div className="brand-sub">Contract hardening</div>
        </div>
      </div>

      <nav className="nav" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${activeView === item.id ? "is-active" : ""}`}
              onClick={() => onNavigate(item.id)}
              aria-current={activeView === item.id ? "page" : undefined}
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </button>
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
