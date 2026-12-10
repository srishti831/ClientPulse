import Client from "../models/Client.js";
import Deal from "../models/Deal.js";
import FollowUp, { FOLLOW_UP_STATUSES } from "../models/FollowUp.js";
import { recordActivity } from "../services/activityLog.service.js";
import { getRecordAccessFilter, getTeamEmployeeIds, validateAssignedEmployees } from "../services/teamAccess.service.js";
import {
  isValidObjectId,
  parseIsoDate,
  pickTextFields,
  sendNotFound,
} from "../utils/recordValidation.js";

const textFields = {
  title: { label: "Title", required: true, maxLength: 200 },
  notes: { label: "Notes", maxLength: 5000 },
};

function parseDueDate(value) {
  return parseIsoDate(value);
}

function startOfUtcDay(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function formatFollowUp(followUp, now = new Date()) {
  const value = typeof followUp.toObject === "function" ? followUp.toObject() : followUp;
  return {
    ...value,
    isOverdue: value.status === "pending" && value.dueDate < startOfUtcDay(now),
  };
}

function targetPopulateOptions(workspaceId) {
  return [
    { path: "client", select: "companyName", match: { workspace: workspaceId } },
    { path: "deal", select: "title status dealValue", match: { workspace: workspaceId } },
    { path: "assignedEmployees", select: "name email role", match: { workspace: workspaceId } },
  ];
}

function populateTargets(query, workspaceId) {
  for (const options of targetPopulateOptions(workspaceId)) {
    query.populate(options);
  }
  return query;
}

function invalidFollowUpId(request) {
  return !isValidObjectId(request.params.followUpId);
}

function validateCreateBody(body) {
  const textResult = pickTextFields(body, textFields);
  if (textResult.error) return textResult;

  if (!Object.hasOwn(body, "dueDate")) return { error: "Due date is required." };
  const dueDate = parseDueDate(body.dueDate);
  if (!dueDate) return { error: "Due date must be a valid date string." };

  const hasClient = Object.hasOwn(body, "client");
  const hasDeal = Object.hasOwn(body, "deal");
  if (hasClient === hasDeal) {
    return { error: "Provide exactly one of client or deal." };
  }

  const targetId = body[hasClient ? "client" : "deal"];
  if (typeof targetId !== "string" || !isValidObjectId(targetId)) {
    return { error: `${hasClient ? "Client" : "Deal"} must be a valid ID.` };
  }

  const status = body.status ?? "pending";
  if (typeof status !== "string" || !FOLLOW_UP_STATUSES.includes(status)) {
    return { error: `Status must be one of: ${FOLLOW_UP_STATUSES.join(", ")}.` };
  }

  return {
    values: {
      ...textResult.values,
      dueDate,
      status,
      ...(hasClient ? { client: targetId } : { deal: targetId }),
      ...(Object.hasOwn(body, "assignedEmployees") ? { assignedEmployees: body.assignedEmployees } : {}),
    },
  };
}

function validateUpdateBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "A JSON object is required." };
  }
  if (Object.hasOwn(body, "client") || Object.hasOwn(body, "deal")) {
    return { error: "The follow-up's client or deal cannot be changed." };
  }

  const values = {};
  const textResult = pickTextFields(body, textFields, { partial: true, allowEmpty: true });
  if (textResult.error) return textResult;
  Object.assign(values, textResult.values);

  if (Object.hasOwn(body, "dueDate")) {
    const dueDate = parseDueDate(body.dueDate);
    if (!dueDate) return { error: "Due date must be a valid date string." };
    values.dueDate = dueDate;
  }

  if (Object.hasOwn(body, "status")) {
    if (typeof body.status !== "string" || !FOLLOW_UP_STATUSES.includes(body.status)) {
      return { error: `Status must be one of: ${FOLLOW_UP_STATUSES.join(", ")}.` };
    }
    values.status = body.status;
  }

  if (Object.hasOwn(body, "assignedEmployees")) {
    if (!Array.isArray(body.assignedEmployees) || body.assignedEmployees.some((id) => typeof id !== "string" || !isValidObjectId(id))) {
      return { error: "Assigned employees must be an array of valid employee IDs." };
    }
    values.assignedEmployees = [...new Set(body.assignedEmployees)];
  }

  if (Object.keys(values).length === 0) {
    return { error: "Provide at least one field to update." };
  }

  return { values };
}

export async function createFollowUp(request, response, next) {
  const { values, error } = validateCreateBody(request.body);
  if (error) return response.status(400).json({ status: "error", message: error });

  try {
    const targetField = values.client ? "client" : "deal";
    const targetFilter = targetField === "deal"
      ? await getRecordAccessFilter(request.user)
      : { workspace: request.user.workspace };
    const targetModel = targetField === "client" ? Client : Deal;
    const target = await targetModel.findOne({ _id: values[targetField], ...targetFilter }).select("_id");
    if (!target) {
      return sendNotFound(response, `${targetField === "client" ? "Client" : "Deal"} not found.`);
    }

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

    const followUp = await FollowUp.create({
      ...values,
      [targetField]: target._id,
      workspace: request.user.workspace,
      createdBy: request.user._id,
      assignedEmployees: values.assignedEmployees,
    });
    await followUp.populate(targetPopulateOptions(request.user.workspace));
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "created",
      recordType: "followUp",
      recordId: followUp._id,
      changedFields: Object.keys(values),
    });

    return response.status(201).json({ followUp: formatFollowUp(followUp) });
  } catch (error) {
    return next(error);
  }
}

