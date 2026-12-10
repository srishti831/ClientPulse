import { useState } from "react";
import WorkspaceSidebar from "./WorkspaceSidebar.jsx";
import NotificationCenter from "./NotificationCenter.jsx";

export default function WorkspaceLayout({ user, pathname, title, onLogout, children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const today = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date());

  return (
    <div className={`workspace-shell${sidebarOpen ? " workspace-menu-open" : ""}`}>
      <WorkspaceSidebar
        user={user}
        pathname={pathname}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onLogout={onLogout}
      />
      <div className="workspace-main">
        <header className="workspace-topbar">
          <button
            type="button"
            className="mobile-menu-button"
            aria-label="Open navigation"
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen(true)}
          >
            <span /><span /><span />
          </button>
          <div className="topbar-page-name"><span className="topbar-breadcrumb">WORKSPACE</span><strong>{title}</strong></div>
          <div className="topbar-actions"><NotificationCenter /><div className="topbar-date"><span className="topbar-date-dot" />{today}</div></div>
        </header>
        <main className="workspace-content">
          {children}
          <footer className="workspace-footer">ClientPulse <span>·</span> A clear view of every client relationship</footer>
        </main>
      </div>
    </div>
  );
}
