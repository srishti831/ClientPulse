import { useEffect, useMemo, useState } from "react";
import AppLink from "../components/AppLink.jsx";
import FollowUpForm from "../components/FollowUpForm.jsx";
import RecordDialog from "../components/RecordDialog.jsx";
import WorkspaceLayout from "../components/WorkspaceLayout.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest, getFriendlyError } from "../lib/api.js";
import { navigate, usePathname, useSearch } from "../lib/navigation.js";

function dayNumber(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / 86_400_000);
}

function daysUntil(value, now = new Date()) {
  const date = dayNumber(value);
  const today = dayNumber(now);
  return date === null || today === null ? null : date - today;
}

function isOverdue(followUp, now) {
  return followUp.status === "pending" && (followUp.isOverdue || (daysUntil(followUp.dueDate, now) ?? 0) < 0);
}

function formatDate(value, options = {}) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, options).format(date);
}

function followUpDueLabel(followUp, now) {
  if (isOverdue(followUp, now)) {
    const count = Math.abs(daysUntil(followUp.dueDate, now) || 0);
    return count === 0 ? "Overdue" : `Overdue by ${count} ${count === 1 ? "day" : "days"}`;
  }
  const days = daysUntil(followUp.dueDate, now);
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return `Due ${formatDate(followUp.dueDate, { month: "short", day: "numeric" })}`;
}

function assignedNames(record) {
  return Array.isArray(record?.assignedEmployees)
    ? record.assignedEmployees.map((employee) => employee?.name).filter(Boolean).join(", ")
    : "";
}

function targetInfo(followUp, dealById) {
  if (followUp.client?._id) {
    return { type: "Client", label: followUp.client.companyName, href: `/clients/${encodeURIComponent(followUp.client._id)}` };
  }
  if (followUp.deal?._id) {
    const deal = followUp.deal;
    const relatedDeal = dealById.get(deal._id);
    const client = relatedDeal?.client;
    const clientId = typeof client === "object" ? client?._id : client;
    return {
      type: "Deal",
      label: deal.title,
      secondary: client?.companyName,
      href: `/deals?dealId=${encodeURIComponent(deal._id)}`,
      clientId,
    };
  }
  return { type: "Record", label: "Linked record unavailable", href: "/follow-ups" };
}

function Notice({ message, tone, onDismiss }) {
  if (!message) return null;
  return (
    <div className={`follow-up-notice follow-up-notice-${tone}`} role={tone === "error" ? "alert" : "status"}>
      <span aria-hidden="true">{tone === "error" ? "!" : "✓"}</span><p>{message}</p><button type="button" onClick={onDismiss} aria-label="Dismiss message">×</button>
    </div>
  );
}

function FollowUpCard({ followUp, dealById, now, canWrite, canDelete, busy, onView, onEdit, onComplete, onDelete }) {
  const overdue = isOverdue(followUp, now);
  const target = targetInfo(followUp, dealById);
  return (
    <article className={`follow-up-card${overdue ? " follow-up-card-overdue" : ""}`}>
      <div className="follow-up-card-main">
        <div className="follow-up-card-title-row">
          <h3>{followUp.title}</h3>
          <span className={`follow-up-status status-${overdue ? "overdue" : followUp.status}`}>{overdue ? "Overdue" : followUp.status}</span>
        </div>
        {followUp.notes && <p className="follow-up-notes-preview">{followUp.notes}</p>}
        <div className="follow-up-card-meta">
          <span className={`follow-up-due${overdue ? " follow-up-due-overdue" : ""}`}><span aria-hidden="true">◷</span>{followUpDueLabel(followUp, now)} <time dateTime={followUp.dueDate}>· {formatDate(followUp.dueDate, { month: "short", day: "numeric", year: "numeric" })}</time></span>
          <AppLink className="follow-up-target" href={target.href}><span>{target.type}</span>{target.label}</AppLink>
          {target.secondary && <span className="follow-up-target-secondary">Client: {target.secondary}</span>}
          {assignedNames(followUp) && <span className="follow-up-assignee">Assigned to {assignedNames(followUp)}</span>}
        </div>
      </div>
      <div className="follow-up-card-actions">
        <button className="follow-up-action" type="button" onClick={() => onView(followUp)}>View</button>
        {canWrite && <button className="follow-up-action" type="button" onClick={() => onEdit(followUp)}>Edit</button>}
        {canWrite && followUp.status === "pending" && <button className="complete-follow-up-button" type="button" onClick={() => onComplete(followUp)} disabled={busy}>{busy ? "Saving…" : "Complete"}</button>}
        {canDelete && <button className="follow-up-action follow-up-delete-action" type="button" onClick={() => onDelete(followUp)} disabled={busy}>{busy ? "Saving…" : "Delete"}</button>}
      </div>
    </article>
  );
}

