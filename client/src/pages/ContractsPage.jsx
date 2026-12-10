import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AppLink from "../components/AppLink.jsx";
import ContractForm from "../components/ContractForm.jsx";
import RecordDialog from "../components/RecordDialog.jsx";
import WorkspaceLayout from "../components/WorkspaceLayout.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest, getFriendlyError } from "../lib/api.js";
import { navigate, usePathname, useSearch } from "../lib/navigation.js";

const RENEWAL_WINDOW_DAYS = 30;
const VALUE_FORMAT = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const STATUS_LABELS = { active: "Active", renewed: "Renewed", expired: "Expired", cancelled: "Cancelled" };

function dateDayNumber(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / 86_400_000);
}

function daysUntil(value, now) {
  const day = dateDayNumber(value);
  const today = dateDayNumber(now);
  return day === null || today === null ? null : day - today;
}

function formatDate(value, options = { month: "short", day: "numeric", year: "numeric" }) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, options).format(date);
}

function formatValue(value) {
  return VALUE_FORMAT.format(Number(value) || 0);
}

function clientIdOf(contract) {
  return typeof contract?.client === "object" ? contract.client?._id : contract?.client;
}

function isDateExpired(contract, now) {
  return contract.status === "active" && (daysUntil(contract.endDate, now) ?? 0) < 0;
}

function isExpired(contract, now) {
  return contract.status === "expired" || isDateExpired(contract, now);
}

function displayStatus(contract, now) {
  return isExpired(contract, now) ? "expired" : contract.status;
}

function renewalLabel(contract, now) {
  const days = daysUntil(contract.renewalDate, now);
  if (days === null) return "Renewal date unavailable";
  if (days < 0) return `Renewal date passed ${Math.abs(days)} ${Math.abs(days) === 1 ? "day" : "days"} ago`;
  if (days === 0) return "Renewal today";
  if (days <= RENEWAL_WINDOW_DAYS) return `Renews in ${days} ${days === 1 ? "day" : "days"}`;
  return `Renews ${formatDate(contract.renewalDate)}`;
}

function Notice({ message, tone = "success", onDismiss }) {
  if (!message) return null;
  return (
    <div className={`contracts-notice contracts-notice-${tone}`} role={tone === "error" ? "alert" : "status"}>
      <span aria-hidden="true">{tone === "error" ? "!" : "✓"}</span><p>{message}</p>
      <button type="button" onClick={onDismiss} aria-label="Dismiss message">×</button>
    </div>
  );
}

function ContractSummary({ contracts, renewalIds, now }) {
  const active = contracts.filter((contract) => contract.status === "active" && !isDateExpired(contract, now)).length;
  const expired = contracts.filter((contract) => isExpired(contract, now)).length;
  const totalValue = contracts.reduce((sum, contract) => sum + (Number(contract.value) || 0), 0);
  const cards = [
    { label: "Active contracts", value: active, code: "AC", tone: "tone-green" },
    { label: "Upcoming renewals", value: renewalIds.size, code: "RN", tone: "tone-blue" },
    { label: "Expired contracts", value: expired, code: "EX", tone: "tone-rose" },
    { label: "Total contract value", value: formatValue(totalValue), code: "CV", tone: "tone-gold" },
  ];
  return (
    <section className="contract-summary" aria-label="Contract summary">
      {cards.map((card) => <article className="contract-summary-card" key={card.label}><span className={`contract-summary-icon ${card.tone}`} aria-hidden="true">{card.code}</span><div><span>{card.label}</span><strong>{card.value}</strong></div></article>)}
    </section>
  );
}

