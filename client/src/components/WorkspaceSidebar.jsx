import AppLink from "./AppLink.jsx";
import Brand from "./Brand.jsx";

export const WORKSPACE_LINKS = [
  { label: "Dashboard", path: "/dashboard", code: "DB" },
  { label: "Clients", path: "/clients", code: "CL" },
  { label: "Deals", path: "/deals", code: "DL" },
  { label: "Follow-ups", path: "/follow-ups", code: "FU" },
  { label: "Contracts", path: "/contracts", code: "CT" },
  { label: "Activities", path: "/activities", code: "AC" },
  { label: "Team", path: "/team", code: "TM", adminOnly: true },
  { label: "Settings", path: "/settings", code: "ST" },
];

export default function WorkspaceSidebar({ user, pathname, isOpen, onClose, onLogout }) {
  const visibleLinks = WORKSPACE_LINKS.filter((link) => !link.adminOnly || user?.role === "admin");
  const initial = user?.name?.trim()?.charAt(0)?.toUpperCase() || "U";

  return (
    <>
      {isOpen && (
        <button className="sidebar-backdrop" type="button" aria-label="Close navigation" onClick={onClose} />
      )}
      <aside className={`workspace-sidebar${isOpen ? " sidebar-open" : ""}`} aria-label="Workspace navigation">
        <div className="sidebar-brand-row">
          <Brand href="/dashboard" />
          <button className="sidebar-close" type="button" onClick={onClose} aria-label="Close navigation">×</button>
        </div>
        <div className="sidebar-workspace">
          <span className="workspace-avatar" aria-hidden="true">CP</span>
          <span><strong>ClientPulse</strong><small>Workspace</small></span>
          <span className="workspace-chevron" aria-hidden="true">⌄</span>
        </div>
        <p className="sidebar-section-label">WORKSPACE</p>
        <nav className="sidebar-nav">
          {visibleLinks.map((link) => {
            const active = pathname === link.path || (link.path === "/clients" && pathname.startsWith("/clients/")) || (link.path === "/settings" && pathname.startsWith("/settings/"));
            return (
              <AppLink
                key={link.path}
                href={link.path}
                className={`sidebar-link${active ? " sidebar-link-active" : ""}`}
                aria-current={active ? "page" : undefined}
                onClick={onClose}
              >
                <span className="nav-code" aria-hidden="true">{link.code}</span>
                <span>{link.label}</span>
                {active && <span className="nav-active-dot" aria-hidden="true" />}
              </AppLink>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-user">
            <span className="sidebar-user-avatar" aria-hidden="true">{initial}</span>
            <span className="sidebar-user-details">
              <strong>{user?.name || "Workspace member"}</strong>
              <small>{user?.role || "member"}</small>
            </span>
          </div>
          <button className="sidebar-logout-label" type="button" onClick={onLogout}>Log out</button>
        </div>
      </aside>
    </>
  );
}
