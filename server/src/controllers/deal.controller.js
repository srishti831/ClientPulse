import Client from "../models/Client.js";
import Deal from "../models/Deal.js";
import FollowUp from "../models/FollowUp.js";
import { recordActivity } from "../services/activityLog.service.js";
import { DEAL_STAGES } from "../constants/dealStages.js";
import { isValidObjectId, parseIsoDate, sendNotFound } from "../utils/recordValidation.js";
import { getRecordAccessFilter, getTeamEmployeeIds, validateAssignedEmployees } from "../services/teamAccess.service.js";

function parseDealFields(body, { partial = false } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "A JSON object is required." };
  }

  const fields = ["title", "client", "dealValue", "expectedClosingDate", "status", "assignedEmployees"];
  const values = {};

  if (!partial) {
    for (const field of ["title", "client", "dealValue", "expectedClosingDate"]) {
      if (!Object.hasOwn(body, field)) {
        return { error: `${field} is required.` };
      }
    }
  }

  for (const field of fields) {
    if (!Object.hasOwn(body, field)) continue;
    const value = body[field];

    if (field === "title") {
      if (typeof value !== "string" || !value.trim() || value.trim().length > 200) {
        return { error: "Title must be a non-empty string up to 200 characters." };
      }
      values.title = value.trim();
      continue;
    }

    if (field === "client") {
      if (typeof value !== "string" || !isValidObjectId(value)) {
        return { error: "Client must be a valid client ID." };
      }
      values.client = value;
      continue;
    }

    if (field === "dealValue") {
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        return { error: "Deal value must be a non-negative number." };
      }
      values.dealValue = value;
      continue;
    }

    if (field === "expectedClosingDate") {
      const date = parseIsoDate(value);
      if (!date) {
        return { error: "Expected closing date must be a valid date." };
      }
      values.expectedClosingDate = date;
      continue;
    }

    if (field === "status") {
      if (typeof value !== "string" || !DEAL_STAGES.includes(value)) {
        return { error: `Status must be one of: ${DEAL_STAGES.join(", ")}.` };
      }
      values.status = value;
      continue;
    }

    if (field === "assignedEmployees") {
      if (!Array.isArray(value) || value.some((id) => typeof id !== "string" || !isValidObjectId(id))) {
        return { error: "Assigned employees must be an array of valid employee IDs." };
      }
      values.assignedEmployees = [...new Set(value)];
    }
  }

  if (partial && Object.keys(values).length === 0) {
    return { error: "Provide at least one field to update." };
  }

  return { values };
}

function invalidDealId(request) {
  return !isValidObjectId(request.params.dealId);
}

function workspaceClientDetails(workspaceId) {
  return {
    path: "client",
    select: "companyName",
    match: { workspace: workspaceId },
  };
}

export async function createDeal(request, response, next) {
  const { values, error } = parseDealFields(request.body);
  if (error) return response.status(400).json({ status: "error", message: error });

  try {
    if (!Object.hasOwn(request.body, "assignedEmployees") && request.user.role === "admin") {
      values.assignedEmployees = [];
    } else {
      const assignment = await validateAssignedEmployees(
        request.user,
        values.assignedEmployees ?? [request.user._id.toString()],
        { fieldProvided: true },
      );
      if (assignment.error) return response.status(assignment.statusCode ?? 400).json({ status: "error", message: assignment.error });
      values.assignedEmployees = assignment.values;
    }
    const client = await Client.findOne({
      _id: values.client,
      workspace: request.user.workspace,
    }).select("_id");

    if (!client) return sendNotFound(response, "Client not found.");

    const deal = await Deal.create({
      ...values,
      client: client._id,
      workspace: request.user.workspace,
      createdBy: request.user._id,
      assignedEmployees: values.assignedEmployees,
    });
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "created",
      recordType: "deal",
      recordId: deal._id,
      changedFields: Object.keys(values),
    });

    await deal.populate(workspaceClientDetails(request.user.workspace));
    await deal.populate({ path: "assignedEmployees", select: "name email role", match: { workspace: request.user.workspace } });
    return response.status(201).json({ deal });
  } catch (error) {
    return next(error);
  }
}

export async function listDeals(request, response, next) {
  try {
    const filter = await getRecordAccessFilter(request.user);
    const deals = await Deal.find(filter)
      .sort({ createdAt: -1 })
      .populate(workspaceClientDetails(request.user.workspace))
      .populate({ path: "assignedEmployees", select: "name email role", match: { workspace: request.user.workspace } })
      .lean();

    return response.status(200).json({ deals });
  } catch (error) {
    return next(error);
  }
}

