import AppLink from "./AppLink.jsx";

const NUMBER_FORMAT = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const VALUE_FORMAT = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

function formatNumber(value) {
  return NUMBER_FORMAT.format(Number(value) || 0);
}

function formatValue(value) {
  return VALUE_FORMAT.format(Number(value) || 0);
}

const KPI_DEFINITIONS = [
  { key: "totalClients", label: "Total clients", code: "CL", note: "In this workspace", tone: "sage", path: "/clients" },
  { key: "totalContacts", label: "Total contacts", code: "CO", note: "Across your clients", tone: "blue", path: "/clients" },
  { key: "activeDeals", label: "Active deals", code: "DL", note: "Open opportunities", tone: "violet", path: "/deals" },
  { key: "wonDeals", label: "Won deals", code: "WN", note: "Closed successfully", tone: "green", path: "/deals" },
  { key: "lostDeals", label: "Lost deals", code: "LS", note: "Closed as lost", tone: "rose", path: "/deals" },
  { key: "activeDealValue", label: "Active deal value", code: "AV", note: "Value in open deals", tone: "amber", path: "/deals" },
  { key: "pendingFollowUps", label: "Pending follow-ups", code: "FU", note: "Waiting to be completed", tone: "blue", path: "/follow-ups" },
  { key: "overdueFollowUps", label: "Overdue follow-ups", code: "OD", note: "Past their due date", tone: "rose", path: "/follow-ups" },
];

export function SummaryCards({ summary }) {
  return (
    <section className="summary-grid" aria-label="Workspace summary">
      {KPI_DEFINITIONS.map((item) => (
        <AppLink className="summary-card" key={item.key} href={item.path} aria-label={`${item.label}: ${item.key === "activeDealValue" ? formatValue(summary[item.key]) : formatNumber(summary[item.key])}`}>
          <div className="summary-card-top">
            <span className="summary-label">{item.label}</span>
            <span className={`summary-icon tone-${item.tone}`} aria-hidden="true">{item.code}</span>
          </div>
          <p className="summary-value">{item.key === "activeDealValue" ? formatValue(summary[item.key]) : formatNumber(summary[item.key])}</p>
          <span className="summary-note">{item.note}</span>
        </AppLink>
      ))}
    </section>
  );
}

