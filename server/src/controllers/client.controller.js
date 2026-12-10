import Client from "../models/Client.js";
import Contact from "../models/Contact.js";
import Contract from "../models/Contract.js";
import Deal from "../models/Deal.js";
import FollowUp from "../models/FollowUp.js";
import User from "../models/User.js";
import { recordActivity } from "../services/activityLog.service.js";
import { getTeamEmployeeIds } from "../services/teamAccess.service.js";
import { attachClientHealthScores } from "../services/clientHealth.service.js";
import {
  isValidObjectId,
  parseIsoDate,
  pickTextFields,
  sendNotFound,
} from "../utils/recordValidation.js";

const clientFields = {
  companyName: { label: "Company name", required: true, maxLength: 160 },
  email: { label: "Email", email: true, maxLength: 254 },
  phoneNumber: { label: "Phone number", maxLength: 50 },
  website: { label: "Website", maxLength: 2048 },
  address: { label: "Address", maxLength: 500 },
};

function invalidClientId(request) {
  return !isValidObjectId(request.params.clientId);
}

function populateAssignees(query, workspaceId) {
  return query.populate({
    path: "assignedEmployees",
    select: "name email role",
    match: { workspace: workspaceId },
  });
}

function parseEmployeeIds(value, label) {
  if (value === undefined) return { value: [] };
  if (!Array.isArray(value) || value.some((id) => typeof id !== "string" || !isValidObjectId(id))) {
    return { error: `${label} must be an array of valid employee IDs.` };
  }
  return { value: [...new Set(value)] };
}

function parseContractRenewalDate(body) {
  if (!Object.hasOwn(body, "contractRenewalDate")) return { provided: false };

  const value = body.contractRenewalDate;
  if (value === null || value === "") {
    return { provided: true, value: null };
  }
  if (typeof value !== "string" || !value.trim()) {
    return { error: "Contract renewal date must be a valid date string or null." };
  }
  const date = parseIsoDate(value);
  if (!date) {
    return { error: "Contract renewal date must be a valid date string or null." };
  }

  return { provided: true, value: date };
}

export async function createClient(request, response, next) {
  const { values, error } = pickTextFields(request.body, clientFields);
  if (error) {
    return response.status(400).json({ status: "error", message: error });
  }
  const renewalDate = parseContractRenewalDate(request.body);
  if (renewalDate.error) {
    return response.status(400).json({ status: "error", message: renewalDate.error });
  }

  try {
    const client = await Client.create({
      ...values,
      ...(renewalDate.provided ? { contractRenewalDate: renewalDate.value } : {}),
      workspace: request.user.workspace,
      createdBy: request.user._id,
      assignedEmployees: request.user.role === "admin" ? [] : [request.user._id],
    });
    await populateAssignees(client, request.user.workspace);
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "created",
      recordType: "client",
      recordId: client._id,
      changedFields: [
        ...Object.keys(values),
        ...(renewalDate.provided ? ["contractRenewalDate"] : []),
      ],
    });
    const [clientWithHealth] = await attachClientHealthScores(
      [client],
      request.user.workspace,
      request.user,
    );

    return response.status(201).json({ client: clientWithHealth });
  } catch (createError) {
    return next(createError);
  }
}

export async function listClients(request, response, next) {
  try {
    const clients = await populateAssignees(Client.find({ workspace: request.user.workspace }), request.user.workspace)
      .sort({ createdAt: -1 })
      .lean();
    const clientsWithHealth = await attachClientHealthScores(clients, request.user.workspace, request.user);

    return response.status(200).json({ clients: clientsWithHealth });
  } catch (error) {
    return next(error);
  }
}

export async function getClient(request, response, next) {
  if (invalidClientId(request)) return sendNotFound(response, "Client not found.");

  try {
    const client = await populateAssignees(Client.findOne({
      _id: request.params.clientId,
      workspace: request.user.workspace,
    }), request.user.workspace).lean();

    if (!client) return sendNotFound(response, "Client not found.");
    const [clientWithHealth] = await attachClientHealthScores([client], request.user.workspace, request.user);
    return response.status(200).json({ client: clientWithHealth });
  } catch (error) {
    return next(error);
  }
}

export async function updateClient(request, response, next) {
  if (invalidClientId(request)) return sendNotFound(response, "Client not found.");

  const { values, error: validationError } = pickTextFields(request.body, clientFields, {
    partial: true,
    allowEmpty: true,
  });
  if (validationError) {
    return response.status(400).json({ status: "error", message: validationError });
  }
  const renewalDate = parseContractRenewalDate(request.body);
  if (renewalDate.error) {
    return response.status(400).json({ status: "error", message: renewalDate.error });
  }
  if (renewalDate.provided) values.contractRenewalDate = renewalDate.value;
  if (Object.keys(values).length === 0) {
    return response.status(400).json({
      status: "error",
      message: "Provide at least one field to update.",
    });
  }

  try {
    const client = await populateAssignees(Client.findOneAndUpdate(
      { _id: request.params.clientId, workspace: request.user.workspace },
      { $set: values },
      { returnDocument: "after", runValidators: true },
    ), request.user.workspace).lean();

    if (!client) return sendNotFound(response, "Client not found.");
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "updated",
      recordType: "client",
      recordId: client._id,
      changedFields: Object.keys(values),
    });
    const [clientWithHealth] = await attachClientHealthScores([client], request.user.workspace, request.user);
    return response.status(200).json({ client: clientWithHealth });
  } catch (error) {
    return next(error);
  }
}

