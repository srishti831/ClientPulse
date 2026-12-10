import { useEffect, useState } from "react";
import { apiRequest, getFriendlyError } from "../lib/api.js";
import { navigate, usePathname } from "../lib/navigation.js";
import { useAuth } from "../context/AuthContext.jsx";
import WorkspaceLayout from "../components/WorkspaceLayout.jsx";
import { WORKSPACE_LINKS } from "../components/WorkspaceSidebar.jsx";
import {
  DealPipeline,
  RecentActivity,
  RenewalsPanel,
  SummaryCards,
} from "../components/DashboardWidgets.jsx";

function LoadingScreen() {
  return (
    <div className="dashboard-skeleton" role="status" aria-live="polite" aria-label="Loading dashboard data">
      <div className="skeleton-card-grid">{[1, 2, 3, 4, 5, 6, 7, 8].map((item) => <span key={item} className="skeleton-card" />)}</div>
      <div className="skeleton-panel-grid"><span className="skeleton-panel" /><span className="skeleton-panel" /></div>
      <span className="skeleton-panel skeleton-activity-panel" />
    </div>
  );
}

function ErrorState({ message, onRetry }) {
  return (
    <div className="dashboard-error" role="alert">
      <span className="error-symbol" aria-hidden="true">!</span>
      <div><strong>We couldn’t load your workspace overview.</strong><p>{message}</p></div>
      <button type="button" onClick={onRetry}>Try again</button>
    </div>
  );
}

function WorkspacePlaceholder({ pathname, user }) {
  const page = WORKSPACE_LINKS.find((link) => link.path === pathname);
  if (!page) return null;
  if (page.adminOnly && user?.role !== "admin") {
    return (
      <section className="module-placeholder">
        <span className="placeholder-label">TEAM ACCESS</span>
        <h1>Team management is for workspace admins.</h1>
        <p>Your current role does not include team management access.</p>
        <button className="text-button" type="button" onClick={() => navigate("/dashboard")}>Back to dashboard <span aria-hidden="true">→</span></button>
      </section>
    );
  }
  return (
    <section className="module-placeholder">
      <span className="placeholder-label">CLIENTPULSE WORKSPACE</span>
      <h1>{page.label}</h1>
      <p>This workspace view is queued for its next implementation step. Your dashboard is already connected to live workspace data.</p>
      <button className="text-button" type="button" onClick={() => navigate("/dashboard")}>Back to dashboard <span aria-hidden="true">→</span></button>
    </section>
  );
}

function pageTitle(pathname) {
  return WORKSPACE_LINKS.find((link) => link.path === pathname)?.label || "Dashboard";
}

export default function DashboardPage() {
  const { token, user, signOut } = useAuth();
  const pathname = usePathname();
  const [dashboard, setDashboard] = useState(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState("");
  const [dashboardRetry, setDashboardRetry] = useState(0);
  const [activities, setActivities] = useState([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState("");
  const [activityRetry, setActivityRetry] = useState(0);

  useEffect(() => {
    if (!token || pathname !== "/dashboard") return undefined;
    let current = true;
    const controller = new AbortController();
    setDashboardLoading(true);
    setDashboardError("");

    apiRequest("/api/dashboard", { token, signal: controller.signal })
      .then((result) => {
        if (!result?.dashboard) throw new Error("The dashboard response was incomplete.");
        if (current) setDashboard(result.dashboard);
      })
      .catch((error) => {
        if (current) setDashboardError(getFriendlyError(error));
      })
      .finally(() => {
        if (current) setDashboardLoading(false);
      });

    return () => {
      current = false;
      controller.abort();
    };
  }, [token, pathname, dashboardRetry]);

  useEffect(() => {
    if (!token || pathname !== "/dashboard") return undefined;
    let current = true;
    const controller = new AbortController();
    setActivityLoading(true);
    setActivityError("");

    apiRequest("/api/activities?page=1&limit=6", { token, signal: controller.signal })
      .then((result) => {
        if (current) setActivities(Array.isArray(result?.activities) ? result.activities : []);
      })
      .catch((error) => {
        if (current) setActivityError(getFriendlyError(error));
      })
      .finally(() => {
        if (current) setActivityLoading(false);
      });

    return () => {
      current = false;
      controller.abort();
    };
  }, [token, pathname, activityRetry]);

  function logout() {
    signOut();
    navigate("/login", { replace: true });
  }

  const isDashboard = pathname === "/dashboard";
  const firstName = user?.name?.trim()?.split(/\s+/)[0] || "there";
  return (
    <WorkspaceLayout user={user} pathname={pathname} title={pageTitle(pathname)} onLogout={logout}>
          {isDashboard ? (
            <>
              <div className="dashboard-intro">
                <div>
                  <span className="page-overline">YOUR CLIENTPULSE OVERVIEW</span>
                  <h1>Welcome back, {firstName}.</h1>
                  <p>Here’s what’s happening across your client relationships.</p>
                </div>
                {user?.role && <span className={`role-badge role-${user.role}`}>{user.role}</span>}
              </div>

              {dashboardError && !dashboard && (
                <ErrorState message={dashboardError} onRetry={() => setDashboardRetry((value) => value + 1)} />
              )}
              {dashboardLoading && !dashboard ? (
                <LoadingScreen />
              ) : dashboard ? (
                <>
                  {dashboardError && <div className="stale-data-note" role="status">Couldn’t refresh the latest totals. Showing the last loaded data. <button type="button" onClick={() => setDashboardRetry((value) => value + 1)}>Retry</button></div>}
                  <SummaryCards summary={dashboard.summary || {}} />
                  <div className="dashboard-widget-grid">
                    <DealPipeline stages={dashboard.dealPipeline || []} summary={dashboard.summary || {}} />
                    <RenewalsPanel renewals={dashboard.upcomingRenewals || []} windowDays={dashboard.renewalWindowDays || 30} />
                  </div>
                </>
              ) : null}

              <RecentActivity
                activities={activities}
                isLoading={activityLoading}
                error={activityError}
                onRetry={() => setActivityRetry((value) => value + 1)}
              />
            </>
          ) : (
            <WorkspacePlaceholder pathname={pathname} user={user} />
          )}
    </WorkspaceLayout>
  );
}
