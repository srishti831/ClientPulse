export const UPCOMING_RENEWAL_DAYS = 30;
export const FOLLOW_UP_SOON_DAYS = 3;

function dateKey(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function utcDayNumber(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / 86_400_000);
}

function daysFromToday(value, now) {
  const target = utcDayNumber(value);
  const today = utcDayNumber(now);
  return target === null || today === null ? null : target - today;
}

export function buildReminderNotifications(followUps, renewals, now = new Date()) {
  const notifications = new Map();

  for (const followUp of followUps) {
    if (followUp.status !== "pending" || !followUp._id || !followUp.dueDate) continue;
    const days = daysFromToday(followUp.dueDate, now);
    if (days === null) continue;

    let kind;
    let title;
    let message;
    if (followUp.isOverdue || days < 0) {
      kind = "overdue";
      title = "Overdue follow-up";
      message = `${followUp.title} is overdue by ${Math.abs(days)} ${Math.abs(days) === 1 ? "day" : "days"}.`;
    } else if (days === 0) {
      kind = "due-today";
      title = "Follow-up due today";
      message = `${followUp.title} is due today.`;
    } else if (days <= FOLLOW_UP_SOON_DAYS) {
      kind = "due-soon";
      title = "Follow-up due soon";
      message = `${followUp.title} is due in ${days} ${days === 1 ? "day" : "days"}.`;
    }
    if (!kind) continue;

    const client = followUp.client;
    const deal = followUp.deal;
    const relatedLabel = client?.companyName || deal?.title || "Workspace record";
    const href = client?._id
      ? `/clients/${encodeURIComponent(client._id)}`
      : deal?._id
        ? `/deals?dealId=${encodeURIComponent(deal._id)}`
        : `/follow-ups?followUpId=${encodeURIComponent(followUp._id)}`;
    const keyDate = dateKey(followUp.dueDate);
    if (!keyDate) continue;
    const id = `follow-up:${followUp._id}:${keyDate}`;
    notifications.set(id, {
      id,
      title,
      message,
      relatedLabel,
      relatedType: client ? "Client" : "Deal",
      dueDate: followUp.dueDate,
      href,
      priority: kind === "overdue" ? 0 : kind === "due-today" ? 1 : 2,
      source: "follow-up",
    });
  }

  for (const contract of renewals) {
    if (!contract._id || !contract.renewalDate) continue;
    const days = Number.isInteger(contract.daysUntilRenewal)
      ? contract.daysUntilRenewal
      : daysFromToday(contract.renewalDate, now);
    if (days === null || days < 0 || days > UPCOMING_RENEWAL_DAYS) continue;
    const renewalDay = dateKey(contract.renewalDate);
    if (!renewalDay) continue;
    const client = contract.client;
    const relatedLabel = client?.companyName || "Workspace client";
    const message = days === 0
      ? `${contract.contractName} renews today.`
      : `${contract.contractName} renews in ${days} ${days === 1 ? "day" : "days"}.`;
    const id = `contract-renewal:${contract._id}:${renewalDay}`;
    notifications.set(id, {
      id,
      title: "Upcoming contract renewal",
      message,
      relatedLabel,
      relatedType: "Client",
      dueDate: contract.renewalDate,
      href: `/contracts?contractId=${encodeURIComponent(contract._id)}`,
      priority: 3,
      source: "contract",
    });
  }

  return [...notifications.values()].sort((left, right) => {
    if (left.priority !== right.priority) return left.priority - right.priority;
    return new Date(left.dueDate) - new Date(right.dueDate);
  });
}
