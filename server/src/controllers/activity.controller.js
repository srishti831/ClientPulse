import Activity, { ACTIVITY_RECORD_TYPES } from "../models/Activity.js";
import Deal from "../models/Deal.js";
import FollowUp from "../models/FollowUp.js";
import User from "../models/User.js";
import { getAccessibleDealIds, getAccessibleFollowUpIds } from "../services/teamAccess.service.js";
import { isValidObjectId } from "../utils/recordValidation.js";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const MAX_SEARCH_LENGTH = 120;
const ISO_DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseDateBound(value, field, isUpperBound) {
  if (typeof value !== "string") {
    return { error: `${field} must be an ISO date or date-time.` };
  }

  if (ISO_DATE_ONLY.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      return { error: `${field} must be an ISO date or date-time.` };
    }
    return {
      value: isUpperBound ? new Date(date.getTime() + DAY_MS) : date,
      operator: isUpperBound ? "$lt" : "$gte",
    };
  }

  if (!ISO_DATE_TIME.test(value)) {
    return { error: `${field} must be an ISO date or date-time.` };
  }
  const date = new Date(value);
  if (
    Number.isNaN(date.getTime()) ||
    new Date(`${value.slice(0, 10)}T00:00:00.000Z`).toISOString().slice(0, 10) !==
      value.slice(0, 10)
  ) {
    return { error: `${field} must be an ISO date or date-time.` };
  }

  return { value: date, operator: isUpperBound ? "$lte" : "$gte" };
}

function parsePositiveInteger(value, fallback, field, maximum) {
  if (value === undefined) return { value: fallback };
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > maximum) {
    return { error: `${field} must be an integer between 1 and ${maximum}.` };
  }
  return { value: number };
}

export async function listActivities(request, response, next) {
  const filter = { workspace: request.user.workspace };
  const andFilters = [];

  if (request.query.recordType !== undefined) {
    if (!ACTIVITY_RECORD_TYPES.includes(request.query.recordType)) {
      return response.status(400).json({
        status: "error",
        message: `Record type must be one of: ${ACTIVITY_RECORD_TYPES.join(", ")}.`,
      });
    }
    filter.recordType = request.query.recordType;
  }

  if (request.query.recordId !== undefined) {
    if (!isValidObjectId(request.query.recordId)) {
      return response.status(400).json({
        status: "error",
        message: "Record ID must be a valid ID.",
      });
    }
    filter.recordId = request.query.recordId;
  }

  const from = request.query.from === undefined
    ? null
    : parseDateBound(request.query.from, "from", false);
  if (from?.error) {
    return response.status(400).json({ status: "error", message: from.error });
  }

  const to = request.query.to === undefined
    ? null
    : parseDateBound(request.query.to, "to", true);
  if (to?.error) {
    return response.status(400).json({ status: "error", message: to.error });
  }

  if (from && to) {
    const upperBoundIsExclusive = to.operator === "$lt";
    if (
      upperBoundIsExclusive
        ? from.value >= to.value
        : from.value > to.value
    ) {
      return response.status(400).json({
        status: "error",
        message: "The from date must be on or before the to date.",
      });
    }
  }

  if (from || to) {
    filter.occurredAt = {};
    if (from) filter.occurredAt[from.operator] = from.value;
    if (to) filter.occurredAt[to.operator] = to.value;
  }

  if (request.user.role !== "admin") {
    try {
      const [dealIds, followUpIds] = await Promise.all([
        getAccessibleDealIds(request.user, Deal),
        getAccessibleFollowUpIds(request.user, FollowUp),
      ]);
      andFilters.push({
        $or: [
          { recordType: { $nin: ["deal", "followUp"] } },
          { recordType: "deal", recordId: { $in: dealIds } },
          { recordType: "followUp", recordId: { $in: followUpIds } },
        ],
      });
    } catch (error) {
      return next(error);
    }
  }

  if (request.query.search !== undefined) {
    if (typeof request.query.search !== "string" || request.query.search.length > MAX_SEARCH_LENGTH) {
      return response.status(400).json({
        status: "error",
        message: `Search must be a string of ${MAX_SEARCH_LENGTH} characters or fewer.`,
      });
    }
    const search = request.query.search.trim();
    if (search) {
      const searchRegex = new RegExp(escapeRegex(search), "i");
      let matchingUsers;
      try {
        matchingUsers = await User.find({
          workspace: request.user.workspace,
          name: searchRegex,
        }).select("_id").limit(1000).lean();
      } catch (error) {
        return next(error);
      }
      andFilters.push({ $or: [
        { description: searchRegex },
        { details: searchRegex },
        { actionType: searchRegex },
        { recordType: searchRegex },
        { changedFields: searchRegex },
        ...(matchingUsers.length ? [{ performedBy: { $in: matchingUsers.map((user) => user._id) } }] : []),
      ] });
    }
  }

  if (andFilters.length) filter.$and = andFilters;

  const pageResult = parsePositiveInteger(request.query.page, 1, "Page", 1_000_000);
  if (pageResult.error) {
    return response.status(400).json({ status: "error", message: pageResult.error });
  }
  const limitResult = parsePositiveInteger(request.query.limit, DEFAULT_LIMIT, "Limit", MAX_LIMIT);
  if (limitResult.error) {
    return response.status(400).json({ status: "error", message: limitResult.error });
  }

  const { value: page } = pageResult;
  const { value: limit } = limitResult;
  const skip = (page - 1) * limit;

  try {
    const [total, activities] = await Promise.all([
      Activity.countDocuments(filter),
      Activity.find(filter)
        .sort({ occurredAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .populate({
          path: "performedBy",
          select: "name",
          match: { workspace: request.user.workspace },
        })
        .lean(),
    ]);

    return response.status(200).json({
      activities,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    return next(error);
  }
}
