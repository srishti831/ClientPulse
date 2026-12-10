import { useEffect, useMemo, useState } from "react";
import TextField from "../components/TextField.jsx";
import WorkspaceLayout from "../components/WorkspaceLayout.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest, getFriendlyError } from "../lib/api.js";
import { navigate, usePathname } from "../lib/navigation.js";
import TeamManagement from "../components/TeamManagement.jsx";

const ROLE_LABELS = { admin: "Admin", manager: "Manager", sales: "Sales" };

function formatDate(value, options = { month: "short", day: "numeric", year: "numeric" }) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, options).format(date);
}

function roleLabel(role) {
  return ROLE_LABELS[role] || role || "Unknown";
}

function Notice({ message, tone = "success", onDismiss }) {
  if (!message) return null;
  return (
    <div className={`team-notice team-notice-${tone}`} role={tone === "error" ? "alert" : "status"}>
      <span aria-hidden="true">{tone === "error" ? "!" : "✓"}</span><p>{message}</p>
      <button type="button" onClick={onDismiss} aria-label="Dismiss message">×</button>
    </div>
  );
}

function TeamMemberCard({ member, currentUserId, roleDraft, isSaving, isRemoving, onRoleChange, onSaveRole, onRemove }) {
  const isSelf = member.id === currentUserId;
  const protectedMember = member.isOwner || isSelf;
  const hasRoleChange = roleDraft && roleDraft !== member.role;
  const initial = member.name?.trim()?.charAt(0)?.toUpperCase() || "U";
  return (
    <article className={`team-member-card${member.isOwner ? " team-member-owner" : ""}`}>
      <div className="team-member-identity"><span className="team-member-avatar" aria-hidden="true">{initial}</span><div><strong>{member.name || "Workspace member"}{isSelf && <span className="team-you-badge">You</span>}</strong><span>{member.email}</span></div></div>
      <div className="team-member-meta"><span className="team-meta-label">Role</span>{member.isOwner ? <span className="team-role-badge team-role-admin">Admin · owner</span> : <span className={`team-role-badge team-role-${member.role}`}>{roleLabel(member.role)}</span>}</div>
      <div className="team-member-meta"><span className="team-meta-label">Joined</span><time dateTime={member.joinedAt}>{formatDate(member.joinedAt)}</time></div>
      <div className="team-member-controls">
        {protectedMember ? <span className="team-protected-note">{member.isOwner ? "Workspace owner" : "Your account"}</span> : (
          <>
            <label className="team-role-control"><span className="sr-only">Role for {member.name}</span><select value={roleDraft || member.role} onChange={(event) => onRoleChange(member.id, event.target.value)} disabled={isSaving || isRemoving} aria-label={`Role for ${member.name}`}>{Object.entries(ROLE_LABELS).map(([role, label]) => <option value={role} key={role}>{label}</option>)}</select></label>
            <button className="team-action-save" type="button" onClick={() => onSaveRole(member)} disabled={!hasRoleChange || isSaving || isRemoving}>{isSaving ? "Saving…" : "Save role"}</button>
            <button className="team-action-remove" type="button" onClick={() => onRemove(member)} disabled={isSaving || isRemoving}>{isRemoving ? "Removing…" : "Remove"}</button>
          </>
        )}
      </div>
    </article>
  );
}