function FollowUpSection({ title, records, emptyMessage, overdue, busyFollowUpId, ...cardProps }) {
  return (
    <section className={`follow-up-section${overdue ? " follow-up-section-overdue" : ""}`}>
      <header className="follow-up-section-heading"><div><span className="panel-eyebrow">{overdue ? "NEEDS ATTENTION" : title === "Completed" ? "DONE" : "NEXT STEPS"}</span><h2>{title}</h2></div><span className="follow-up-section-count">{records.length}</span></header>
      {records.length === 0 ? <div className="follow-up-section-empty">{emptyMessage}</div> : <div className="follow-up-card-list">{records.map((record) => <FollowUpCard key={record._id} followUp={record} busy={busyFollowUpId === record._id} {...cardProps} />)}</div>}
    </section>
  );
}

function FollowUpDetail({ followUp, target, onEdit, canWrite, canDelete, onDelete }) {
  const overdue = followUp.status === "pending" && (followUp.isOverdue || (daysUntil(followUp.dueDate) ?? 0) < 0);
  return (
    <div className="follow-up-detail-content">
      <div className="follow-up-detail-status-row"><span className={`follow-up-status status-${overdue ? "overdue" : followUp.status}`}>{overdue ? "Overdue" : followUp.status}</span><span className="follow-up-detail-date">{formatDate(followUp.dueDate, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</span></div>
       <div className="follow-up-detail-target"><span>Linked {target.type.toLowerCase()}</span><AppLink href={target.href}>{target.label}{target.secondary ? ` · ${target.secondary}` : ""} <span aria-hidden="true">→</span></AppLink></div>
      <div className="follow-up-detail-notes"><span>DESCRIPTION</span><p>{followUp.notes || "No description added."}</p></div>
      <div className="follow-up-detail-notes"><span>ASSIGNED EMPLOYEES</span><p>{assignedNames(followUp) || "Unassigned"}</p></div>
      <div className="record-form-actions">
        {canDelete && <button className="secondary-button danger-outline" type="button" onClick={() => onDelete(followUp)}>Delete follow-up</button>}
        {canWrite && <button className="primary-button" type="button" onClick={() => onEdit(followUp)}>Edit follow-up</button>}
      </div>
    </div>
  );
}

function FollowUpSummary({ followUps, now }) {
  const pending = followUps.filter((item) => item.status === "pending").length;
  const completed = followUps.filter((item) => item.status === "completed").length;
  const overdue = followUps.filter((item) => isOverdue(item, now)).length;
  return (
    <section className="follow-up-summary" aria-label="Follow-up summary">
      <article className="follow-up-summary-card"><span className="summary-icon tone-blue" aria-hidden="true">PN</span><div><span>Pending</span><strong>{pending}</strong></div></article>
      <article className="follow-up-summary-card"><span className="summary-icon tone-green" aria-hidden="true">DN</span><div><span>Completed</span><strong>{completed}</strong></div></article>
      <article className="follow-up-summary-card follow-up-summary-overdue"><span className="summary-icon tone-rose" aria-hidden="true">OD</span><div><span>Overdue</span><strong>{overdue}</strong></div></article>
    </section>
  );
}

function EmptyFollowUps({ hasTargets, onCreate, filtersActive, onClear }) {
  return (
    <div className="follow-up-empty-state">
      <span className="follow-up-empty-icon" aria-hidden="true">FU</span>
      <h2>{filtersActive ? "No follow-ups match these filters" : hasTargets ? "Your reminders start here" : "Add a client or deal first"}</h2>
      <p>{filtersActive ? "Adjust or clear the filters to see more follow-ups." : hasTargets ? "Create a follow-up to keep the next step for a client or deal on track." : "Follow-ups must be linked to a client or deal in your workspace."}</p>
      {filtersActive ? <button className="secondary-button" type="button" onClick={onClear}>Clear filters</button> : hasTargets ? <button className="primary-button" type="button" onClick={onCreate}>Create follow-up <span aria-hidden="true">+</span></button> : <AppLink className="follow-up-empty-link" href="/clients">Open clients <span aria-hidden="true">→</span></AppLink>}
    </div>
  );
}

export default function FollowUpsPage() {
  const { token, user, signOut } = useAuth();
  const pathname = usePathname();
  const search = useSearch();
  const [followUps, setFollowUps] = useState([]);
  const [clients, setClients] = useState([]);
  const [deals, setDeals] = useState([]);
  const [assignmentEmployees, setAssignmentEmployees] = useState([]);
  const [followUpsLoading, setFollowUpsLoading] = useState(true);
  const [clientsLoading, setClientsLoading] = useState(true);
  const [dealsLoading, setDealsLoading] = useState(true);
  const [followUpsError, setFollowUpsError] = useState("");
  const [clientsError, setClientsError] = useState("");
  const [dealsError, setDealsError] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [dueFilter, setDueFilter] = useState("");
  const [clientFilter, setClientFilter] = useState("");
  const [query, setQuery] = useState("");
  const [dialogMode, setDialogMode] = useState(null);
  const [editingFollowUp, setEditingFollowUp] = useState(null);
  const [viewingFollowUp, setViewingFollowUp] = useState(null);
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyFollowUpId, setBusyFollowUpId] = useState(null);
  const [notice, setNotice] = useState({ message: "", tone: "success" });
  const [followUpsRetry, setFollowUpsRetry] = useState(0);
  const [clientsRetry, setClientsRetry] = useState(0);
  const [dealsRetry, setDealsRetry] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const [openedRequestedId, setOpenedRequestedId] = useState("");
  const canWrite = ["admin", "manager", "sales"].includes(user?.role);
  const canDelete = ["admin", "manager"].includes(user?.role);
  const canAssignEmployees = ["admin", "manager"].includes(user?.role);

  useEffect(() => {
    if (!token) return undefined;
    let current = true;
    const controller = new AbortController();
    setFollowUpsLoading(true);
    setFollowUpsError("");
    apiRequest("/api/follow-ups", { token, signal: controller.signal })
      .then((result) => { if (current) setFollowUps(Array.isArray(result?.followUps) ? result.followUps : []); })
      .catch((error) => { if (current) setFollowUpsError(getFriendlyError(error)); })
      .finally(() => { if (current) setFollowUpsLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [token, followUpsRetry]);

  useEffect(() => {
    if (!token) return undefined;
    let current = true;
    const controller = new AbortController();
    setClientsLoading(true);
    setClientsError("");
    apiRequest("/api/clients", { token, signal: controller.signal })
      .then((result) => { if (current) setClients(Array.isArray(result?.clients) ? result.clients : []); })
      .catch((error) => { if (current) setClientsError(getFriendlyError(error)); })
      .finally(() => { if (current) setClientsLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [token, clientsRetry]);

  useEffect(() => {
    if (!token) return undefined;
    let current = true;
    const controller = new AbortController();
    setDealsLoading(true);
    setDealsError("");
    apiRequest("/api/deals", { token, signal: controller.signal })
      .then((result) => { if (current) setDeals(Array.isArray(result?.deals) ? result.deals : []); })
      .catch((error) => { if (current) setDealsError(getFriendlyError(error)); })
      .finally(() => { if (current) setDealsLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [token, dealsRetry]);

  useEffect(() => {
    if (!token || !canAssignEmployees) return undefined;
    let current = true;
    const controller = new AbortController();
    apiRequest("/api/teams/assignable-employees", { token, signal: controller.signal })
      .then((result) => { if (current) setAssignmentEmployees(Array.isArray(result?.employees) ? result.employees : []); })
      .catch(() => { if (current) setAssignmentEmployees([]); });
    return () => { current = false; controller.abort(); };
  }, [token, canAssignEmployees]);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const dealById = useMemo(() => new Map(deals.map((deal) => [deal._id, deal])), [deals]);
  const requestedFollowUpId = new URLSearchParams(search).get("followUpId");

  useEffect(() => {
    if (!requestedFollowUpId || followUpsLoading || followUpsError || requestedFollowUpId === openedRequestedId) return;
    const followUp = followUps.find((item) => item._id === requestedFollowUpId);
    if (followUp) {
      setViewingFollowUp(followUp);
      setOpenedRequestedId(requestedFollowUpId);
    } else {
      setNotice({ message: "That follow-up is not available in this workspace.", tone: "error" });
    }
    navigate("/follow-ups", { replace: true });
  }, [requestedFollowUpId, followUpsLoading, followUpsError, followUps, openedRequestedId]);

  const visibleFollowUps = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return followUps.filter((item) => {
      const overdue = isOverdue(item, now);
      if (statusFilter === "pending" && item.status !== "pending") return false;
      if (statusFilter === "completed" && item.status !== "completed") return false;
      if (statusFilter === "overdue" && !overdue) return false;
      if (clientFilter) {
        const linkedClientId = item.client?._id || dealById.get(item.deal?._id)?.client?._id;
        if (linkedClientId !== clientFilter) return false;
      }
      const days = daysUntil(item.dueDate, now);
      if (dueFilter === "overdue" && !overdue) return false;
      if (dueFilter === "today" && days !== 0) return false;
      if (dueFilter === "next7" && (days === null || days < 1 || days > 7)) return false;
      if (dueFilter === "later" && (days === null || days <= 7)) return false;
      if (normalized) {
        const target = targetInfo(item, dealById);
        const haystack = [item.title, item.notes, target.label, target.secondary].join(" ").toLowerCase();
        if (!haystack.includes(normalized)) return false;
      }
      return true;
    });
  }, [followUps, statusFilter, dueFilter, clientFilter, query, now, dealById]);

  const overdueRecords = visibleFollowUps.filter((item) => isOverdue(item, now));
  const completedRecords = visibleFollowUps.filter((item) => item.status === "completed");
  const pendingRecords = visibleFollowUps.filter((item) => item.status === "pending" && !isOverdue(item, now));
  const filtersActive = Boolean(statusFilter || dueFilter || clientFilter || query.trim());
  const hasTargets = clients.length > 0 || deals.length > 0;

  function logout() {
    signOut();
    navigate("/login", { replace: true });
  }

  function openCreate() {
    setEditingFollowUp(null);
    setViewingFollowUp(null);
    setFormError("");
    setDialogMode("create");
  }

  function openEdit(followUp) {
    setEditingFollowUp(followUp);
    setViewingFollowUp(null);
    setFormError("");
    setDialogMode("edit");
  }

  function closeForm() {
    if (isSubmitting) return;
    setDialogMode(null);
    setEditingFollowUp(null);
    setFormError("");
  }

  async function saveFollowUp(values) {
    setIsSubmitting(true);
    setFormError("");
    try {
      if (dialogMode === "edit" && editingFollowUp) {
        const result = await apiRequest(`/api/follow-ups/${encodeURIComponent(editingFollowUp._id)}`, { method: "PATCH", token, body: JSON.stringify(values) });
        setFollowUps((current) => current.map((item) => item._id === result.followUp._id ? result.followUp : item));
        setNotice({ message: "Follow-up updated.", tone: "success" });
        setViewingFollowUp(result.followUp);
      } else {
        const result = await apiRequest("/api/follow-ups", { method: "POST", token, body: JSON.stringify(values) });
        setFollowUps((current) => [result.followUp, ...current.filter((item) => item._id !== result.followUp._id)]);
        setNotice({ message: `${result.followUp.title} was added.`, tone: "success" });
      }
      setDialogMode(null);
      setEditingFollowUp(null);
    } catch (error) {
      setFormError(getFriendlyError(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function completeFollowUp(followUp) {
    if (!canWrite) return;
    setBusyFollowUpId(followUp._id);
    setNotice({ message: "", tone: "success" });
    try {
      const result = await apiRequest(`/api/follow-ups/${encodeURIComponent(followUp._id)}/complete`, { method: "PATCH", token, body: JSON.stringify({}) });
      setFollowUps((current) => current.map((item) => item._id === result.followUp._id ? result.followUp : item));
      setViewingFollowUp((current) => current?._id === result.followUp._id ? result.followUp : current);
      setNotice({ message: `${followUp.title} marked completed.`, tone: "success" });
    } catch (error) {
      setNotice({ message: getFriendlyError(error), tone: "error" });
    } finally {
      setBusyFollowUpId(null);
    }
  }

  async function deleteFollowUp(followUp) {
    if (!canDelete) return;
    if (!window.confirm(`Delete “${followUp.title}”? This cannot be undone.`)) return;
    setBusyFollowUpId(followUp._id);
    setViewingFollowUp(null);
    setNotice({ message: "", tone: "success" });
    try {
      await apiRequest(`/api/follow-ups/${encodeURIComponent(followUp._id)}`, { method: "DELETE", token });
      setFollowUps((current) => current.filter((item) => item._id !== followUp._id));
      setNotice({ message: `${followUp.title} was deleted.`, tone: "success" });
    } catch (error) {
      setNotice({ message: getFriendlyError(error), tone: "error" });
    } finally {
      setBusyFollowUpId(null);
    }
  }

  function clearFilters() {
    setStatusFilter("");
    setDueFilter("");
    setClientFilter("");
    setQuery("");
  }

  const title = "Follow-ups";

  return (
    <WorkspaceLayout user={user} pathname={pathname} title={title} onLogout={logout}>
      <Notice message={notice.message} tone={notice.tone} onDismiss={() => setNotice({ message: "", tone: "success" })} />
      <div className="follow-up-page-heading">
        <div><span className="page-overline">KEEP THINGS MOVING</span><h1>Follow-ups</h1><p>Know what needs attention and keep the next step from slipping.</p></div>
        {canWrite && <button className="primary-button follow-up-add-button" type="button" onClick={openCreate} disabled={!hasTargets && (clientsLoading || dealsLoading || (clientsError && dealsError))}><span aria-hidden="true">+</span> Add follow-up</button>}
      </div>

      {(clientsError || dealsError) && <div className="follow-up-source-warning" role="alert"><span>{[clientsError && `Clients: ${clientsError}`, dealsError && `Deals: ${dealsError}`].filter(Boolean).join(" · ")}</span>{clientsError && <button type="button" onClick={() => setClientsRetry((value) => value + 1)}>Retry clients</button>}{dealsError && <button type="button" onClick={() => setDealsRetry((value) => value + 1)}>Retry deals</button>}</div>}
      {!followUpsLoading && !followUpsError && <FollowUpSummary followUps={followUps} now={now} />}

      <div className="follow-up-toolbar">
        <label className="follow-up-search"><span aria-hidden="true">⌕</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search follow-ups" aria-label="Search follow-ups" /></label>
        <label className="follow-up-filter"><span>Status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option><option value="pending">Pending</option><option value="completed">Completed</option><option value="overdue">Overdue</option></select></label>
        <label className="follow-up-filter"><span>Due</span><select value={dueFilter} onChange={(event) => setDueFilter(event.target.value)}><option value="">Any date</option><option value="overdue">Overdue</option><option value="today">Due today</option><option value="next7">Next 7 days</option><option value="later">Later</option></select></label>
        <label className="follow-up-filter"><span>Client</span><select value={clientFilter} onChange={(event) => setClientFilter(event.target.value)} disabled={clientsLoading || Boolean(clientsError)}><option value="">All clients</option>{clients.map((client) => <option value={client._id} key={client._id}>{client.companyName}</option>)}</select></label>
        {filtersActive && <button className="clear-follow-up-filters" type="button" onClick={clearFilters}>Clear filters</button>}
        <span className="follow-up-result-count">{followUpsLoading ? "Loading follow-ups" : `${visibleFollowUps.length} ${visibleFollowUps.length === 1 ? "follow-up" : "follow-ups"}`}</span>
      </div>

      {followUpsError ? (
        <div className="follow-up-error-state" role="alert"><span className="follow-up-empty-icon" aria-hidden="true">!</span><h2>Follow-ups couldn’t be loaded</h2><p>{followUpsError}</p><button className="secondary-button" type="button" onClick={() => setFollowUpsRetry((value) => value + 1)}>Try again</button></div>
      ) : followUpsLoading ? (
        <div className="follow-up-loading" role="status" aria-label="Loading follow-ups">{[1, 2, 3].map((item) => <span key={item} />)}</div>
      ) : followUps.length === 0 || visibleFollowUps.length === 0 ? (
        <EmptyFollowUps hasTargets={hasTargets} onCreate={openCreate} filtersActive={followUps.length > 0 || filtersActive} onClear={clearFilters} />
      ) : (
        <div className="follow-up-sections">
          <FollowUpSection title="Overdue" records={overdueRecords} overdue emptyMessage="No overdue follow-ups. You’re up to date." dealById={dealById} now={now} canWrite={canWrite} canDelete={canDelete} busyFollowUpId={busyFollowUpId} onView={setViewingFollowUp} onEdit={openEdit} onComplete={completeFollowUp} onDelete={deleteFollowUp} />
          <FollowUpSection title="Pending" records={pendingRecords} emptyMessage="No pending follow-ups due ahead." dealById={dealById} now={now} canWrite={canWrite} canDelete={canDelete} busyFollowUpId={busyFollowUpId} onView={setViewingFollowUp} onEdit={openEdit} onComplete={completeFollowUp} onDelete={deleteFollowUp} />
          <FollowUpSection title="Completed" records={completedRecords} emptyMessage="Completed follow-ups will appear here." dealById={dealById} now={now} canWrite={canWrite} canDelete={canDelete} busyFollowUpId={busyFollowUpId} onView={setViewingFollowUp} onEdit={openEdit} onComplete={completeFollowUp} onDelete={deleteFollowUp} />
        </div>
      )}

      {dialogMode && (
        <RecordDialog title={dialogMode === "create" ? "Add a follow-up" : "Edit follow-up"} description="Keep a client or deal next step clear and on schedule." onClose={closeForm}>
          <FollowUpForm
            key={`${dialogMode}-${editingFollowUp?._id || "new"}`}
            initialFollowUp={editingFollowUp}
            clients={clients}
            deals={deals}
            employees={assignmentEmployees}
            currentUserId={user?.id || ""}
            canAssignEmployees={canAssignEmployees}
            isManager={user?.role === "manager"}
            clientsLoading={clientsLoading}
            dealsLoading={dealsLoading}
            clientsError={clientsError}
            dealsError={dealsError}
            isSubmitting={isSubmitting}
            formError={formError}
            onRetryClients={() => setClientsRetry((value) => value + 1)}
            onRetryDeals={() => setDealsRetry((value) => value + 1)}
            onCancel={closeForm}
            onSubmit={saveFollowUp}
          />
        </RecordDialog>
      )}

      {viewingFollowUp && (
        <RecordDialog title={viewingFollowUp.title} description="Follow-up reminder details." onClose={() => setViewingFollowUp(null)}>
          <FollowUpDetail followUp={viewingFollowUp} target={targetInfo(viewingFollowUp, dealById)} canWrite={canWrite} canDelete={canDelete} onEdit={openEdit} onDelete={deleteFollowUp} />
        </RecordDialog>
      )}
    </WorkspaceLayout>
  );
}
