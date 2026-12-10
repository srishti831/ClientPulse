import { useEffect, useMemo, useState } from "react";
import AppLink from "../components/AppLink.jsx";
import WorkspaceLayout from "../components/WorkspaceLayout.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest, getFriendlyError } from "../lib/api.js";
import { navigate, usePathname } from "../lib/navigation.js";

const PAGE_SIZE = 25;
const RECORD_TYPES = [
  ["client", "Client"],
  ["contact", "Contact"],
  ["deal", "Deal"],
  ["followUp", "Follow-up"],
  ["contract", "Contract"],
];
const TYPE_LABELS = Object.fromEntries(RECORD_TYPES);
const ACTION_LABELS = { created: "created", updated: "updated", deleted: "deleted", noteAdded: "added a meeting summary for" };
const ACTION_BADGE_LABELS = { noteAdded: "summary saved" };

function localDayKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "unknown";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dayLabel(value, now) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const difference = Math.round((today.getTime() - target.getTime()) / 86_400_000);
  if (difference === 0) return "Today";
  if (difference === 1) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(date);
}

function formatActivityTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Time unavailable";
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
}

function activityHref(activity) {
  if (!activity?.recordId || activity.actionType === "deleted") return null;
  const id = encodeURIComponent(String(activity.recordId));
  if (activity.recordType === "client") return `/clients/${id}`;
  if (activity.recordType === "deal") return `/deals?dealId=${id}`;
  if (activity.recordType === "contract") return `/contracts?contractId=${id}`;
  if (activity.recordType === "followUp") return `/follow-ups?followUpId=${id}`;
  return null;
}

function ActivityTitle({ activity }) {
  const typeLabel = TYPE_LABELS[activity.recordType] || activity.recordType || "Record";
  const action = ACTION_LABELS[activity.actionType] || activity.actionType || "changed";
  const href = activityHref(activity);
  return (
    <div className="activity-title-line">
      <strong>{activity.performedBy?.name || "Workspace member"}</strong>
      <span>{action}</span>
      {href ? <AppLink href={href}>{typeLabel.toLowerCase()} <span aria-hidden="true">↗</span></AppLink> : <span className="activity-title-record">{typeLabel.toLowerCase()}</span>}
    </div>
  );
}

function ActivityItem({ activity }) {
  const typeLabel = TYPE_LABELS[activity.recordType] || activity.recordType || "Record";
  const actionLabel = ACTION_LABELS[activity.actionType] || activity.actionType || "updated";
  const badgeLabel = ACTION_BADGE_LABELS[activity.actionType] || actionLabel;
  const icon = typeLabel === "Follow-up" ? "FU" : typeLabel.slice(0, 2).toUpperCase();
  return (
    <article className={`activity-timeline-item activity-record-${String(activity.recordType || "record").toLowerCase()}`}>
      <span className="activity-timeline-icon" aria-hidden="true">{icon}</span>
      <div className="activity-entry-card">
        <div className="activity-entry-topline">
          <ActivityTitle activity={activity} />
          <span className={`activity-action-badge activity-action-${activity.actionType || "updated"}`}>{badgeLabel}</span>
        </div>
        <p className="activity-description">{activity.description || `${typeLabel} ${actionLabel}.`}</p>
        {activity.details && <div className="activity-details"><strong>Meeting summary</strong><p>{activity.details}</p></div>}
        {activity.actionType === "updated" && Array.isArray(activity.changedFields) && activity.changedFields.length > 0 && (
          <div className="activity-changed-fields"><span>Changed</span>{activity.changedFields.map((field) => <span className="activity-field-chip" key={field}>{field.replace(/([A-Z])/g, " $1").toLowerCase()}</span>)}</div>
        )}
        <div className="activity-entry-meta"><span className={`activity-record-type activity-type-${String(activity.recordType || "record").toLowerCase()}`}>{typeLabel}</span><time dateTime={activity.occurredAt}>{formatActivityTime(activity.occurredAt)}</time></div>
      </div>
    </article>
  );
}

function ActivitySkeleton() {
  return <div className="activity-skeleton-list" role="status" aria-label="Loading activities">{[1, 2, 3, 4, 5].map((item) => <span key={item} />)}</div>;
}

function EmptyActivities({ hasFilters, onClear }) {
  return (
    <div className="activities-empty-state"><span className="activities-empty-mark" aria-hidden="true">AC</span><h2>{hasFilters ? "No activities match these filters" : "Your activity timeline is clear"}</h2><p>{hasFilters ? "Try changing the date range, record type, or search terms." : "Important client, deal, follow-up, and contract changes will appear here."}</p>{hasFilters && <button className="secondary-button" type="button" onClick={onClear}>Clear filters</button>}</div>
  );
}