function PendingInvitationCard({ invitation, isResending, isRevoking, onResend, onRevoke, resentLink, onCopyLink, copyMessage }) {
  const invitationId = String(invitation._id || invitation.id);
  const isBusy = isResending || isRevoking;
  return (
    <article className="pending-invitation-card">
      <div className="invitation-identity"><span className="invitation-icon" aria-hidden="true">✉</span><div><strong>{invitation.email}</strong><small>Invited {formatDate(invitation.createdAt)}</small></div></div>
      <span className={`team-role-badge team-role-${invitation.role}`}>{roleLabel(invitation.role)}</span>
      <div className="invitation-expiry"><span>Expires</span><time dateTime={invitation.expiresAt}>{formatDate(invitation.expiresAt, { month: "short", day: "numeric", year: "numeric" })}</time></div>
      <div className="invitation-card-actions">
        <button className="invitation-resend-button" type="button" onClick={() => onResend(invitation)} disabled={isBusy}>{isResending ? <><span className="spinner spinner-dark" /> Resending…</> : "Resend link"}</button>
        <button className="invitation-revoke-button" type="button" onClick={() => onRevoke(invitation)} disabled={isBusy}>{isRevoking ? "Revoking…" : "Revoke"}</button>
      </div>
      {resentLink && <div className="resent-invitation-link" role="status"><strong>Fresh invitation link</strong><p>The previous link is invalid. Share this new link before it expires.</p><label className="invitation-link-field"><span>One-time invitation link</span><input type="text" value={resentLink} readOnly onFocus={(event) => event.currentTarget.select()} aria-label={`Fresh invitation link for ${invitation.email}`} /></label><button className="copy-invitation-button" type="button" onClick={() => onCopyLink(resentLink)}>{copyMessage === "Invitation link copied." ? "Copied" : "Copy invitation link"}</button>{copyMessage && <span className="invitation-copy-message" role="status">{copyMessage}</span>}</div>}
    </article>
  );
}

function TeamSkeleton() {
  return <div className="team-skeleton-list" role="status" aria-label="Loading team members">{[1, 2, 3].map((item) => <span key={item} />)}</div>;
}

