import { useEffect } from "react";
import { WORKSPACE_LINKS } from "./components/WorkspaceSidebar.jsx";
import { useAuth } from "./context/AuthContext.jsx";
import { navigate, usePathname } from "./lib/navigation.js";
import DashboardPage from "./pages/DashboardPage.jsx";
import ClientsPage from "./pages/ClientsPage.jsx";
import DealsPage from "./pages/DealsPage.jsx";
import FollowUpsPage from "./pages/FollowUpsPage.jsx";
import ContractsPage from "./pages/ContractsPage.jsx";
import ActivitiesPage from "./pages/ActivitiesPage.jsx";
import TeamPage from "./pages/TeamPage.jsx";
import AcceptInvitationPage from "./pages/AcceptInvitationPage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import SignupPage from "./pages/SignupPage.jsx";
import SettingsPage from "./pages/SettingsPage.jsx";

const WORKSPACE_PATHS = WORKSPACE_LINKS.map((link) => link.path);

function LoadingScreen() {
  return (
    <main className="loading-page" aria-live="polite" aria-label="Loading your workspace">
      <span className="loading-brand-mark"><span /><span /><span /></span>
      <span className="spinner spinner-dark" />
    </main>
  );
}

function AppRoutes() {
  const pathname = usePathname();
  const { isAuthenticated, isChecking } = useAuth();
  const isClientRoute = pathname === "/clients" || /^\/clients\/[^/]+$/.test(pathname);
  const isSettingsRoute = pathname === "/settings" || pathname === "/settings/workspace";

  useEffect(() => {
    if (isChecking) return;
    if (pathname === "/" || pathname === "") {
      navigate(isAuthenticated ? "/dashboard" : "/login", { replace: true });
      return;
    }
    if (isAuthenticated && (pathname === "/login" || pathname === "/signup")) {
      navigate("/dashboard", { replace: true });
      return;
    }
    if ((WORKSPACE_PATHS.includes(pathname) || isClientRoute || isSettingsRoute) && !isAuthenticated) {
      navigate("/login", { replace: true });
      return;
    }
    if (!["/login", "/signup", "/accept-invitation", ...WORKSPACE_PATHS].includes(pathname) && !isClientRoute && !isSettingsRoute) {
      navigate(isAuthenticated ? "/dashboard" : "/login", { replace: true });
    }
  }, [pathname, isAuthenticated, isChecking, isClientRoute]);

  if (isChecking) return <LoadingScreen />;
  if (isClientRoute) {
    return isAuthenticated ? <ClientsPage /> : <LoadingScreen />;
  }
  if (pathname === "/deals") {
    return isAuthenticated ? <DealsPage /> : <LoadingScreen />;
  }
  if (pathname === "/follow-ups") {
    return isAuthenticated ? <FollowUpsPage /> : <LoadingScreen />;
  }
  if (pathname === "/contracts") {
    return isAuthenticated ? <ContractsPage /> : <LoadingScreen />;
  }
  if (pathname === "/activities") {
    return isAuthenticated ? <ActivitiesPage /> : <LoadingScreen />;
  }
  if (pathname === "/team") {
    return isAuthenticated ? <TeamPage /> : <LoadingScreen />;
  }
  if (isSettingsRoute) {
    return isAuthenticated ? <SettingsPage /> : <LoadingScreen />;
  }
  if (pathname === "/accept-invitation") return <AcceptInvitationPage />;
  if (WORKSPACE_PATHS.includes(pathname)) {
    return isAuthenticated ? <DashboardPage /> : <LoadingScreen />;
  }
  if (isAuthenticated) return <LoadingScreen />;
  if (pathname === "/signup") return <SignupPage />;
  return <LoginPage />;
}

function App() {
  return <AppRoutes />;
}

export default App;
