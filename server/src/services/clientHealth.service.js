import Contact from "../models/Contact.js";
import Activity from "../models/Activity.js";
import Contract from "../models/Contract.js";
import Deal from "../models/Deal.js";
import FollowUp from "../models/FollowUp.js";
import { getRecordAccessFilter } from "./teamAccess.service.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_DEAL_WINDOW_DAYS = 90;

function startOfUtcDay(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function getId(value) {
  return value?._id?.toString() ?? value?.toString();
}

function timestamp(record) {
  return record.updatedAt ?? record.createdAt ?? null;
}

function mostRecentActivity(client, { activities = [], contacts, contracts = [], deals, followUps }) {
  const activityDates = [client.createdAt, ...activities.map((activity) => activity.occurredAt)];
  for (const record of [...contacts, ...contracts, ...deals, ...followUps]) {
    const date = timestamp(record);
    if (date) activityDates.push(date);
  }

  return activityDates
    .filter(Boolean)
    .reduce((latest, date) => (!latest || date > latest ? date : latest), null);
}

function getRelevantRenewalDate(client, contracts, today) {
  const datedContracts = contracts.filter(
    (contract) =>
      ["active", "expired"].includes(contract.status) && contract.renewalDate,
  );
  const upcomingDates = datedContracts
    .filter(
      (contract) =>
        contract.status === "active" && startOfUtcDay(contract.renewalDate) >= today,
    )
    .map((contract) => contract.renewalDate)
    .sort((left, right) => left - right);

  if (upcomingDates.length > 0) return upcomingDates[0];
  const pastRenewalDates = datedContracts
    .filter((contract) => startOfUtcDay(contract.renewalDate) < today)
    .map((contract) => contract.renewalDate)
    .sort((left, right) => right - left);
  if (pastRenewalDates.length > 0) {
    return pastRenewalDates[0];
  }
  return client.contractRenewalDate ?? null;
}

export function calculateClientHealth(client, activity = {}, now = new Date()) {
  const today = startOfUtcDay(now);
  const riskFactors = [];
  let score = 100;

  const lastActivityAt = mostRecentActivity(client, {
    activities: activity.activities ?? [],
    contacts: activity.contacts ?? [],
    contracts: activity.contracts ?? [],
    deals: activity.deals ?? [],
    followUps: activity.followUps ?? [],
  });
  const daysSinceLastActivity = lastActivityAt
    ? Math.max(0, Math.floor((today.getTime() - startOfUtcDay(lastActivityAt).getTime()) / DAY_MS))
    : null;

  if (daysSinceLastActivity === null || daysSinceLastActivity > 90) {
    score -= 30;
    riskFactors.push({ impact: 30, reason: "No client activity has been recorded recently." });
  } else if (daysSinceLastActivity > 60) {
    score -= 20;
    riskFactors.push({ impact: 20, reason: `No activity in ${daysSinceLastActivity} days.` });
  } else if (daysSinceLastActivity > 30) {
    score -= 10;
    riskFactors.push({ impact: 10, reason: `No activity in ${daysSinceLastActivity} days.` });
  }

  const overdueFollowUps = (activity.followUps ?? []).filter(
    (followUp) =>
      followUp.status === "pending" &&
      followUp.dueDate &&
      followUp.dueDate < today,
  ).length;
  if (overdueFollowUps > 0) {
    const impact = Math.min(overdueFollowUps * 15, 45);
    score -= impact;
    riskFactors.push({
      impact,
      reason: `${overdueFollowUps} overdue follow-up${overdueFollowUps === 1 ? "" : "s"}.`,
    });
  }

  const recentDealCutoff = new Date(today.getTime() - RECENT_DEAL_WINDOW_DAYS * DAY_MS);
  const recentDeals = (activity.deals ?? []).filter((deal) => {
    const date = timestamp(deal);
    return date && date >= recentDealCutoff;
  });
  const recentLostDeals = recentDeals.filter((deal) => deal.status === "lost").length;
  const recentWonDeals = recentDeals.filter((deal) => deal.status === "won").length;
  if (recentLostDeals > 0) {
    const impact = Math.min(recentLostDeals * 15, 30);
    score -= impact;
    riskFactors.push({
      impact,
      reason: `${recentLostDeals} deal${recentLostDeals === 1 ? " was" : "s were"} recently lost.`,
    });
  }
  score += Math.min(recentWonDeals * 5, 10);

  const contractRenewalDate = getRelevantRenewalDate(
    client,
    activity.contracts ?? [],
    today,
  );
  let daysUntilRenewal = null;
  if (contractRenewalDate) {
    const renewalDay = startOfUtcDay(contractRenewalDate);
    daysUntilRenewal = Math.ceil((renewalDay.getTime() - today.getTime()) / DAY_MS);

    if (daysUntilRenewal < 0) {
      score -= 25;
      riskFactors.push({ impact: 25, reason: "The contract renewal date has passed." });
    } else if (daysUntilRenewal <= 30) {
      score -= 15;
      riskFactors.push({ impact: 15, reason: "The contract renewal is within 30 days." });
    } else if (daysUntilRenewal <= 60) {
      score -= 8;
      riskFactors.push({ impact: 8, reason: "The contract renewal is within 60 days." });
    }
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const status = score >= 80 ? "healthy" : score >= 50 ? "needs attention" : "at risk";
  riskFactors.sort((left, right) => right.impact - left.impact);

  return {
    score,
    status,
    reason:
      riskFactors[0]?.reason ??
      "Recent activity is current, with no overdue follow-ups or near-term renewals.",
    lastActivityAt,
    daysSinceLastActivity,
    overdueFollowUps,
    recentWonDeals,
    recentLostDeals,
    contractRenewalDate,
    daysUntilRenewal,
  };
}

export async function attachClientHealthScores(clients, workspaceId, user = null, now = new Date()) {
  if (clients.length === 0) return [];

  const clientIds = clients.map((client) => client._id);
  const recordFilter = user ? await getRecordAccessFilter(user) : { workspace: workspaceId };
  const [contacts, contracts, deals, activities] = await Promise.all([
    Contact.find({ workspace: workspaceId, client: { $in: clientIds } })
      .select("client createdAt updatedAt")
      .lean(),
    Contract.find({ workspace: workspaceId, client: { $in: clientIds } })
      .select("client status renewalDate createdAt updatedAt")
      .lean(),
    Deal.find({ ...recordFilter, client: { $in: clientIds } })
      .select("client status createdAt updatedAt")
      .lean(),
    Activity.find({
      workspace: workspaceId,
      recordType: "client",
      recordId: { $in: clientIds },
    })
      .select("recordId occurredAt")
      .lean(),
  ]);

  const dealClientIds = new Map(deals.map((deal) => [getId(deal._id), getId(deal.client)]));
  const dealIds = deals.map((deal) => deal._id);
  const followUps = await FollowUp.find({
    $and: [
      recordFilter,
      { $or: [
      { client: { $in: clientIds } },
      { deal: { $in: dealIds } },
      ] },
    ],
  })
    .select("client deal status dueDate createdAt updatedAt")
    .lean();

  const activityByClient = new Map(
    clients.map((client) => [
      getId(client._id),
      { activities: [], contacts: [], contracts: [], deals: [], followUps: [] },
    ]),
  );

  for (const activity of activities) {
    activityByClient.get(getId(activity.recordId))?.activities.push(activity);
  }
  for (const contact of contacts) {
    activityByClient.get(getId(contact.client))?.contacts.push(contact);
  }
  for (const contract of contracts) {
    activityByClient.get(getId(contract.client))?.contracts.push(contract);
  }
  for (const deal of deals) {
    activityByClient.get(getId(deal.client))?.deals.push(deal);
  }
  for (const followUp of followUps) {
    const clientId = followUp.client
      ? getId(followUp.client)
      : dealClientIds.get(getId(followUp.deal));
    activityByClient.get(clientId)?.followUps.push(followUp);
  }

  return clients.map((client) => {
    const plainClient = typeof client.toObject === "function" ? client.toObject() : client;
    return {
      ...plainClient,
      healthScore: calculateClientHealth(
        plainClient,
        activityByClient.get(getId(client._id)),
        now,
      ),
    };
  });
}