export default function TeamPage() {
  const { token, user, signOut } = useAuth();
  const pathname = usePathname();
  const isAdmin = user?.role === "admin";
  const [members, setMembers] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [invitationsLoading, setInvitationsLoading] = useState(true);
  const [membersError, setMembersError] = useState("");
  const [invitationsError, setInvitationsError] = useState("");
  const [membersRetry, setMembersRetry] = useState(0);
  const [invitationsRetry, setInvitationsRetry] = useState(0);
  const [values, setValues] = useState({ email: "", role: "sales" });
  const [formErrors, setFormErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [isInviting, setIsInviting] = useState(false);
  const [createdInvitation, setCreatedInvitation] = useState(null);
  const [resentInvitation, setResentInvitation] = useState(null);
  const [copyMessage, setCopyMessage] = useState("");
  const [invitationAction, setInvitationAction] = useState(null);
  const [roleDrafts, setRoleDrafts] = useState({});
  const [savingMemberId, setSavingMemberId] = useState(null);
  const [removingMemberId, setRemovingMemberId] = useState(null);
  const [notice, setNotice] = useState({ message: "", tone: "success" });

  useEffect(() => {
    if (!token || !isAdmin) {
      setMembersLoading(false);
      return undefined;
    }
    let current = true;
    const controller = new AbortController();
    setMembersLoading(true);
    setMembersError("");
    apiRequest("/api/team", { token, signal: controller.signal })
      .then((result) => {
        if (!current) return;
        const list = Array.isArray(result?.members) ? result.members : [];
        setMembers(list);
        setRoleDrafts(Object.fromEntries(list.map((member) => [member.id, member.role])));
      })
      .catch((error) => { if (current) setMembersError(getFriendlyError(error)); })
      .finally(() => { if (current) setMembersLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [token, isAdmin, membersRetry]);

  useEffect(() => {
    if (!token || !isAdmin) {
      setInvitationsLoading(false);
      return undefined;
    }
    let current = true;
    const controller = new AbortController();
    setInvitationsLoading(true);
    setInvitationsError("");
    apiRequest("/api/invitations", { token, signal: controller.signal })
      .then((result) => { if (current) setInvitations(Array.isArray(result?.invitations) ? result.invitations : []); })
      .catch((error) => { if (current) setInvitationsError(getFriendlyError(error)); })
      .finally(() => { if (current) setInvitationsLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [token, isAdmin, invitationsRetry]);

  const memberCount = members.length;
  const pendingCount = invitations.length;
  const sortedMembers = useMemo(() => members, [members]);

  function logout() {
    signOut();
    navigate("/login", { replace: true });
  }

  function clearNotice() {
    setNotice({ message: "", tone: "success" });
  }

  function updateInviteField(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    setFormErrors((current) => ({ ...current, [name]: "" }));
    setFormError("");
  }

  function validateInvite() {
    const errors = {};
    const email = values.email.trim();
    if (!email) errors.email = "Email is required.";
    else if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Enter a valid email address.";
    if (!["manager", "sales"].includes(values.role)) errors.role = "Choose manager or sales.";
    return errors;
  }

  async function createInvitation(event) {
    event.preventDefault();
    if (!isAdmin) return;
    const errors = validateInvite();
    setFormErrors(errors);
    setFormError("");
    if (Object.keys(errors).length) return;
    setIsInviting(true);
    setCreatedInvitation(null);
    setResentInvitation(null);
    setCopyMessage("");
    clearNotice();
    try {
      const result = await apiRequest("/api/invitations", { method: "POST", token, body: JSON.stringify({ email: values.email.trim(), role: values.role }) });
      if (!result?.acceptanceToken || !result?.invitation) throw new Error("The server did not return an invitation link. Please try again.");
      const link = `${window.location.origin}/accept-invitation?token=${encodeURIComponent(result.acceptanceToken)}`;
      setCreatedInvitation({ ...result.invitation, acceptanceToken: result.acceptanceToken, link });
      setValues({ email: "", role: "sales" });
      setNotice({ message: `Invitation created for ${result.invitation.email}. Share the link below before it expires.`, tone: "success" });
      setInvitationsRetry((value) => value + 1);
    } catch (error) {
      setFormError(getFriendlyError(error));
    } finally {
      setIsInviting(false);
    }
  }

  async function copyInvitationLink(link = createdInvitation?.link) {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopyMessage("Invitation link copied.");
    } catch {
      setCopyMessage("Copy wasn’t available. Select and copy the invitation link above.");
    }
  }

  async function resendInvitation(invitation) {
    if (!isAdmin) return;
    const invitationId = String(invitation._id || invitation.id);
    setInvitationAction({ id: invitationId, action: "resend" });
    setCreatedInvitation(null);
    setResentInvitation(null);
    setCopyMessage("");
    clearNotice();
    try {
      const result = await apiRequest(`/api/invitations/${encodeURIComponent(invitationId)}/resend`, { method: "POST", token });
      if (!result?.acceptanceToken || !result?.invitation) throw new Error("The server did not return a fresh invitation link. Please try again.");
      const link = `${window.location.origin}/accept-invitation?token=${encodeURIComponent(result.acceptanceToken)}`;
      setResentInvitation({ ...result.invitation, id: String(result.invitation.id || invitationId), link });
      setNotice({ message: `A fresh invitation link was created for ${result.invitation.email}. The previous link is invalid.`, tone: "success" });
      setInvitationsRetry((value) => value + 1);
    } catch (error) {
      setNotice({ message: getFriendlyError(error), tone: "error" });
    } finally {
      setInvitationAction(null);
    }
  }

  async function revokeInvitation(invitation) {
    if (!isAdmin) return;
    const invitationId = String(invitation._id || invitation.id);
    if (!window.confirm(`Revoke the pending invitation for ${invitation.email}? Its link will stop working.`)) return;
    setInvitationAction({ id: invitationId, action: "revoke" });
    clearNotice();
    try {
      const result = await apiRequest(`/api/invitations/${encodeURIComponent(invitationId)}`, { method: "DELETE", token });
      setInvitations((current) => current.filter((item) => String(item._id || item.id) !== invitationId));
      if (resentInvitation?.id === invitationId) setResentInvitation(null);
      setNotice({ message: result?.message || `Invitation for ${invitation.email} revoked.`, tone: "success" });
      setInvitationsRetry((value) => value + 1);
    } catch (error) {
      setNotice({ message: getFriendlyError(error), tone: "error" });
    } finally {
      setInvitationAction(null);
    }
  }

  function changeRoleDraft(memberId, role) {
    setRoleDrafts((current) => ({ ...current, [memberId]: role }));
  }

  async function saveRole(member) {
    if (!isAdmin || member.isOwner || member.id === user?.id) return;
    const role = roleDrafts[member.id];
    if (!role || role === member.role) return;
    setSavingMemberId(member.id);
    clearNotice();
    try {
      const result = await apiRequest(`/api/team/${encodeURIComponent(member.id)}/role`, { method: "PATCH", token, body: JSON.stringify({ role }) });
      setMembers((current) => current.map((item) => item.id === member.id ? result.member : item));
      setRoleDrafts((current) => ({ ...current, [member.id]: result.member.role }));
      setNotice({ message: `${member.name}'s role is now ${roleLabel(result.member.role)}.`, tone: "success" });
    } catch (error) {
      setRoleDrafts((current) => ({ ...current, [member.id]: member.role }));
      setNotice({ message: getFriendlyError(error), tone: "error" });
    } finally {
      setSavingMemberId(null);
    }
  }

  async function removeMember(member) {
    if (!isAdmin || member.isOwner || member.id === user?.id) return;
    if (!window.confirm(`Remove ${member.name} (${member.email}) from this workspace? They will lose access to ClientPulse. This cannot be undone.`)) return;
    setRemovingMemberId(member.id);
    clearNotice();
    try {
      await apiRequest(`/api/team/${encodeURIComponent(member.id)}`, { method: "DELETE", token });
      setMembers((current) => current.filter((item) => item.id !== member.id));
      setRoleDrafts((current) => { const next = { ...current }; delete next[member.id]; return next; });
      setNotice({ message: `${member.name} was removed from the workspace.`, tone: "success" });
    } catch (error) {
      setNotice({ message: getFriendlyError(error), tone: "error" });
    } finally {
      setRemovingMemberId(null);
    }
  }

  if (!isAdmin) {
    return (
      <WorkspaceLayout user={user} pathname={pathname} title="Team" onLogout={logout}>
        <TeamManagement token={token} user={user} />
      </WorkspaceLayout>
    );
  }

  return (
    <WorkspaceLayout user={user} pathname={pathname} title="Team" onLogout={logout}>
      <Notice message={notice.message} tone={notice.tone} onDismiss={clearNotice} />
      <div className="team-page-heading"><div><span className="page-overline">PEOPLE & PERMISSIONS</span><h1>Team</h1><p>Invite teammates and keep workspace access up to date.</p></div><div className="team-counts"><span><strong>{memberCount}</strong> {memberCount === 1 ? "employee" : "employees"}</span><span><strong>{pendingCount}</strong> pending {pendingCount === 1 ? "invite" : "invites"}</span></div></div>

      <div className="team-content-grid">
        <section className="team-panel team-invite-panel">
          <header className="team-panel-heading"><span className="team-panel-icon" aria-hidden="true">+</span><div><span className="panel-eyebrow">GROW YOUR TEAM</span><h2>Invite an employee</h2></div></header>
          <p className="team-panel-description">Create a single-use invitation link for a teammate. Invitations expire after 7 days.</p>
          <form className="team-invite-form" onSubmit={createInvitation} noValidate>
            {formError && <div className="record-form-alert" role="alert">{formError}</div>}
            <TextField id="invite-email" name="email" type="email" label="Work email" placeholder="teammate@company.com" value={values.email} onChange={updateInviteField} error={formErrors.email} autoComplete="email" autoCapitalize="none" spellCheck="false" maxLength={254} required />
            <div className={`field ${formErrors.role ? "field-invalid" : ""}`}><label htmlFor="invite-role">Workspace role</label><select id="invite-role" name="role" value={values.role} onChange={updateInviteField} aria-invalid={Boolean(formErrors.role)} aria-describedby={formErrors.role ? "invite-role-error" : undefined}><option value="manager">Manager</option><option value="sales">Sales</option></select>{formErrors.role && <span className="field-message" id="invite-role-error">{formErrors.role}</span>}</div>
            <button className="primary-button" type="submit" disabled={isInviting}>{isInviting ? <><span className="spinner" /> Creating invitation…</> : <>Create invitation <span aria-hidden="true">→</span></>}</button>
          </form>
          {createdInvitation && <div className="created-invitation-card" role="status"><div className="created-invitation-heading"><span className="invitation-success-icon" aria-hidden="true">✓</span><div><strong>Invitation ready</strong><span>{createdInvitation.email} · {roleLabel(createdInvitation.role)} · expires {formatDate(createdInvitation.expiresAt)}</span></div></div><label className="invitation-link-field"><span>One-time invitation link</span><input type="text" value={createdInvitation.link} readOnly onFocus={(event) => event.currentTarget.select()} aria-label="One-time invitation link" /></label><button className="copy-invitation-button" type="button" onClick={() => copyInvitationLink()}>{copyMessage === "Invitation link copied." ? "Copied" : "Copy invitation link"}</button>{copyMessage && <p className="invitation-copy-message" role="status">{copyMessage}</p>}<p className="invitation-sharing-note">Share this link directly with the invited employee. The token is shown only here.</p></div>}
        </section>

        <section className="team-panel team-pending-panel">
          <header className="team-panel-heading"><span className="team-panel-icon team-pending-icon" aria-hidden="true">◷</span><div><span className="panel-eyebrow">AWAITING ACCEPTANCE</span><h2>Pending invitations</h2></div><button className="team-refresh-button" type="button" onClick={() => setInvitationsRetry((value) => value + 1)} aria-label="Refresh pending invitations" title="Refresh">↻</button></header>
          <p className="team-panel-description">Pending links are valid until their expiry date and can only be used once.</p>
          {invitationsError ? <div className="team-inline-error" role="alert"><p>{invitationsError}</p><button type="button" onClick={() => setInvitationsRetry((value) => value + 1)}>Retry</button></div> : invitationsLoading ? <div className="pending-invitation-skeleton" role="status" aria-label="Loading invitations"><span /><span /></div> : invitations.length === 0 ? <div className="pending-invitation-empty"><span aria-hidden="true">✓</span><strong>No pending invitations</strong><p>New invitations will appear here until they’re accepted or expire.</p></div> : <div className="pending-invitation-list">{invitations.map((invitation) => { const invitationId = String(invitation._id || invitation.id); return <PendingInvitationCard invitation={invitation} key={invitationId} isResending={invitationAction?.id === invitationId && invitationAction.action === "resend"} isRevoking={invitationAction?.id === invitationId && invitationAction.action === "revoke"} onResend={resendInvitation} onRevoke={revokeInvitation} resentLink={resentInvitation?.id === invitationId ? resentInvitation.link : ""} onCopyLink={copyInvitationLink} copyMessage={resentInvitation?.id === invitationId ? copyMessage : ""} />; })}</div>}
        </section>
      </div>

      <TeamManagement token={token} user={user} />

      <section className="team-members-section">
        <div className="team-section-heading"><div><span className="panel-eyebrow">WORKSPACE ACCESS</span><h2>Employees</h2></div><span>{memberCount} {memberCount === 1 ? "member" : "members"}</span></div>
        {membersError ? <div className="team-error-state" role="alert"><span className="team-access-mark" aria-hidden="true">!</span><h2>Employees couldn’t be loaded</h2><p>{membersError}</p><button className="secondary-button" type="button" onClick={() => setMembersRetry((value) => value + 1)}>Try again</button></div> : membersLoading ? <TeamSkeleton /> : sortedMembers.length === 0 ? <div className="team-empty-state"><span className="team-access-mark" aria-hidden="true">TM</span><h2>No employees yet</h2><p>Workspace members will appear here after they accept an invitation.</p></div> : <div className="team-member-list">{sortedMembers.map((member) => <TeamMemberCard key={member.id} member={member} currentUserId={user?.id} roleDraft={roleDrafts[member.id]} isSaving={savingMemberId === member.id} isRemoving={removingMemberId === member.id} onRoleChange={changeRoleDraft} onSaveRole={saveRole} onRemove={removeMember} />)}</div>}
      </section>

      <p className="team-owner-note"><span aria-hidden="true">i</span> The workspace owner cannot have their role changed or be removed.</p>
    </WorkspaceLayout>
  );
}