export async function updateClientAssignees(request, response, next) {
  if (invalidClientId(request)) return sendNotFound(response, "Client not found.");
  const body = request.body;
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => !["add", "remove"].includes(key))) {
    return response.status(400).json({ status: "error", message: "Provide employee ID arrays in add and/or remove." });
  }
  if (!Object.hasOwn(body, "add") && !Object.hasOwn(body, "remove")) {
    return response.status(400).json({ status: "error", message: "Provide at least one employee to add or remove." });
  }
  const add = parseEmployeeIds(body.add, "Add");
  const remove = parseEmployeeIds(body.remove, "Remove");
  if (add.error || remove.error) return response.status(400).json({ status: "error", message: add.error || remove.error });
  if (add.value.length > 0 && remove.value.length > 0) {
    return response.status(400).json({ status: "error", message: "Add and remove employees in separate requests." });
  }
  if (add.value.length === 0 && remove.value.length === 0) {
    return response.status(400).json({ status: "error", message: "Choose at least one employee to add or remove." });
  }
  if (add.value.some((id) => remove.value.includes(id))) {
    return response.status(400).json({ status: "error", message: "An employee cannot be added and removed in the same request." });
  }
  const changedIds = [...new Set([...add.value, ...remove.value])];

  try {
    const allowedIds = await getTeamEmployeeIds(request.user);
    if (allowedIds && changedIds.some((id) => !allowedIds.some((allowed) => allowed.toString() === id))) {
      return response.status(403).json({ status: "error", message: "You can assign clients only to yourself or employees on your teams." });
    }
    const employeeFilter = {
      _id: { $in: changedIds },
      workspace: request.user.workspace,
    };
    if (add.value.length > 0) employeeFilter.role = { $in: ["manager", "sales"] };
    const employees = await User.find(employeeFilter).select("_id").lean();
    if (employees.length !== changedIds.length) return sendNotFound(response, "Employee not found in this workspace.");

    const update = add.value.length
      ? { $addToSet: { assignedEmployees: { $each: add.value } } }
      : { $pull: { assignedEmployees: { $in: remove.value } } };
    const client = await Client.findOneAndUpdate(
      { _id: request.params.clientId, workspace: request.user.workspace },
      update,
      { returnDocument: "after", runValidators: true },
    );
    if (!client) return sendNotFound(response, "Client not found.");
    await populateAssignees(client, request.user.workspace);
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "updated",
      recordType: "client",
      recordId: client._id,
      changedFields: ["assignedEmployees"],
      description: "Client team assignments updated.",
    });
    const [clientWithHealth] = await attachClientHealthScores([client], request.user.workspace, request.user);
    return response.status(200).json({ client: clientWithHealth });
  } catch (error) {
    return next(error);
  }
}

export async function deleteClient(request, response, next) {
  if (invalidClientId(request)) return sendNotFound(response, "Client not found.");

  try {
    if (request.user.role === "manager") {
      const allowedEmployeeIds = await getTeamEmployeeIds(request.user);
      const allowedEmployeeSet = new Set(allowedEmployeeIds.map((id) => id.toString()));
      const linkedDealFilter = { workspace: request.user.workspace, client: request.params.clientId };
      const allDealRecords = await Deal.find(linkedDealFilter).select("_id assignedEmployees createdBy").lean();
      const allDealIds = allDealRecords.map((deal) => deal._id);
      const hasOtherTeamDeal = allDealRecords.some((deal) => {
        const assigned = deal.assignedEmployees || [];
        return assigned.length
          ? assigned.some((id) => !allowedEmployeeSet.has(id.toString()))
          : !allowedEmployeeSet.has(deal.createdBy.toString());
      });
      const linkedFollowUpFilter = { $or: [{ client: request.params.clientId }, { deal: { $in: allDealIds } }] };
      const allFollowUps = await FollowUp.find({ workspace: request.user.workspace, ...linkedFollowUpFilter }).select("assignedEmployees createdBy").lean();
      const hasOtherTeamFollowUp = allFollowUps.some((followUp) => {
        const assigned = followUp.assignedEmployees || [];
        return assigned.length
          ? assigned.some((id) => !allowedEmployeeSet.has(id.toString()))
          : !allowedEmployeeSet.has(followUp.createdBy.toString());
      });
      if (hasOtherTeamDeal || hasOtherTeamFollowUp) {
        return response.status(403).json({ status: "error", message: "This shared client has deals or follow-ups assigned outside your teams. Ask a workspace admin to delete it." });
      }
    }
    const client = await Client.findOneAndDelete({
      _id: request.params.clientId,
      workspace: request.user.workspace,
    });

    if (!client) return sendNotFound(response, "Client not found.");

    const dealIds = await Deal.distinct("_id", {
      client: client._id,
      workspace: request.user.workspace,
    });
    await FollowUp.deleteMany({
      workspace: request.user.workspace,
      $or: [{ client: client._id }, { deal: { $in: dealIds } }],
    });

    await Contact.deleteMany({
      client: client._id,
      workspace: request.user.workspace,
    });
    await Contract.deleteMany({
      client: client._id,
      workspace: request.user.workspace,
    });
    await Deal.deleteMany({
      client: client._id,
      workspace: request.user.workspace,
    });
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "deleted",
      recordType: "client",
      recordId: client._id,
      description: "Client deleted with its related records.",
    });

    return response.status(200).json({
      message: "Client and its related contacts, contracts, deals, and follow-ups deleted.",
    });
  } catch (error) {
    return next(error);
  }
}