function ContractHighlight({ title, eyebrow, records, emptyMessage, type, now, onView, onShowAll }) {
  return (
    <section className={`contract-highlight contract-highlight-${type}`}>
      <header className="contract-highlight-heading"><div><span className="panel-eyebrow">{eyebrow}</span><h2>{title}</h2></div><span className="contract-highlight-count">{records.length}</span></header>
      {records.length === 0 ? <p className="contract-highlight-empty">{emptyMessage}</p> : (
        <div className="contract-highlight-list">
          {records.slice(0, 4).map((contract) => (
            <button className="contract-highlight-row" type="button" key={contract._id} onClick={() => onView(contract._id)}>
              <span className="contract-highlight-copy"><strong>{contract.contractName}</strong><small>{contract.client?.companyName || "Client unavailable"}</small></span>
              <span className="contract-highlight-date">{type === "renewal" ? renewalLabel(contract, now) : `End date ${formatDate(contract.endDate)}`}</span>
              <span className="contract-highlight-arrow" aria-hidden="true">→</span>
            </button>
          ))}
        </div>
      )}
      {records.length > 4 && <button className="contract-highlight-more" type="button" onClick={onShowAll}>Show all {records.length} {type === "renewal" ? "renewals" : "expired contracts"} <span aria-hidden="true">→</span></button>}
    </section>
  );
}

function ContractCard({ contract, now, isUpcoming, canManage, canDelete, deleting, onView, onEdit, onDelete }) {
  const status = displayStatus(contract, now);
  const dateExpired = isDateExpired(contract, now);
  return (
    <article className={`contract-card${status === "expired" ? " contract-card-expired" : ""}${isUpcoming ? " contract-card-upcoming" : ""}`}>
      <div className="contract-card-heading">
        <div className="contract-card-title-wrap"><button className="contract-card-title" type="button" onClick={() => onView(contract._id)}>{contract.contractName}</button><AppLink href={contract.client?._id ? `/clients/${encodeURIComponent(contract.client._id)}` : "/clients"} className="contract-card-client">{contract.client?.companyName || "Client unavailable"}</AppLink></div>
        <span className={`contract-status contract-status-${status}`}>{dateExpired ? "Expired · end date passed" : STATUS_LABELS[status] || status}</span>
      </div>
      {isUpcoming && <div className="contract-renewal-callout"><span aria-hidden="true">◷</span>{renewalLabel(contract, now)} <time dateTime={contract.renewalDate}>· {formatDate(contract.renewalDate)}</time></div>}
      <dl className="contract-card-details">
        <div><dt>Contract value</dt><dd>{formatValue(contract.value)}</dd></div>
        <div><dt>Start date</dt><dd>{formatDate(contract.startDate)}</dd></div>
        <div><dt>End date</dt><dd>{formatDate(contract.endDate)}</dd></div>
        <div><dt>Renewal date</dt><dd>{formatDate(contract.renewalDate)}</dd></div>
      </dl>
      <div className="contract-card-actions">
        <button className="contract-action" type="button" onClick={() => onView(contract._id)}>View</button>
        {canManage && <button className="contract-action" type="button" onClick={() => onEdit(contract)}>Edit</button>}
        {canDelete && <button className="contract-action contract-delete-action" type="button" onClick={() => onDelete(contract)} disabled={deleting}>{deleting ? "Deleting…" : "Delete"}</button>}
      </div>
    </article>
  );
}