function formatStage(stage) {
  return String(stage ?? "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function OutcomeChart({ summary = {} }) {
  const values = [Number(summary.activeDeals) || 0, Number(summary.wonDeals) || 0, Number(summary.lostDeals) || 0];
  const total = values.reduce((sum, value) => sum + value, 0);
  const activeEnd = total ? (values[0] / total) * 100 : 0;
  const wonEnd = total ? activeEnd + (values[1] / total) * 100 : 0;
  const chartStyle = { background: total ? `conic-gradient(#72a47c 0 ${activeEnd}%, #7195b2 ${activeEnd}% ${wonEnd}%, #d7988e ${wonEnd}% 100%)` : "#edf0eb" };
  return (
    <div className="deal-outcome-summary" aria-label={`${total} total deals: ${values[0]} active, ${values[1]} won, ${values[2]} lost`}>
      <div className="deal-outcome-chart" style={chartStyle} role="img" aria-label={total ? "Deal distribution by active, won, and lost status" : "No deals to chart"}>
        <span><strong>{formatNumber(total)}</strong><small>deals</small></span>
      </div>
      <div className="deal-outcome-legend">
        <span><i className="outcome-dot outcome-active" />Active<strong>{formatNumber(values[0])}</strong></span>
        <span><i className="outcome-dot outcome-won" />Won<strong>{formatNumber(values[1])}</strong></span>
        <span><i className="outcome-dot outcome-lost" />Lost<strong>{formatNumber(values[2])}</strong></span>
      </div>
    </div>
  );
}

export function DealPipeline({ stages = [], summary = {} }) {
  const totalDeals = stages.reduce((sum, stage) => sum + (Number(stage.count) || 0), 0);
  const maxCount = Math.max(1, ...stages.map((stage) => Number(stage.count) || 0));

  return (
    <section className="dashboard-panel pipeline-panel" aria-labelledby="pipeline-title">
      <div className="panel-heading">
        <div>
          <span className="panel-eyebrow">SALES OVERVIEW</span>
          <h2 id="pipeline-title">Deal pipeline</h2>
        </div>
        <AppLink className="panel-total panel-link" href="/deals">View deals <span aria-hidden="true">→</span></AppLink>
      </div>
      {totalDeals === 0 ? (
        <div className="widget-empty">
          <span className="empty-mark" aria-hidden="true">DL</span>
          <p>No deals in the pipeline yet.</p>
          <span>New opportunities will appear here by stage.</span>
        </div>
      ) : (
        <div className="pipeline-list">
          {stages.map((item) => {
            const count = Number(item.count) || 0;
            const width = count ? Math.max(6, (count / maxCount) * 100) : 0;
            return (
              <div className="pipeline-row" key={item.stage}>
                <div className="pipeline-stage">{formatStage(item.stage)}</div>
                <div className="pipeline-track" aria-label={`${count} deals`}>
                  <span style={{ width: `${width}%` }} />
                </div>
                <strong className="pipeline-count">{formatNumber(count)}</strong>
                <span className="pipeline-value">{formatValue(item.value)}</span>
              </div>
            );
          })}
        </div>
      )}
      <OutcomeChart summary={summary} />
      {totalDeals > 0 && <p className="pipeline-footnote">Counts and values are grouped by current deal stage.</p>}
    </section>
  );
}

function renewalTiming(days) {
  if (days === 0) return "Renews today";
  if (days === 1) return "Renews tomorrow";
  return `Renews in ${days} days`;
}

function formatDate(value) {
  if (!value) return "Date not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date not available";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function formatCalendarDay(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--";
  return new Intl.DateTimeFormat(undefined, { day: "2-digit" }).format(date);
}

export function RenewalsPanel({ renewals = [], windowDays = 30 }) {
  return (
    <section className="dashboard-panel renewals-panel" aria-labelledby="renewals-title">
      <div className="panel-heading">
        <div>
          <span className="panel-eyebrow">STAY AHEAD</span>
          <h2 id="renewals-title">Upcoming renewals</h2>
        </div>
        <AppLink className="panel-period panel-link" href="/contracts">All contracts <span aria-hidden="true">→</span></AppLink>
      </div>
      {renewals.length === 0 ? (
        <div className="widget-empty compact-empty">
          <span className="empty-mark" aria-hidden="true">CT</span>
          <p>No upcoming renewals</p>
          <span>Active contracts due in this window will show here.</span>
        </div>
      ) : (
        <div className="renewal-list">
          {renewals.slice(0, 5).map((contract) => (
            <AppLink className="renewal-item" href={`/contracts?contractId=${encodeURIComponent(contract._id)}`} key={contract._id}>
              <span className="renewal-calendar" aria-hidden="true">{formatCalendarDay(contract.renewalDate)}</span>
              <div className="renewal-copy">
                <strong>{contract.contractName}</strong>
                <span>{contract.client?.companyName || "Client"} · {formatDate(contract.renewalDate)}</span>
              </div>
              <span className="renewal-days">{renewalTiming(Number(contract.daysUntilRenewal) || 0)}</span>
            </AppLink>
          ))}
        </div>
      )}
      {renewals.length > 5 && <p className="renewals-more">Showing the next 5 of {formatNumber(renewals.length)} renewals.</p>}
    </section>
  );
}

function formatAction(action) {
  const labels = { created: "Created", updated: "Updated", deleted: "Deleted", noteAdded: "Added meeting summary to" };
  return labels[action] || formatStage(action);
}

function formatRecordType(type) {
  return formatStage(type === "followUp" ? "follow-up" : type);
}

function formatActivityDate(value) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

function activityHref(activity) {
  if (!activity?.recordId || activity.actionType === "deleted") return null;
  const id = encodeURIComponent(activity.recordId);
  if (activity.recordType === "client") return `/clients/${id}`;
  if (activity.recordType === "deal") return `/deals?dealId=${id}`;
  if (activity.recordType === "contract") return `/contracts?contractId=${id}`;
  if (activity.recordType === "followUp") return `/follow-ups?followUpId=${id}`;
  return null;
}

export function RecentActivity({ activities = [], isLoading = false, error = "", onRetry }) {
  return (
    <section className="dashboard-panel activity-panel" aria-labelledby="activity-title">
      <div className="panel-heading">
        <div>
          <span className="panel-eyebrow">THE LATEST</span>
          <h2 id="activity-title">Recent activity</h2>
        </div>
        <AppLink className="panel-period panel-link" href="/activities">View timeline <span aria-hidden="true">→</span></AppLink>
      </div>
      {isLoading ? (
        <div className="activity-skeleton" aria-label="Loading recent activity">
          {[1, 2, 3, 4].map((item) => <span className="skeleton-row" key={item} />)}
        </div>
      ) : error ? (
        <div className="widget-error">
          <p>{error}</p>
          <button type="button" onClick={onRetry}>Try again</button>
        </div>
      ) : activities.length === 0 ? (
        <div className="widget-empty compact-empty">
          <span className="empty-mark" aria-hidden="true">AC</span>
          <p>No recent activity</p>
          <span>Important workspace updates will appear here.</span>
        </div>
      ) : (
        <ol className="activity-list">
          {activities.map((activity) => (
            <li className="activity-item" key={activity._id}>
              <span className={`activity-action action-${activity.actionType}`} aria-hidden="true">{activity.actionType === "created" ? "+" : activity.actionType === "deleted" ? "−" : activity.actionType === "noteAdded" ? "N" : "↻"}</span>
              <div className="activity-copy">
                <p>{activity.description}</p>
                <span>{activity.performedBy?.name || "Workspace member"} · {formatAction(activity.actionType)} {formatRecordType(activity.recordType)}</span>
                {activityHref(activity) && <AppLink className="activity-record-link" href={activityHref(activity)}>Open record</AppLink>}
              </div>
              <time dateTime={activity.occurredAt}>{formatActivityDate(activity.occurredAt)}</time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
