import Client from "../models/Client.js";
import Contact from "../models/Contact.js";
import Contract from "../models/Contract.js";
import Deal from "../models/Deal.js";
import FollowUp from "../models/FollowUp.js";
import { DEAL_STAGES } from "../constants/dealStages.js";
import { getRecordAccessFilter } from "./teamAccess.service.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const RENEWAL_WINDOW_DAYS = 30;

function startOfUtcDay(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

async function getDealStageTotals(workspaceId, recordFilter) {
  return Deal.aggregate([
    { $match: recordFilter ?? { workspace: workspaceId } },
    {
      $group: {
        _id: "$status",
        count: { $sum: 1 },
        value: { $sum: "$dealValue" },
      },
    },
  ]);
}

async function getUpcomingRenewals(workspaceId, today) {
  const endOfWindowExclusive = new Date(
    today.getTime() + (RENEWAL_WINDOW_DAYS + 1) * DAY_MS,
  );
  const contracts = await Contract.find({
    workspace: workspaceId,
    status: "active",
    renewalDate: { $gte: today, $lt: endOfWindowExclusive },
  })
    .select("contractName client renewalDate value status")
    .sort({ renewalDate: 1 })
    .populate({
      path: "client",
      select: "companyName",
      match: { workspace: workspaceId },
    })
    .lean();

  return contracts.map((contract) => ({
    ...contract,
    daysUntilRenewal: Math.floor(
      (startOfUtcDay(contract.renewalDate).getTime() - today.getTime()) / DAY_MS,
    ),
  }));
}

export async function getWorkspaceDashboard(workspaceId, now = new Date(), user = null) {
  const today = startOfUtcDay(now);
  const recordFilter = user ? await getRecordAccessFilter(user) : { workspace: workspaceId };
  const [
    totalClients,
    totalContacts,
    pendingFollowUps,
    overdueFollowUps,
    dealStageTotals,
    upcomingRenewals,
  ] = await Promise.all([
    Client.countDocuments({ workspace: workspaceId }),
    Contact.countDocuments({ workspace: workspaceId }),
    FollowUp.countDocuments({ ...recordFilter, status: "pending" }),
    FollowUp.countDocuments({
      ...recordFilter,
      status: "pending",
      dueDate: { $lt: today },
    }),
    getDealStageTotals(workspaceId, recordFilter),
    getUpcomingRenewals(workspaceId, today),
  ]);

  const totalsByStage = new Map(
    dealStageTotals.map((stage) => [
      stage._id,
      { count: stage.count, value: stage.value },
    ]),
  );
  const dealPipeline = DEAL_STAGES.map((stage) => ({
    stage,
    count: totalsByStage.get(stage)?.count ?? 0,
    value: totalsByStage.get(stage)?.value ?? 0,
  }));
  const closedStages = new Set(["won", "lost"]);
  const activeDealTotals = dealPipeline
    .filter(({ stage }) => !closedStages.has(stage))
    .reduce(
      (totals, stage) => ({
        count: totals.count + stage.count,
        value: totals.value + stage.value,
      }),
      { count: 0, value: 0 },
    );

  return {
    generatedAt: now,
    renewalWindowDays: RENEWAL_WINDOW_DAYS,
    summary: {
      totalClients,
      totalContacts,
      activeDeals: activeDealTotals.count,
      wonDeals: totalsByStage.get("won")?.count ?? 0,
      lostDeals: totalsByStage.get("lost")?.count ?? 0,
      activeDealValue: activeDealTotals.value,
      pendingFollowUps,
      overdueFollowUps,
      upcomingContractRenewals: upcomingRenewals.length,
    },
    dealPipeline,
    upcomingRenewals,
  };
}