function ContractDetails({ contract, now, canManage, canDelete, deleting, onEdit, onDelete }) {
  const status = displayStatus(contract, now);
  const clientId = clientIdOf(contract);
  return (
    <div className="contract-detail-content">
      <div className="contract-detail-status-row"><span className={`contract-status contract-status-${status}`}>{isDateExpired(contract, now) ? "Expired · end date passed" : STATUS_LABELS[status] || status}</span><span className="contract-renewal-label">{renewalLabel(contract, now)}</span></div>
      <dl className="contract-detail-list">
        <div><dt>Client</dt><dd>{clientId ? <AppLink href={`/clients/${encodeURIComponent(clientId)}`}>{contract.client?.companyName || "Open client"}</AppLink> : contract.client?.companyName || "Client unavailable"}</dd></div>
        <div><dt>Contract value</dt><dd>{formatValue(contract.value)}</dd></div>
        <div><dt>Start date</dt><dd>{formatDate(contract.startDate, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</dd></div>
        <div><dt>End date</dt><dd>{formatDate(contract.endDate, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</dd></div>
        <div><dt>Renewal date</dt><dd>{formatDate(contract.renewalDate, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</dd></div>
        <div><dt>Recorded status</dt><dd>{STATUS_LABELS[contract.status] || contract.status}</dd></div>
      </dl>
      <div className="record-form-actions">
        {canDelete && <button className="secondary-button danger-outline" type="button" onClick={() => onDelete(contract)} disabled={deleting}>{deleting ? "Deleting…" : "Delete contract"}</button>}
        {canManage && <button className="primary-button" type="button" onClick={() => onEdit(contract)}>Edit contract</button>}
      </div>
    </div>
  );
}

function EmptyContracts({ hasFilters, hasClients, clientsLoading, onCreate, onClear }) {
  const title = hasFilters ? "No contracts match these filters" : clientsLoading ? "Loading your clients" : hasClients ? "Your contract list is ready" : "Add a client before creating contracts";
  const description = hasFilters ? "Try changing the search or filters to see other contracts." : hasClients ? "Add your first contract to keep terms and renewal dates together." : clientsLoading ? "Client options are loading for this workspace." : "Each contract must belong to one of your workspace clients.";
  return (
    <div className="contracts-empty-state"><span className="contracts-empty-mark" aria-hidden="true">CT</span><h2>{title}</h2><p>{description}</p>
      {hasFilters ? <button className="secondary-button" type="button" onClick={onClear}>Clear filters</button> : clientsLoading ? <span className="spinner spinner-dark" aria-label="Loading clients" /> : hasClients ? <button className="primary-button" type="button" onClick={onCreate}>Add your first contract</button> : <AppLink className="contracts-empty-link" href="/clients">Open clients <span aria-hidden="true">→</span></AppLink>}
    </div>
  );
}

function ContractSkeleton() {
  return <div className="contract-list-skeleton" role="status" aria-label="Loading contracts">{[1, 2, 3, 4].map((item) => <span key={item} />)}</div>;
}

export default function ContractsPage() {
  const { token, user, signOut } = useAuth();
  const pathname = usePathname();
  const search = useSearch();
  const [contracts, setContracts] = useState([]);
  const [clients, setClients] = useState([]);
  const [renewals, setRenewals] = useState([]);
  const [contractsLoading, setContractsLoading] = useState(true);
  const [clientsLoading, setClientsLoading] = useState(true);
  const [renewalsLoading, setRenewalsLoading] = useState(true);
  const [contractsError, setContractsError] = useState("");
  const [clientsError, setClientsError] = useState("");
  const [renewalsError, setRenewalsError] = useState("");
  const [query, setQuery] = useState("");
  const [clientFilter, setClientFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [renewalFilter, setRenewalFilter] = useState("");
  const [dialogMode, setDialogMode] = useState(null);
  const [editingContract, setEditingContract] = useState(null);
  const [viewingContract, setViewingContract] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [formError, setFormError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingContractId, setDeletingContractId] = useState(null);
  const [notice, setNotice] = useState({ message: "", tone: "success" });
  const [contractsRetry, setContractsRetry] = useState(0);
  const [clientsRetry, setClientsRetry] = useState(0);
  const [renewalsRetry, setRenewalsRetry] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const openedRequestedId = useRef("");
  const canManage = ["admin", "manager"].includes(user?.role);
  const canDelete = ["admin", "manager"].includes(user?.role);
  const requestedContractId = new URLSearchParams(search).get("contractId");

  useEffect(() => {
    if (!token) return undefined;
    let current = true;
    const controller = new AbortController();
    setContractsLoading(true);
    setContractsError("");
    apiRequest("/api/contracts", { token, signal: controller.signal })
      .then((result) => { if (current) setContracts(Array.isArray(result?.contracts) ? result.contracts : []); })
      .catch((error) => { if (current) setContractsError(getFriendlyError(error)); })
      .finally(() => { if (current) setContractsLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [token, contractsRetry]);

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
    setRenewalsLoading(true);
    setRenewalsError("");
    apiRequest(`/api/contracts/upcoming-renewals?days=${RENEWAL_WINDOW_DAYS}`, { token, signal: controller.signal })
      .then((result) => { if (current) setRenewals(Array.isArray(result?.renewals) ? result.renewals : []); })
      .catch((error) => { if (current) setRenewalsError(getFriendlyError(error)); })
      .finally(() => { if (current) setRenewalsLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [token, renewalsRetry, contractsRetry]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const renewalIds = useMemo(() => new Set(renewals.map((contract) => contract._id)), [renewals]);
  const renewalContracts = useMemo(() => {
    if (!renewalsError) return renewals;
    return contracts.filter((contract) => contract.status === "active" && (daysUntil(contract.renewalDate, now) ?? -1) >= 0 && (daysUntil(contract.renewalDate, now) ?? Infinity) <= RENEWAL_WINDOW_DAYS);
  }, [renewals, renewalsError, contracts, now]);
  const expiredContracts = useMemo(() => contracts.filter((contract) => isExpired(contract, now)), [contracts, now]);
  const renewalDisplayIds = useMemo(() => new Set(renewalContracts.map((contract) => contract._id)), [renewalContracts]);

  const visibleContracts = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return contracts.filter((contract) => {
      const effectiveStatus = displayStatus(contract, now);
      if (clientFilter && clientIdOf(contract) !== clientFilter) return false;
      if (statusFilter && effectiveStatus !== statusFilter) return false;
      const days = daysUntil(contract.renewalDate, now);
      if (renewalFilter === "overdue" && (days === null || days >= 0)) return false;
      if (renewalFilter === "next30" && (!renewalIds.has(contract._id) && !renewalsError)) return false;
      if (renewalFilter === "next30" && (days === null || days < 0 || days > RENEWAL_WINDOW_DAYS)) return false;
      if (renewalFilter === "next90" && (days === null || days < 0 || days > 90)) return false;
      if (renewalFilter === "later" && (days === null || days <= 90)) return false;
      if (normalized && ![contract.contractName, contract.client?.companyName, effectiveStatus, contract.status]
        .some((value) => String(value || "").toLowerCase().includes(normalized))) return false;
      return true;
    });
  }, [contracts, query, clientFilter, statusFilter, renewalFilter, renewalIds, renewalsError, now]);

  const hasFilters = Boolean(query.trim() || clientFilter || statusFilter || renewalFilter);

  const openContract = useCallback(async (contractId) => {
    const existing = contracts.find((contract) => contract._id === contractId);
    setViewingContract(existing || { _id: contractId, contractName: "Contract details" });
    setDetailLoading(true);
    setDetailError("");
    try {
      const result = await apiRequest(`/api/contracts/${encodeURIComponent(contractId)}`, { token });
      if (!result?.contract) throw new Error("The contract response was incomplete.");
      setViewingContract(result.contract);
      setContracts((current) => current.map((contract) => contract._id === result.contract._id ? result.contract : contract));
    } catch (error) {
      setDetailError(getFriendlyError(error));
    } finally {
      setDetailLoading(false);
    }
  }, [contracts, token]);

  useEffect(() => {
    if (!requestedContractId) {
      openedRequestedId.current = "";
      return;
    }
    if (contractsLoading || contractsError || requestedContractId === openedRequestedId.current) return;
    openedRequestedId.current = requestedContractId;
    void openContract(requestedContractId);
    navigate("/contracts", { replace: true });
  }, [requestedContractId, contractsLoading, contractsError, openContract]);

  function logout() {
    signOut();
    navigate("/login", { replace: true });
  }

  function clearNotice() {
    setNotice({ message: "", tone: "success" });
  }

  function openCreate() {
    setEditingContract(null);
    setViewingContract(null);
    setFormError("");
    setDialogMode("create");
  }

  function openEdit(contract) {
    setViewingContract(null);
    setEditingContract(contract);
    setFormError("");
    setDialogMode("edit");
  }

  function closeForm() {
    if (isSubmitting) return;
    setDialogMode(null);
    setEditingContract(null);
    setFormError("");
  }

  async function saveContract(values) {
    if (!canManage) return;
    setIsSubmitting(true);
    setFormError("");
    try {
      if (dialogMode === "edit" && editingContract) {
        const result = await apiRequest(`/api/contracts/${encodeURIComponent(editingContract._id)}`, { method: "PATCH", token, body: JSON.stringify(values) });
        setContracts((current) => current.map((contract) => contract._id === result.contract._id ? result.contract : contract));
        setViewingContract(result.contract);
        setNotice({ message: "Contract details updated.", tone: "success" });
      } else {
        const result = await apiRequest("/api/contracts", { method: "POST", token, body: JSON.stringify(values) });
        setContracts((current) => [result.contract, ...current.filter((contract) => contract._id !== result.contract._id)]);
        setNotice({ message: `${result.contract.contractName} was added.`, tone: "success" });
      }
      setDialogMode(null);
      setEditingContract(null);
      setRenewalsRetry((value) => value + 1);
    } catch (error) {
      setFormError(getFriendlyError(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function deleteContract(contract) {
    if (!canDelete) return;
    if (!window.confirm(`Delete “${contract.contractName}”? This cannot be undone.`)) return;
    setDeletingContractId(contract._id);
    setViewingContract(null);
    clearNotice();
    try {
      await apiRequest(`/api/contracts/${encodeURIComponent(contract._id)}`, { method: "DELETE", token });
      setContracts((current) => current.filter((item) => item._id !== contract._id));
      setNotice({ message: `${contract.contractName} was deleted.`, tone: "success" });
      setRenewalsRetry((value) => value + 1);
    } catch (error) {
      setNotice({ message: getFriendlyError(error), tone: "error" });
    } finally {
      setDeletingContractId(null);
    }
  }

  function clearFilters() {
    setQuery("");
    setClientFilter("");
    setStatusFilter("");
    setRenewalFilter("");
  }

  function showMatchingContracts(status, renewal) {
    clearFilters();
    setStatusFilter(status);
    setRenewalFilter(renewal);
    window.setTimeout(() => document.getElementById("contracts-directory")?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }

  const title = "Contracts";

  return (
    <WorkspaceLayout user={user} pathname={pathname} title={title} onLogout={logout}>
      <Notice message={notice.message} tone={notice.tone} onDismiss={clearNotice} />
      <div className="contracts-page-heading">
        <div><span className="page-overline">TERMS & RENEWALS</span><h1>Contracts</h1><p>Keep agreements, value, and renewal dates visible for every client.</p></div>
        {canManage && <button className="primary-button contracts-add-button" type="button" onClick={openCreate} disabled={clientsLoading || Boolean(clientsError) || clients.length === 0}><span aria-hidden="true">+</span> Add contract</button>}
      </div>

      {clientsError && <div className="contract-data-warning" role="alert"><span>Clients: {clientsError}</span><button type="button" onClick={() => setClientsRetry((value) => value + 1)}>Retry clients</button></div>}
      {renewalsError && <div className="contract-data-warning" role="alert"><span>Upcoming renewals: {renewalsError}</span><button type="button" onClick={() => setRenewalsRetry((value) => value + 1)}>Retry renewals</button></div>}
      {!contractsLoading && !contractsError && <ContractSummary contracts={contracts} renewalIds={new Set(renewalContracts.map((contract) => contract._id))} now={now} />}

      <div className="contract-highlight-grid">
        <ContractHighlight title="Upcoming renewals" eyebrow="NEXT 30 DAYS" records={renewalContracts} emptyMessage={renewalsLoading ? "Checking renewal dates…" : "No active contracts are due to renew in the next 30 days."} type="renewal" now={now} onView={openContract} onShowAll={() => showMatchingContracts("active", "next30")} />
        <ContractHighlight title="Expired contracts" eyebrow="NEEDS REVIEW" records={expiredContracts} emptyMessage="No expired contracts in this workspace." type="expired" now={now} onView={openContract} onShowAll={() => showMatchingContracts("expired", "")} />
      </div>

      <section className="contracts-directory" id="contracts-directory" aria-label="All contracts">
        <div className="contracts-directory-heading"><div><span className="panel-eyebrow">WORKSPACE RECORDS</span><h2>All contracts</h2></div>{!contractsLoading && !contractsError && <span>{visibleContracts.length} {visibleContracts.length === 1 ? "contract" : "contracts"}</span>}</div>
        <div className="contracts-toolbar">
          <label className="contracts-search"><span aria-hidden="true">⌕</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search contracts or clients" aria-label="Search contracts or clients" /></label>
          <label className="contracts-filter"><span>Client</span><select value={clientFilter} onChange={(event) => setClientFilter(event.target.value)} disabled={clientsLoading || Boolean(clientsError)}><option value="">All clients</option>{clients.map((client) => <option key={client._id} value={client._id}>{client.companyName}</option>)}</select></label>
          <label className="contracts-filter"><span>Status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option>{Object.entries(STATUS_LABELS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
          <label className="contracts-filter"><span>Renewal</span><select value={renewalFilter} onChange={(event) => setRenewalFilter(event.target.value)}><option value="">Any date</option><option value="overdue">Date passed</option><option value="next30">Next 30 days</option><option value="next90">Next 90 days</option><option value="later">More than 90 days</option></select></label>
          {hasFilters && <button className="contracts-clear-filters" type="button" onClick={clearFilters}>Clear filters</button>}
        </div>

        {contractsError ? (
          <div className="contracts-error-state" role="alert"><span className="contracts-empty-mark" aria-hidden="true">!</span><h2>Contracts couldn’t be loaded</h2><p>{contractsError}</p><button className="secondary-button" type="button" onClick={() => setContractsRetry((value) => value + 1)}>Try again</button></div>
        ) : contractsLoading ? <ContractSkeleton /> : contracts.length === 0 || visibleContracts.length === 0 ? (
          <EmptyContracts hasFilters={contracts.length > 0 || hasFilters} hasClients={clients.length > 0} clientsLoading={clientsLoading} onCreate={openCreate} onClear={clearFilters} />
        ) : (
          <div className="contract-card-grid">{visibleContracts.map((contract) => <ContractCard key={contract._id} contract={contract} now={now} isUpcoming={renewalDisplayIds.has(contract._id)} canManage={canManage} canDelete={canDelete} deleting={deletingContractId === contract._id} onView={openContract} onEdit={openEdit} onDelete={deleteContract} />)}</div>
        )}
      </section>

      {dialogMode && <RecordDialog title={dialogMode === "create" ? "Add a contract" : "Edit contract"} description="Keep the client agreement and renewal schedule up to date." onClose={closeForm}>
        <ContractForm key={`${dialogMode}-${editingContract?._id || "new"}`} initialContract={editingContract} clients={clients} clientsLoading={clientsLoading} clientsError={clientsError} isSubmitting={isSubmitting} formError={formError} onRetryClients={() => setClientsRetry((value) => value + 1)} onCancel={closeForm} onSubmit={saveContract} />
      </RecordDialog>}

      {viewingContract && <RecordDialog title={viewingContract.contractName || "Contract details"} description="Contract terms and renewal details for your workspace." onClose={() => { setViewingContract(null); setDetailError(""); }}>
        {detailError && <div className="contract-detail-error" role="alert"><span>{detailError}</span><button type="button" onClick={() => void openContract(viewingContract._id)}>Retry</button></div>}
        {detailLoading ? <div className="contract-detail-loading" role="status"><span className="spinner spinner-dark" /> Loading contract…</div> : <ContractDetails contract={viewingContract} now={now} canManage={canManage} canDelete={canDelete} deleting={deletingContractId === viewingContract._id} onEdit={openEdit} onDelete={deleteContract} />}
      </RecordDialog>}
    </WorkspaceLayout>
  );
}
