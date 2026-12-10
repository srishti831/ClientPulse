import { useEffect, useState } from "react";
import AppLink from "../components/AppLink.jsx";
import TextField from "../components/TextField.jsx";
import WorkspaceLayout from "../components/WorkspaceLayout.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest, getFriendlyError } from "../lib/api.js";
import { navigate, usePathname } from "../lib/navigation.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function Notice({ message, tone = "success" }) {
  if (!message) return null;
  return <div className={`settings-notice settings-notice-${tone}`} role={tone === "error" ? "alert" : "status"}><span aria-hidden="true">{tone === "error" ? "!" : "✓"}</span>{message}</div>;
}

export default function SettingsPage() {
  const { token, user, signOut, updateUserProfile, replaceSessionToken } = useAuth();
  const pathname = usePathname();
  const isWorkspaceSection = pathname === "/settings/workspace";
  const isAdmin = user?.role === "admin";
  const [profile, setProfile] = useState({ name: user?.name || "", email: user?.email || "" });
  const [profileErrors, setProfileErrors] = useState({});
  const [profileError, setProfileError] = useState("");
  const [profileSuccess, setProfileSuccess] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [password, setPassword] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [passwordErrors, setPasswordErrors] = useState({});
  const [passwordError, setPasswordError] = useState("");
  const [passwordSuccess, setPasswordSuccess] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [workspace, setWorkspace] = useState(null);
  const [workspaceDraft, setWorkspaceDraft] = useState({ companyName: "", workspaceName: "" });
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceSaving, setWorkspaceSaving] = useState(false);
  const [workspaceError, setWorkspaceError] = useState("");
  const [workspaceSuccess, setWorkspaceSuccess] = useState("");
  const [workspaceErrors, setWorkspaceErrors] = useState({});
  const [workspaceRetry, setWorkspaceRetry] = useState(0);

  useEffect(() => {
    setProfile({ name: user?.name || "", email: user?.email || "" });
  }, [user?.name, user?.email]);

  useEffect(() => {
    if (!isWorkspaceSection || !token) return undefined;
    let current = true;
    const controller = new AbortController();
    setWorkspaceLoading(true);
    setWorkspaceError("");
    apiRequest("/api/workspace", { token, signal: controller.signal })
      .then((result) => {
        if (!result?.workspace) throw new Error("The workspace response was incomplete.");
        if (current) {
          setWorkspace(result.workspace);
          setWorkspaceDraft({ companyName: result.workspace.companyName || "", workspaceName: result.workspace.workspaceName || "" });
        }
      })
      .catch((error) => { if (current) setWorkspaceError(getFriendlyError(error)); })
      .finally(() => { if (current) setWorkspaceLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [isWorkspaceSection, token, workspaceRetry]);

  function logout() {
    signOut();
    navigate("/login", { replace: true });
  }

  function updateProfileField(event) {
    const { name, value } = event.target;
    setProfile((current) => ({ ...current, [name]: value }));
    setProfileErrors((current) => ({ ...current, [name]: "" }));
    setProfileError("");
    setProfileSuccess("");
  }

  async function saveProfile(event) {
    event.preventDefault();
    const errors = {};
    const name = profile.name.trim();
    const email = profile.email.trim().toLowerCase();
    if (!name) errors.name = "Enter your name.";
    else if (name.length > 120) errors.name = "Name must be 120 characters or fewer.";
    if (!EMAIL_PATTERN.test(email) || email.length > 254) errors.email = "Enter a valid email address.";
    setProfileErrors(errors);
    setProfileError("");
    setProfileSuccess("");
    if (Object.keys(errors).length) return;
    setProfileSaving(true);
    try {
      const result = await apiRequest("/api/auth/profile", {
        method: "PATCH", token, body: JSON.stringify({ name, email }),
      });
      setProfile({ name: result.user.name, email: result.user.email });
      updateUserProfile(result.user);
      setProfileSuccess(result.message || "Account details updated.");
    } catch (error) {
      setProfileError(getFriendlyError(error));
    } finally {
      setProfileSaving(false);
    }
  }

  function updatePasswordField(event) {
    const { name, value } = event.target;
    setPassword((current) => ({ ...current, [name]: value }));
    setPasswordErrors((current) => ({ ...current, [name]: "" }));
    setPasswordError("");
    setPasswordSuccess("");
  }

  async function changePassword(event) {
    event.preventDefault();
    const errors = {};
    if (!password.currentPassword) errors.currentPassword = "Enter your current password.";
    if (!password.newPassword.trim() || password.newPassword.length < 8 || new TextEncoder().encode(password.newPassword).length > 72) errors.newPassword = "Use at least 8 characters and no more than 72 UTF-8 bytes.";
    if (!password.confirmPassword || password.newPassword !== password.confirmPassword) errors.confirmPassword = "The passwords do not match.";
    setPasswordErrors(errors);
    setPasswordError("");
    setPasswordSuccess("");
    if (Object.keys(errors).length) return;
    setPasswordSaving(true);
    try {
      const result = await apiRequest("/api/auth/password", {
        method: "PATCH", token,
        body: JSON.stringify({ currentPassword: password.currentPassword, newPassword: password.newPassword }),
      });
      replaceSessionToken(result.token);
      setPassword({ currentPassword: "", newPassword: "", confirmPassword: "" });
      setPasswordSuccess(result.message || "Password changed successfully.");
    } catch (error) {
      setPasswordError(getFriendlyError(error));
    } finally {
      setPasswordSaving(false);
    }
  }

  function updateWorkspaceField(event) {
    const { name, value } = event.target;
    setWorkspaceDraft((current) => ({ ...current, [name]: value }));
    setWorkspaceErrors((current) => ({ ...current, [name]: "" }));
    setWorkspaceError("");
    setWorkspaceSuccess("");
  }

  async function saveWorkspace(event) {
    event.preventDefault();
    const companyName = workspaceDraft.companyName.trim();
    const workspaceName = workspaceDraft.workspaceName.trim();
    const errors = {};
    if (!companyName) errors.companyName = "Enter a company name.";
    else if (companyName.length > 160) errors.companyName = "Company name must be 160 characters or fewer.";
    if (!workspaceName) errors.workspaceName = "Enter a workspace name.";
    else if (workspaceName.length > 120) errors.workspaceName = "Workspace name must be 120 characters or fewer.";
    setWorkspaceErrors(errors);
    setWorkspaceError("");
    setWorkspaceSuccess("");
    if (Object.keys(errors).length) return;
    setWorkspaceSaving(true);
    try {
      const result = await apiRequest("/api/workspace", {
        method: "PATCH", token, body: JSON.stringify({ companyName, workspaceName }),
      });
      setWorkspace(result.workspace);
      setWorkspaceDraft({ companyName: result.workspace.companyName, workspaceName: result.workspace.workspaceName });
      setWorkspaceSuccess(result.message || "Workspace details updated.");
    } catch (error) {
      setWorkspaceError(getFriendlyError(error));
    } finally {
      setWorkspaceSaving(false);
    }
  }

  return (
    <WorkspaceLayout user={user} pathname={pathname} title={isWorkspaceSection ? "Workspace settings" : "Settings"} onLogout={logout}>
      <div className="settings-page-heading">
        <div><span className="page-overline">ACCOUNT PREFERENCES</span><h1>Settings</h1><p>Manage your sign-in details and workspace information.</p></div>
        <span className={`role-badge role-${user?.role || "member"}`}>{user?.role || "member"}</span>
      </div>
      <nav className="settings-tabs" aria-label="Settings sections">
        <AppLink href="/settings" className={!isWorkspaceSection ? "settings-tab settings-tab-active" : "settings-tab"} aria-current={!isWorkspaceSection ? "page" : undefined}>Account</AppLink>
        <AppLink href="/settings/workspace" className={isWorkspaceSection ? "settings-tab settings-tab-active" : "settings-tab"} aria-current={isWorkspaceSection ? "page" : undefined}>Workspace</AppLink>
      </nav>

      {!isWorkspaceSection ? (
        <div className="settings-sections">
          <section className="settings-panel" aria-labelledby="profile-title">
            <div className="settings-panel-heading"><div><span className="panel-eyebrow">YOUR ACCOUNT</span><h2 id="profile-title">Profile details</h2><p>Update the name and email address used for your account.</p></div><span className="settings-avatar" aria-hidden="true">{user?.name?.trim()?.charAt(0)?.toUpperCase() || "U"}</span></div>
            <Notice message={profileError} tone="error" />
            <Notice message={profileSuccess} />
            <form className="settings-form" onSubmit={saveProfile} noValidate>
              <div className="settings-field-grid">
                <TextField id="settings-name" name="name" label="Full name" value={profile.name} onChange={updateProfileField} error={profileErrors.name} autoComplete="name" maxLength={120} required />
                <TextField id="settings-email" name="email" type="email" label="Email address" value={profile.email} onChange={updateProfileField} error={profileErrors.email} autoComplete="email" maxLength={254} required />
              </div>
              <div className="settings-form-actions"><span>Role: <strong>{user?.role || "member"}</strong></span><button className="primary-button" type="submit" disabled={profileSaving}>{profileSaving ? <><span className="spinner" /> Saving…</> : "Save profile"}</button></div>
            </form>
          </section>

          <section className="settings-panel" aria-labelledby="password-title">
            <div className="settings-panel-heading"><div><span className="panel-eyebrow">SIGN-IN SECURITY</span><h2 id="password-title">Change password</h2><p>Confirm your current password before choosing a new one.</p></div><span className="settings-lock" aria-hidden="true">•••</span></div>
            <Notice message={passwordError} tone="error" />
            <Notice message={passwordSuccess} />
            <form className="settings-form" onSubmit={changePassword} noValidate>
              <TextField id="settings-current-password" name="currentPassword" type="password" label="Current password" value={password.currentPassword} onChange={updatePasswordField} error={passwordErrors.currentPassword} autoComplete="current-password" required />
              <div className="settings-field-grid">
                <TextField id="settings-new-password" name="newPassword" type="password" label="New password" value={password.newPassword} onChange={updatePasswordField} error={passwordErrors.newPassword} autoComplete="new-password" minLength={8} required />
                <TextField id="settings-confirm-password" name="confirmPassword" type="password" label="Confirm new password" value={password.confirmPassword} onChange={updatePasswordField} error={passwordErrors.confirmPassword} autoComplete="new-password" required />
              </div>
              <div className="settings-form-actions"><span>At least 8 characters</span><button className="primary-button" type="submit" disabled={passwordSaving}>{passwordSaving ? <><span className="spinner" /> Updating…</> : "Update password"}</button></div>
            </form>
          </section>
        </div>
      ) : (
        <section className="settings-panel workspace-settings-panel" aria-labelledby="workspace-settings-title">
          <div className="settings-panel-heading"><div><span className="panel-eyebrow">COMPANY PROFILE</span><h2 id="workspace-settings-title">Workspace details</h2><p>These details identify your company workspace across ClientPulse.</p></div><span className="workspace-settings-icon" aria-hidden="true">WS</span></div>
          {workspaceError && <Notice message={workspaceError} tone="error" />}
          {workspaceSuccess && <Notice message={workspaceSuccess} />}
          {workspaceLoading ? <div className="settings-loading" role="status"><span className="spinner spinner-dark" /> Loading workspace details…</div> : workspaceError && !workspace ? <div className="settings-error-retry"><button className="secondary-button" type="button" onClick={() => setWorkspaceRetry((value) => value + 1)}>Try again</button></div> : workspace ? (
            <form className="settings-form" onSubmit={saveWorkspace} noValidate>
              <div className="settings-field-grid">
                <TextField id="settings-company" name="companyName" label="Company name" value={workspaceDraft.companyName} onChange={updateWorkspaceField} error={workspaceErrors.companyName} maxLength={160} disabled={!isAdmin} required />
                <TextField id="settings-workspace-name" name="workspaceName" label="Workspace name" value={workspaceDraft.workspaceName} onChange={updateWorkspaceField} error={workspaceErrors.workspaceName} maxLength={120} disabled={!isAdmin} required />
              </div>
              <div className="workspace-settings-meta"><span>Created {new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric", year: "numeric" }).format(new Date(workspace.createdAt))}</span><span>{isAdmin ? "Admin access" : "Read only · admin access required to edit"}</span></div>
              {isAdmin && <div className="settings-form-actions"><span>Changes apply to your workspace members.</span><button className="primary-button" type="submit" disabled={workspaceSaving}>{workspaceSaving ? <><span className="spinner" /> Saving…</> : "Save workspace"}</button></div>}
            </form>
          ) : <p className="settings-empty">Workspace details are unavailable.</p>}
        </section>
      )}
    </WorkspaceLayout>
  );
}