export async function getDeal(request, response, next) {
  if (invalidDealId(request)) return sendNotFound(response, "Deal not found.");

  try {
    const filter = await getRecordAccessFilter(request.user);
    const deal = await Deal.findOne({
      _id: request.params.dealId,
      ...filter,
    })
      .populate(workspaceClientDetails(request.user.workspace))
      .populate({ path: "assignedEmployees", select: "name email role", match: { workspace: request.user.workspace } })
      .lean();

    if (!deal) return sendNotFound(response, "Deal not found.");
    return response.status(200).json({ deal });
  } catch (error) {
    return next(error);
  }
}

export async function updateDeal(request, response, next) {
  if (invalidDealId(request)) return sendNotFound(response, "Deal not found.");

  const { values, error } = parseDealFields(request.body, { partial: true });
  if (error) return response.status(400).json({ status: "error", message: error });

  try {
    const accessFilter = await getRecordAccessFilter(request.user);
    const assignment = await validateAssignedEmployees(
      request.user,
      values.assignedEmployees,
      { fieldProvided: Object.hasOwn(values, "assignedEmployees") },
    );
    if (assignment.error) return response.status(assignment.statusCode ?? 400).json({ status: "error", message: assignment.error });
    if (assignment.values) {
      values.assignedEmployees = assignment.values;
      if (request.user.role === "manager") {
        const [existing, allowedIds] = await Promise.all([
          Deal.findOne({ _id: request.params.dealId, ...accessFilter }).select("assignedEmployees").lean(),
          getTeamEmployeeIds(request.user),
        ]);
        if (!existing) return sendNotFound(response, "Deal not found.");
        const allowed = new Set(allowedIds.map((id) => id.toString()));
        const otherTeamAssignments = (existing.assignedEmployees || []).filter((id) => !allowed.has(id.toString()));
        values.assignedEmployees = [...new Map([...values.assignedEmployees, ...otherTeamAssignments].map((id) => [id.toString(), id])).values()];
      }
    }
    if (values.client) {
      const client = await Client.exists({
        _id: values.client,
        workspace: request.user.workspace,
      });
      if (!client) return sendNotFound(response, "Client not found.");
    }

    const deal = await Deal.findOneAndUpdate(
      { _id: request.params.dealId, ...accessFilter },
      { $set: values },
      { returnDocument: "after", runValidators: true },
    )
      .populate(workspaceClientDetails(request.user.workspace))
      .populate({ path: "assignedEmployees", select: "name email role", match: { workspace: request.user.workspace } })
      .lean();

    if (!deal) return sendNotFound(response, "Deal not found.");
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "updated",
      recordType: "deal",
      recordId: deal._id,
      changedFields: Object.keys(values),
      description: Object.hasOwn(values, "status")
        ? "Deal stage updated."
        : undefined,
    });
    return response.status(200).json({ deal });
  } catch (error) {
    return next(error);
  }
}

export async function deleteDeal(request, response, next) {
  if (invalidDealId(request)) return sendNotFound(response, "Deal not found.");

  try {
    const accessFilter = await getRecordAccessFilter(request.user);
    if (request.user.role === "manager") {
      const [existing, allowedIds] = await Promise.all([
        Deal.findOne({ _id: request.params.dealId, ...accessFilter }).select("assignedEmployees createdBy").lean(),
        getTeamEmployeeIds(request.user),
      ]);
      if (!existing) return sendNotFound(response, "Deal not found.");
      const allowed = new Set(allowedIds.map((id) => id.toString()));
      const hasOutsideAssignee = (record) => {
        const assigned = record.assignedEmployees || [];
        return assigned.length
          ? assigned.some((id) => !allowed.has(id.toString()))
          : !allowed.has(record.createdBy.toString());
      };
      if (hasOutsideAssignee(existing)) {
        return response.status(403).json({ status: "error", message: "This deal is also assigned outside your teams. Ask a workspace admin to delete it." });
      }
      const linkedFollowUps = await FollowUp.find({ deal: request.params.dealId, workspace: request.user.workspace })
        .select("assignedEmployees createdBy")
        .lean();
      if (linkedFollowUps.some(hasOutsideAssignee)) {
        return response.status(403).json({ status: "error", message: "This deal has follow-ups assigned outside your teams. Ask a workspace admin to delete it." });
      }
    }
    const deal = await Deal.findOneAndDelete({
      _id: request.params.dealId,
      ...accessFilter,
    });

    if (!deal) return sendNotFound(response, "Deal not found.");
    await FollowUp.deleteMany({
      deal: deal._id,
      workspace: request.user.workspace,
    });
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "deleted",
      recordType: "deal",
      recordId: deal._id,
      description: "Deal deleted with its linked follow-ups.",
    });
    return response.status(200).json({ message: "Deal deleted." });
  } catch (error) {
    return next(error);
  }
}
