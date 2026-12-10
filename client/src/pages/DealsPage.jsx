import { useEffect, useMemo, useState } from "react";
import AppLink from "../components/AppLink.jsx";
import DealForm, { DEAL_STAGES } from "../components/DealForm.jsx";
import FollowUpMessageGenerator from "../components/FollowUpMessageGenerator.jsx";
import RecordDialog from "../components/RecordDialog.jsx";
import WorkspaceLayout from "../components/WorkspaceLayout.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest, getFriendlyError } from "../lib/api.js";
import { navigate, usePathname, useSearch } from "../lib/navigation.js";

const CLOSED_STAGES = new Set(["won", "lost"]);
const VALUE_FORMAT = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

function formatValue(value) {
  return VALUE_FORMAT.format(Number(value) || 0);
}

function formatDate(value) {
  if (!value) return "Date not set";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date not set";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function stageLabel(stage) {
  return String(stage || "")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function clientIdOf(deal) {
  return typeof deal?.client === "object" ? deal.client?._id : deal?.client;
}

function assignedNames(record) {
  return Array.isArray(record?.assignedEmployees)
    ? record.assignedEmployees.map((employee) => employee?.name).filter(Boolean).join(", ")
    : "";
}

function Notice({ message, tone = "success", onDismiss }) {
  if (!message) return null;
  return (
    <div className={`deals-notice deals-notice-${tone}`} role={tone === "error" ? "alert" : "status"}>
      <span aria-hidden="true">{tone === "error" ? "!" : "✓"}</span>
      <p>{message}</p>
      <button type="button" onClick={onDismiss} aria-label="Dismiss message">×</button>
    </div>
  );
}

function DealSummary({ deals }) {
  const activeDeals = deals.filter((deal) => !CLOSED_STAGES.has(deal.status));
  const activeValue = activeDeals.reduce((sum, deal) => sum + (Number(deal.dealValue) || 0), 0);

  return (
    <section className="deal-overview" aria-label="Workspace pipeline summary">
      <article className="deal-value-summary">
        <span className="deal-summary-icon" aria-hidden="true">AV</span>
        <div><span className="deal-summary-label">ACTIVE DEAL VALUE</span><strong>{formatValue(activeValue)}</strong><small>{activeDeals.length} open {activeDeals.length === 1 ? "deal" : "deals"} · deals in your access scope</small></div>
      </article>
      <div className="deal-stage-summary">
        {DEAL_STAGES.map((stage) => {
          const count = deals.filter((deal) => deal.status === stage).length;
          return <div className={`stage-summary-chip stage-chip-${stage.replace(/\s+/g, "-")}`} key={stage}><span>{stageLabel(stage)}</span><strong>{count}</strong></div>;
        })}
      </div>
    </section>
  );
}

function DealCard({ deal, canWrite, canDelete, clients, moving, deleting, onMove, onView, onEdit, onDelete, onDragStart, onDrop }) {
  const currentClientId = clientIdOf(deal);
  const clientName = deal.client?.companyName || clients.find((client) => client._id === currentClientId)?.companyName || "Client unavailable";

  return (
    <article
      className="deal-card"
      draggable={canWrite}
      onDragStart={(event) => onDragStart(event, deal)}
      onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }}
      onDrop={(event) => { event.preventDefault(); event.stopPropagation(); onDrop(event, deal.status); }}
    >
      <div className="deal-card-topline"><span className="deal-client-tag">{clientName}</span><button className="deal-title-button" type="button" onClick={() => onView(deal)} aria-label={`View ${deal.title}`}>View</button></div>
      <h3>{deal.title}</h3>
      <div className="deal-card-value"><span>DEAL VALUE</span><strong>{formatValue(deal.dealValue)}</strong></div>
      <div className="deal-card-date"><span aria-hidden="true">◷</span><span>Expected close</span><time dateTime={deal.expectedClosingDate}>{formatDate(deal.expectedClosingDate)}</time></div>
      <div className="deal-card-actions">
        {canWrite && (
          <label className="deal-move-select">
            <span className="sr-only">Move {deal.title} to stage</span>
            <select value={deal.status} onChange={(event) => onMove(deal, event.target.value)} disabled={moving} aria-label={`Move ${deal.title} to another stage`}>
              {DEAL_STAGES.map((stage) => <option key={stage} value={stage}>{stageLabel(stage)}</option>)}
            </select>
            {moving && <span className="mini-spinner" aria-hidden="true" />}
          </label>
        )}
        {canWrite && <button className="deal-card-action" type="button" onClick={() => onEdit(deal)}>Edit</button>}
        {canDelete && <button className="deal-card-action deal-delete-action" type="button" onClick={() => onDelete(deal)} disabled={deleting}>{deleting ? "Deleting…" : "Delete"}</button>}
      </div>
    </article>
  );
}