export async function listFollowUps(request, response, next) {
  if (request.query.status !== undefined) {
    if (!FOLLOW_UP_STATUSES.includes(request.query.status)) {
      return response.status(400).json({
        status: "error",
        message: `Status must be one of: ${FOLLOW_UP_STATUSES.join(", ")}.`,
      });
    }
  }

  try {
    const accessFilter = await getRecordAccessFilter(request.user);
    const followUps = await populateTargets(
      FollowUp.find({ ...accessFilter, ...(request.query.status ? { status: request.query.status } : {}) }).sort({ dueDate: 1, createdAt: -1 }),
      request.user.workspace,
    ).lean();
    const now = new Date();

    return response.status(200).json({
      followUps: followUps.map((followUp) => formatFollowUp(followUp, now)),
    });
  } catch (error) {
    return next(error);
  }
}

export async function listOverdueFollowUps(request, response, next) {
  try {
    const accessFilter = await getRecordAccessFilter(request.user);
    const today = startOfUtcDay(new Date());
    const followUps = await populateTargets(
      FollowUp.find({
        ...accessFilter,
        status: "pending",
        dueDate: { $lt: today },
      }).sort({ dueDate: 1 }),
      request.user.workspace,
    ).lean();

    return response.status(200).json({
      followUps: followUps.map((followUp) => ({ ...followUp, isOverdue: true })),
    });
  } catch (error) {
    return next(error);
  }
}

export async function getFollowUp(request, response, next) {
  if (invalidFollowUpId(request)) return sendNotFound(response, "Follow-up not found.");

  try {
    const accessFilter = await getRecordAccessFilter(request.user);
    const followUp = await populateTargets(
      FollowUp.findOne({
        _id: request.params.followUpId,
        ...accessFilter,
      }),
      request.user.workspace,
    ).lean();

    if (!followUp) return sendNotFound(response, "Follow-up not found.");
    return response.status(200).json({ followUp: formatFollowUp(followUp) });
  } catch (error) {
    return next(error);
  }
}

async function updateFollowUpStatus(request, response, next, status) {
  if (invalidFollowUpId(request)) return sendNotFound(response, "Follow-up not found.");

  try {
    const accessFilter = await getRecordAccessFilter(request.user);
    const followUp = await populateTargets(
      FollowUp.findOneAndUpdate(
        { _id: request.params.followUpId, ...accessFilter },
        { $set: { status } },
        { returnDocument: "after", runValidators: true },
      ),
      request.user.workspace,
    ).lean();

    if (!followUp) return sendNotFound(response, "Follow-up not found.");
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "updated",
      recordType: "followUp",
      recordId: followUp._id,
      changedFields: ["status"],
      description: status === "completed" ? "Follow-up completed." : "Follow-up reopened.",
    });
    return response.status(200).json({ followUp: formatFollowUp(followUp) });
  } catch (error) {
    return next(error);
  }
}

export async function updateFollowUp(request, response, next) {
  if (invalidFollowUpId(request)) return sendNotFound(response, "Follow-up not found.");

  const { values, error } = validateUpdateBody(request.body);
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
          FollowUp.findOne({ _id: request.params.followUpId, ...accessFilter }).select("assignedEmployees").lean(),
          getTeamEmployeeIds(request.user),
        ]);
        if (!existing) return sendNotFound(response, "Follow-up not found.");
        const allowed = new Set(allowedIds.map((id) => id.toString()));
        const otherTeamAssignments = (existing.assignedEmployees || []).filter((id) => !allowed.has(id.toString()));
        values.assignedEmployees = [...new Map([...values.assignedEmployees, ...otherTeamAssignments].map((id) => [id.toString(), id])).values()];
      }
    }
    const followUp = await populateTargets(
      FollowUp.findOneAndUpdate(
        { _id: request.params.followUpId, ...accessFilter },
        { $set: values },
        { returnDocument: "after", runValidators: true },
      ),
      request.user.workspace,
    ).lean();

    if (!followUp) return sendNotFound(response, "Follow-up not found.");
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "updated",
      recordType: "followUp",
      recordId: followUp._id,
      changedFields: Object.keys(values),
      description: values.status === "completed"
        ? "Follow-up completed."
        : values.status === "pending"
          ? "Follow-up reopened."
          : undefined,
    });
    return response.status(200).json({ followUp: formatFollowUp(followUp) });
  } catch (error) {
    return next(error);
  }
}

export function completeFollowUp(request, response, next) {
  return updateFollowUpStatus(request, response, next, "completed");
}

export async function deleteFollowUp(request, response, next) {
  if (invalidFollowUpId(request)) return sendNotFound(response, "Follow-up not found.");

  try {
    const accessFilter = await getRecordAccessFilter(request.user);
    if (request.user.role === "manager") {
      const [existing, allowedIds] = await Promise.all([
        FollowUp.findOne({ _id: request.params.followUpId, ...accessFilter }).select("assignedEmployees createdBy").lean(),
        getTeamEmployeeIds(request.user),
      ]);
      if (!existing) return sendNotFound(response, "Follow-up not found.");
      const allowed = new Set(allowedIds.map((id) => id.toString()));
      const assigned = existing.assignedEmployees || [];
      const hasOutsideAssignee = assigned.length
        ? assigned.some((id) => !allowed.has(id.toString()))
        : !allowed.has(existing.createdBy.toString());
      if (hasOutsideAssignee) {
        return response.status(403).json({ status: "error", message: "This follow-up is also assigned outside your teams. Ask a workspace admin to delete it." });
      }
    }
    const followUp = await FollowUp.findOneAndDelete({
      _id: request.params.followUpId,
      ...accessFilter,
    });

    if (!followUp) return sendNotFound(response, "Follow-up not found.");
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "deleted",
      recordType: "followUp",
      recordId: followUp._id,
    });
    return response.status(200).json({ message: "Follow-up deleted." });
  } catch (error) {
    return next(error);
  }
}