export default function ActivitiesPage() {
  const { token, user, signOut } = useAuth();
  const pathname = usePathname();
  const [activities, setActivities] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 0 });
  const [recordType, setRecordType] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const dateRangeError = Boolean(fromDate && toDate && fromDate > toDate);
  const hasFilters = Boolean(recordType || fromDate || toDate || searchInput.trim());

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!token) return undefined;
    if (dateRangeError) {
      setActivities([]);
      setError("The start date must be on or before the end date.");
      setIsLoading(false);
      return undefined;
    }
    let current = true;
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (recordType) params.set("recordType", recordType);
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
    if (search) params.set("search", search);
    setIsLoading(true);
    setError("");
    apiRequest(`/api/activities?${params.toString()}`, { token, signal: controller.signal })
      .then((result) => {
        if (!current) return;
        setActivities(Array.isArray(result?.activities) ? result.activities : []);
        setPagination(result?.pagination || { page, limit: PAGE_SIZE, total: 0, totalPages: 0 });
      })
      .catch((requestError) => { if (current) setError(getFriendlyError(requestError)); })
      .finally(() => { if (current) setIsLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [token, recordType, fromDate, toDate, search, page, retry, dateRangeError]);

  function logout() {
    signOut();
    navigate("/login", { replace: true });
  }

  function changeRecordType(value) {
    setRecordType(value);
    setPage(1);
  }

  function changeFromDate(value) {
    setFromDate(value);
    setPage(1);
  }

  function changeToDate(value) {
    setToDate(value);
    setPage(1);
  }

  function changeSearch(value) {
    setSearchInput(value);
    setPage(1);
  }

  function clearFilters() {
    setRecordType("");
    setFromDate("");
    setToDate("");
    setSearchInput("");
    setSearch("");
    setPage(1);
  }

  const groups = useMemo(() => {
    const result = [];
    for (const activity of activities) {
      const key = localDayKey(activity.occurredAt);
      let group = result[result.length - 1];
      if (!group || group.key !== key) {
        group = { key, label: dayLabel(activity.occurredAt, new Date()), activities: [] };
        result.push(group);
      }
      group.activities.push(activity);
    }
    return result;
  }, [activities]);

  const firstResult = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const lastResult = Math.min(pagination.page * pagination.limit, pagination.total);

  return (
    <WorkspaceLayout user={user} pathname={pathname} title="Activities" onLogout={logout}>
      <div className="activities-page-heading"><div><span className="page-overline">WORKSPACE HISTORY</span><h1>Activities</h1><p>See the changes your team has made across client relationships.</p></div><span className="activities-total-badge">{isLoading ? "Loading" : `${pagination.total} ${pagination.total === 1 ? "event" : "events"}`}</span></div>

      <div className="activities-toolbar">
        <label className="activities-search"><span aria-hidden="true">⌕</span><input type="search" value={searchInput} onChange={(event) => changeSearch(event.target.value)} placeholder="Search actions, descriptions, or people" aria-label="Search activities" maxLength={120} /></label>
        <label className="activities-filter"><span>Record type</span><select value={recordType} onChange={(event) => changeRecordType(event.target.value)}><option value="">All types</option>{RECORD_TYPES.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
        <label className="activities-date-filter"><span>From</span><input type="date" value={fromDate} max={toDate || undefined} onChange={(event) => changeFromDate(event.target.value)} aria-label="Activities from date" /></label>
        <label className="activities-date-filter"><span>To</span><input type="date" value={toDate} min={fromDate || undefined} onChange={(event) => changeToDate(event.target.value)} aria-label="Activities to date" /></label>
        {hasFilters && <button className="activities-clear-filters" type="button" onClick={clearFilters}>Clear filters</button>}
      </div>

      {dateRangeError && <div className="activity-date-error" role="alert">The start date must be on or before the end date.</div>}
      {dateRangeError ? null : error ? (
        <div className="activities-error-state" role="alert"><span className="activities-empty-mark" aria-hidden="true">!</span><h2>Activities couldn’t be loaded</h2><p>{error}</p><button className="secondary-button" type="button" onClick={() => setRetry((value) => value + 1)}>Try again</button></div>
      ) : isLoading ? <ActivitySkeleton /> : activities.length === 0 ? <EmptyActivities hasFilters={hasFilters} onClear={clearFilters} /> : (
        <section className="activity-timeline" aria-label="Workspace activity timeline">
          {groups.map((group) => <div className="activity-day-group" key={group.key}><h2 className="activity-day-heading">{group.label}</h2>{group.activities.map((activity) => <ActivityItem activity={activity} key={activity._id} />)}</div>)}
        </section>
      )}

      {!isLoading && !error && pagination.total > 0 && <nav className="activity-pagination" aria-label="Activity pages"><span>Showing {firstResult}–{lastResult} of {pagination.total}</span><div><button type="button" className="activity-page-button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={pagination.page <= 1}>← Previous</button><span className="activity-page-number">Page {pagination.page} of {Math.max(1, pagination.totalPages)}</span><button type="button" className="activity-page-button" onClick={() => setPage((current) => Math.min(pagination.totalPages, current + 1))} disabled={pagination.page >= pagination.totalPages}>Next →</button></div></nav>}
    </WorkspaceLayout>
  );
}