function StageColumn({ stage, deals, clients, canWrite, canDelete, movingDealId, deletingDealId, onMove, onView, onEdit, onDelete, onDragStart, onDrop }) {
  const orderedDeals = [...deals].sort((left, right) => new Date(left.expectedClosingDate) - new Date(right.expectedClosingDate));
  return (
    <section
      className={`kanban-column kanban-${stage.replace(/\s+/g, "-")}`}
      aria-labelledby={`stage-title-${stage.replace(/\s+/g, "-")}`}
      onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }}
      onDrop={(event) => { event.preventDefault(); onDrop(event, stage); }}
    >
      <header className="kanban-column-heading">
        <span className="stage-indicator" aria-hidden="true" />
        <h2 id={`stage-title-${stage.replace(/\s+/g, "-")}`}>{stageLabel(stage)}</h2>
        <span className="kanban-count">{deals.length}</span>
      </header>
      <div className="kanban-column-body">
        {orderedDeals.length === 0 ? <p className="kanban-column-empty">No deals</p> : orderedDeals.map((deal) => (
          <DealCard
            key={deal._id}
            deal={deal}
            canWrite={canWrite}
            canDelete={canDelete}
            clients={clients}
            moving={movingDealId === deal._id}
            deleting={deletingDealId === deal._id}
            onMove={onMove}
            onView={onView}
            onEdit={onEdit}
            onDelete={onDelete}
            onDragStart={onDragStart}
            onDrop={onDrop}
          />
        ))}
      </div>
    </section>
  );
}

function DealDetails({ deal, token, onEdit, canWrite, canDelete, deleting, onDelete }) {
  const clientName = deal.client?.companyName || "Client unavailable";
  return (
    <div className="deal-detail-content">
      <div className="deal-detail-stage"><span className={`deal-stage-dot stage-dot-${deal.status?.replace(/\s+/g, "-")}`} />{stageLabel(deal.status)}</div>
      <dl className="deal-detail-list">
        <div><dt>Client</dt><dd>{clientName}</dd></div>
        <div><dt>Deal value</dt><dd>{formatValue(deal.dealValue)}</dd></div>
        <div><dt>Expected closing date</dt><dd>{formatDate(deal.expectedClosingDate)}</dd></div>
        <div><dt>Current stage</dt><dd>{stageLabel(deal.status)}</dd></div>
        <div><dt>Assigned employees</dt><dd>{assignedNames(deal) || "Unassigned"}</dd></div>
      </dl>
      <FollowUpMessageGenerator key={`deal-${deal._id}`} token={token} targetType="deal" targetId={deal._id} targetName={deal.title} />
      <div className="record-form-actions">
        {canDelete && <button className="secondary-button danger-outline" type="button" onClick={() => onDelete(deal)} disabled={deleting}>{deleting ? "Deleting…" : "Delete deal"}</button>}
        {canWrite && <button className="primary-button" type="button" onClick={() => onEdit(deal)}>Edit deal</button>}
      </div>
    </div>
  );
}

function EmptyDeals({ hasFilters, hasClients, clientsLoading, clientsError, onAdd, onClear, onRetryClients }) {
  const heading = hasFilters
    ? "No deals match these filters"
    : clientsError
      ? "Client list unavailable"
      : clientsLoading
        ? "Checking your clients"
        : hasClients
          ? "Your pipeline is ready"
          : "Add a client before creating deals";
  const description = hasFilters
    ? "Try changing the search or filters to see more of your pipeline."
    : clientsError
      ? "Retry the client list before creating a deal that can be assigned to your workspace."
      : clientsLoading
        ? "Client options are loading for your workspace."
        : hasClients
          ? "Add your first deal to start tracking opportunities by stage."
          : "Every deal needs a client. Add a client first, then come back to create a deal.";
  return (
    <div className="deals-empty-state">
      <span className="deals-empty-mark" aria-hidden="true">DL</span>
      <h2>{heading}</h2>
      <p>{description}</p>
      {hasFilters ? (
        <button className="secondary-button" type="button" onClick={onClear}>Clear filters</button>
      ) : clientsError ? (
        <button className="secondary-button" type="button" onClick={onRetryClients}>Retry client list</button>
      ) : clientsLoading ? (
        <span className="spinner spinner-dark" aria-label="Loading clients" />
      ) : hasClients ? (
        <button className="primary-button" type="button" onClick={onAdd}><span aria-hidden="true">+</span> Add your first deal</button>
      ) : (
        <AppLink className="deals-empty-link" href="/clients">Go to clients <span aria-hidden="true">→</span></AppLink>
      )}
    </div>
  );
}

function BoardSkeleton() {
  return <div className="kanban-skeleton" role="status" aria-label="Loading deals">{[1, 2, 3, 4].map((item) => <span key={item} />)}</div>;
}

export default function DealsPage() {
  const { token, user, signOut } = useAuth();
  const pathname = usePathname();
  const search = useSearch();
  const [deals, setDeals] = useState([]);
  const [clients, setClients] = useState([]);
  const [assignmentEmployees, setAssignmentEmployees] = useState([]);
  const [dealsLoading, setDealsLoading] = useState(true);
  const [clientsLoading, setClientsLoading] = useState(true);
  const [dealsError, setDealsError] = useState("");
  const [clientsError, setClientsError] = useState("");
  const [query, setQuery] = useState("");
  const [clientFilter, setClientFilter] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [dialogMode, setDialogMode] = useState(null);
  const [editingDeal, setEditingDeal] = useState(null);
  const [viewingDeal, setViewingDeal] = useState(null);
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [movingDealId, setMovingDealId] = useState(null);
  const [deletingDealId, setDeletingDealId] = useState(null);
  const [notice, setNotice] = useState({ message: "", tone: "success" });
  const [dealsRetry, setDealsRetry] = useState(0);
  const [clientsRetry, setClientsRetry] = useState(0);
  const [openedRequestedDealId, setOpenedRequestedDealId] = useState("");
  const canWrite = ["admin", "manager", "sales"].includes(user?.role);
  const canDelete = ["admin", "manager"].includes(user?.role);
  const canAssignEmployees = ["admin", "manager"].includes(user?.role);

  useEffect(() => {
    if (!token) return undefined;
    let current = true;
    const controller = new AbortController();
    setDealsLoading(true);
    setDealsError("");
    apiRequest("/api/deals", { token, signal: controller.signal })
      .then((result) => {
        if (current) setDeals(Array.isArray(result?.deals) ? result.deals : []);
      })
      .catch((error) => { if (current) setDealsError(getFriendlyError(error)); })
      .finally(() => { if (current) setDealsLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [token, dealsRetry]);

  useEffect(() => {
    if (!token) return undefined;
    let current = true;
    const controller = new AbortController();
    setClientsLoading(true);
    setClientsError("");
    apiRequest("/api/clients", { token, signal: controller.signal })
      .then((result) => {
        if (current) setClients(Array.isArray(result?.clients) ? result.clients : []);
      })
      .catch((error) => { if (current) setClientsError(getFriendlyError(error)); })
      .finally(() => { if (current) setClientsLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [token, clientsRetry]);

  useEffect(() => {
    if (!token || !canAssignEmployees) return undefined;
    let current = true;
    const controller = new AbortController();
    apiRequest("/api/teams/assignable-employees", { token, signal: controller.signal })
      .then((result) => { if (current) setAssignmentEmployees(Array.isArray(result?.employees) ? result.employees : []); })
      .catch(() => { if (current) setAssignmentEmployees([]); });
    return () => { current = false; controller.abort(); };
  }, [token, canAssignEmployees]);

  const visibleDeals = useMemo(() => {
    const search = query.trim().toLowerCase();
    return deals.filter((deal) => {
      if (clientFilter && clientIdOf(deal) !== clientFilter) return false;
      if (stageFilter && deal.status !== stageFilter) return false;
      if (search && !String(deal.title || "").toLowerCase().includes(search)) return false;
      return true;
    });
  }, [deals, query, clientFilter, stageFilter]);

  const requestedDealId = new URLSearchParams(search).get("dealId");

  useEffect(() => {
    if (!requestedDealId || dealsLoading || dealsError || requestedDealId === openedRequestedDealId) return;
    const deal = deals.find((item) => item._id === requestedDealId);
    if (deal) {
      setViewingDeal(deal);
      setOpenedRequestedDealId(requestedDealId);
    } else {
      setNotice({ message: "That deal is not available in this workspace.", tone: "error" });
    }
    navigate("/deals", { replace: true });
  }, [requestedDealId, deals, dealsLoading, dealsError, openedRequestedDealId]);

  function logout() {
    signOut();
    navigate("/login", { replace: true });
  }

  function clearNotice() {
    setNotice({ message: "", tone: "success" });
  }

  function openCreate() {
    setFormError("");
    setEditingDeal(null);
    setDialogMode("create");
  }

  function openEdit(deal) {
    setFormError("");
    setViewingDeal(null);
    setEditingDeal(deal);
    setDialogMode("edit");
  }

  function closeForm() {
    if (isSubmitting) return;
    setDialogMode(null);
    setEditingDeal(null);
    setFormError("");
  }

  async function saveDeal(values) {
    setIsSubmitting(true);
    setFormError("");
    try {
      if (dialogMode === "edit" && editingDeal) {
        const result = await apiRequest(`/api/deals/${encodeURIComponent(editingDeal._id)}`, {
          method: "PATCH", token, body: JSON.stringify(values),
        });
        setDeals((current) => current.map((deal) => deal._id === result.deal._id ? result.deal : deal));
        setNotice({ message: "Deal details updated.", tone: "success" });
      } else {
        const result = await apiRequest("/api/deals", { method: "POST", token, body: JSON.stringify(values) });
        setDeals((current) => [result.deal, ...current.filter((deal) => deal._id !== result.deal._id)]);
        setNotice({ message: `${result.deal.title} was added to the pipeline.`, tone: "success" });
      }
      setDialogMode(null);
      setEditingDeal(null);
      setViewingDeal(null);
    } catch (error) {
      setFormError(getFriendlyError(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function moveDeal(deal, status) {
    if (!canWrite || status === deal.status || movingDealId) return;
    setMovingDealId(deal._id);
    clearNotice();
    try {
      const result = await apiRequest(`/api/deals/${encodeURIComponent(deal._id)}`, {
        method: "PATCH", token, body: JSON.stringify({ status }),
      });
      setDeals((current) => current.map((item) => item._id === deal._id ? result.deal : item));
      setViewingDeal((current) => current?._id === deal._id ? result.deal : current);
      setNotice({ message: `${deal.title} moved to ${stageLabel(status)}.`, tone: "success" });
    } catch (error) {
      setNotice({ message: getFriendlyError(error), tone: "error" });
    } finally {
      setMovingDealId(null);
    }
  }

  async function deleteDeal(deal) {
    if (!canDelete) return;
    const confirmed = window.confirm(`Delete “${deal.title}”? Any follow-ups linked to this deal will also be deleted. This cannot be undone.`);
    if (!confirmed) return;
    setDeletingDealId(deal._id);
    setViewingDeal(null);
    clearNotice();
    try {
      await apiRequest(`/api/deals/${encodeURIComponent(deal._id)}`, { method: "DELETE", token });
      setDeals((current) => current.filter((item) => item._id !== deal._id));
      setViewingDeal(null);
      setNotice({ message: `${deal.title} and its linked follow-ups were deleted.`, tone: "success" });
    } catch (error) {
      setNotice({ message: getFriendlyError(error), tone: "error" });
    } finally {
      setDeletingDealId(null);
    }
  }

  function handleDragStart(event, deal) {
    if (!canWrite) return;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", deal._id);
  }

  function handleDrop(event, stage) {
    const dealId = event.dataTransfer.getData("text/plain");
    const deal = deals.find((item) => item._id === dealId);
    if (deal) moveDeal(deal, stage);
  }

  function clearFilters() {
    setQuery("");
    setClientFilter("");
    setStageFilter("");
  }

  const noFilters = !query.trim() && !clientFilter && !stageFilter;
  const title = "Deals";

  return (
    <WorkspaceLayout user={user} pathname={pathname} title={title} onLogout={logout}>
      <Notice message={notice.message} tone={notice.tone} onDismiss={clearNotice} />
      <div className="deals-page-heading">
        <div><span className="page-overline">SALES OVERVIEW</span><h1>Deals</h1><p>Move opportunities forward and keep your pipeline in view.</p></div>
        {canWrite && <button className="primary-button deals-add-button" type="button" onClick={openCreate} disabled={clientsLoading || Boolean(clientsError) || clients.length === 0}><span aria-hidden="true">+</span> Add deal</button>}
      </div>

      {clientsError && <div className="deal-client-warning" role="alert"><span>{clientsError}</span><button type="button" onClick={() => setClientsRetry((value) => value + 1)}>Retry clients</button></div>}
      {!clientsError && !clientsLoading && clients.length === 0 && deals.length > 0 && <div className="deal-client-warning" role="status">Client records could not be found for new deals. <AppLink href="/clients">Open clients</AppLink></div>}

      {!dealsLoading && !dealsError && <DealSummary deals={deals} />}

      <div className="deals-toolbar">
        <label className="deal-search"><span aria-hidden="true">⌕</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search deal titles" aria-label="Search deal titles" /></label>
        <label className="deal-filter"><span>Client</span><select value={clientFilter} onChange={(event) => setClientFilter(event.target.value)} disabled={clientsLoading || Boolean(clientsError)}><option value="">All clients</option>{clients.map((client) => <option key={client._id} value={client._id}>{client.companyName}</option>)}</select></label>
        <label className="deal-filter"><span>Stage</span><select value={stageFilter} onChange={(event) => setStageFilter(event.target.value)}><option value="">All stages</option>{DEAL_STAGES.map((stage) => <option key={stage} value={stage}>{stageLabel(stage)}</option>)}</select></label>
        {!noFilters && <button className="clear-deal-filters" type="button" onClick={clearFilters}>Clear filters</button>}
        <span className="deals-result-count">{dealsLoading ? "Loading deals" : `${visibleDeals.length} ${visibleDeals.length === 1 ? "deal" : "deals"}`}</span>
      </div>

      {dealsError ? (
        <div className="deals-error-state" role="alert"><span className="deals-empty-mark" aria-hidden="true">!</span><h2>Deals couldn’t be loaded</h2><p>{dealsError}</p><button className="secondary-button" type="button" onClick={() => setDealsRetry((value) => value + 1)}>Try again</button></div>
      ) : dealsLoading ? (
        <BoardSkeleton />
      ) : deals.length === 0 || visibleDeals.length === 0 ? (
        <EmptyDeals
          hasFilters={deals.length > 0 || !noFilters}
          hasClients={clients.length > 0}
          clientsLoading={clientsLoading}
          clientsError={clientsError}
          onAdd={openCreate}
          onClear={clearFilters}
          onRetryClients={() => setClientsRetry((value) => value + 1)}
        />
      ) : (
        <div className="kanban-board" aria-label="Deal pipeline by stage">
          {DEAL_STAGES.map((stage) => (
            <StageColumn
              key={stage}
              stage={stage}
              deals={visibleDeals.filter((deal) => deal.status === stage)}
              clients={clients}
              canWrite={canWrite}
              canDelete={canDelete}
              movingDealId={movingDealId}
              deletingDealId={deletingDealId}
              onMove={moveDeal}
              onView={setViewingDeal}
              onEdit={openEdit}
              onDelete={deleteDeal}
              onDragStart={handleDragStart}
              onDrop={handleDrop}
            />
          ))}
        </div>
      )}

      {dialogMode && (
        <RecordDialog
          title={dialogMode === "create" ? "Add a deal" : "Edit deal"}
          description="Track a client opportunity as it moves through your pipeline."
          onClose={closeForm}
        >
          <DealForm
            key={`${dialogMode}-${editingDeal?._id || "new"}`}
            initialDeal={editingDeal}
            clients={clients}
            employees={assignmentEmployees}
            currentUserId={user?.id || ""}
            canAssignEmployees={canAssignEmployees}
            isManager={user?.role === "manager"}
            initialClientId={clientFilter}
            isSubmitting={isSubmitting}
            formError={formError}
            clientError={clientsError}
            onRetryClients={() => setClientsRetry((value) => value + 1)}
            onCancel={closeForm}
            onSubmit={saveDeal}
          />
        </RecordDialog>
      )}

      {viewingDeal && (
        <RecordDialog
          title={viewingDeal.title}
          description="Deal details from your workspace pipeline."
          onClose={() => setViewingDeal(null)}
        >
          <DealDetails deal={viewingDeal} token={token} canWrite={canWrite} canDelete={canDelete} deleting={deletingDealId === viewingDeal._id} onEdit={openEdit} onDelete={deleteDeal} />
        </RecordDialog>
      )}
    </WorkspaceLayout>
  );
}
