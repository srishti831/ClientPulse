import Client from "../models/Client.js";
import Contract, { CONTRACT_STATUSES } from "../models/Contract.js";
import { recordActivity } from "../services/activityLog.service.js";
import { isValidObjectId, sendNotFound } from "../utils/recordValidation.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_CONTRACT_DATE_PATTERN =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

function startOfUtcDay(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function parseDate(value, field) {
  if (
    typeof value !== "string" ||
    !ISO_CONTRACT_DATE_PATTERN.test(value)
  ) {
    return { error: `${field} must be a valid date string.` };
  }
  const date = new Date(value);
  if (
    Number.isNaN(date.getTime()) ||
    new Date(`${value.slice(0, 10)}T00:00:00.000Z`).toISOString().slice(0, 10) !==
      value.slice(0, 10)
  ) {
    return { error: `${field} must be a valid date string.` };
  }
  return { value: date };
}

function parseContractBody(body, { partial = false } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "A JSON object is required." };
  }

  const values = {};
  const fields = ["contractName", "client", "startDate", "endDate", "renewalDate", "value", "status"];

  if (!partial) {
    for (const field of ["contractName", "client", "startDate", "endDate", "renewalDate", "value"]) {
      if (!Object.hasOwn(body, field)) return { error: `${field} is required.` };
    }
  }

  for (const field of fields) {
    if (!Object.hasOwn(body, field)) continue;
    const value = body[field];

    if (field === "contractName") {
      if (typeof value !== "string" || !value.trim() || value.trim().length > 200) {
        return { error: "Contract name must be a non-empty string up to 200 characters." };
      }
      values.contractName = value.trim();
    } else if (field === "client") {
      if (typeof value !== "string" || !isValidObjectId(value)) {
        return { error: "Client must be a valid client ID." };
      }
      values.client = value;
    } else if (["startDate", "endDate", "renewalDate"].includes(field)) {
      const parsedDate = parseDate(value, field);
      if (parsedDate.error) return parsedDate;
      values[field] = parsedDate.value;
    } else if (field === "value") {
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        return { error: "Contract value must be a non-negative number." };
      }
      values.value = value;
    } else if (field === "status") {
      if (typeof value !== "string" || !CONTRACT_STATUSES.includes(value)) {
        return { error: `Status must be one of: ${CONTRACT_STATUSES.join(", ")}.` };
      }
      values.status = value;
    }
  }

  if (partial && Object.keys(values).length === 0) {
    return { error: "Provide at least one field to update." };
  }

  return { values };
}

function validateDateOrder({ startDate, endDate, renewalDate }) {
  if (startDate > endDate) {
    return { error: "End date must be on or after the start date." };
  }
  if (renewalDate < startDate) {
    return { error: "Renewal date must be on or after the start date." };
  }
  return {};
}

function populateClient(query, workspaceId) {
  return query.populate({
    path: "client",
    select: "companyName",
    match: { workspace: workspaceId },
  });
}

function invalidContractId(request) {
  return !isValidObjectId(request.params.contractId);
}

export async function createContract(request, response, next) {
  const { values, error } = parseContractBody(request.body);
  if (error) return response.status(400).json({ status: "error", message: error });

  const dateError = validateDateOrder(values);
  if (dateError.error) {
    return response.status(400).json({ status: "error", message: dateError.error });
  }

  try {
    const client = await Client.findOne({
      _id: values.client,
      workspace: request.user.workspace,
    }).select("_id");
    if (!client) return sendNotFound(response, "Client not found.");

    const contract = await Contract.create({
      ...values,
      client: client._id,
      workspace: request.user.workspace,
      createdBy: request.user._id,
    });
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "created",
      recordType: "contract",
      recordId: contract._id,
      changedFields: Object.keys(values),
    });
    await contract.populate({
      path: "client",
      select: "companyName",
      match: { workspace: request.user.workspace },
    });

    return response.status(201).json({ contract });
  } catch (error) {
    return next(error);
  }
}

export async function listContracts(request, response, next) {
  try {
    const contracts = await populateClient(
      Contract.find({ workspace: request.user.workspace }).sort({ renewalDate: 1 }),
      request.user.workspace,
    ).lean();

    return response.status(200).json({ contracts });
  } catch (error) {
    return next(error);
  }
}

export async function listUpcomingRenewals(request, response, next) {
  const days = request.query.days === undefined ? 30 : Number(request.query.days);
  if (!Number.isInteger(days) || days < 1 || days > 365) {
    return response.status(400).json({
      status: "error",
      message: "Days must be an integer between 1 and 365.",
    });
  }

  try {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const endOfWindowExclusive = new Date(today.getTime() + (days + 1) * DAY_MS);
    const contracts = await populateClient(
      Contract.find({
        workspace: request.user.workspace,
        status: "active",
        renewalDate: { $gte: today, $lt: endOfWindowExclusive },
      }).sort({ renewalDate: 1 }),
      request.user.workspace,
    ).lean();

    return response.status(200).json({
      days,
      renewals: contracts.map((contract) => ({
        ...contract,
        daysUntilRenewal: Math.floor(
          (startOfUtcDay(contract.renewalDate).getTime() - today.getTime()) / DAY_MS,
        ),
      })),
    });
  } catch (error) {
    return next(error);
  }
}

export async function getContract(request, response, next) {
  if (invalidContractId(request)) return sendNotFound(response, "Contract not found.");

  try {
    const contract = await populateClient(
      Contract.findOne({
        _id: request.params.contractId,
        workspace: request.user.workspace,
      }),
      request.user.workspace,
    ).lean();

    if (!contract) return sendNotFound(response, "Contract not found.");
    return response.status(200).json({ contract });
  } catch (error) {
    return next(error);
  }
}

export async function updateContract(request, response, next) {
  if (invalidContractId(request)) return sendNotFound(response, "Contract not found.");

  const { values, error } = parseContractBody(request.body, { partial: true });
  if (error) return response.status(400).json({ status: "error", message: error });

  try {
    const existing = await Contract.findOne({
      _id: request.params.contractId,
      workspace: request.user.workspace,
    });
    if (!existing) return sendNotFound(response, "Contract not found.");

    if (values.client) {
      const client = await Client.exists({
        _id: values.client,
        workspace: request.user.workspace,
      });
      if (!client) return sendNotFound(response, "Client not found.");
    }

    const dateError = validateDateOrder({
      startDate: values.startDate ?? existing.startDate,
      endDate: values.endDate ?? existing.endDate,
      renewalDate: values.renewalDate ?? existing.renewalDate,
    });
    if (dateError.error) {
      return response.status(400).json({ status: "error", message: dateError.error });
    }

    const contract = await populateClient(
      Contract.findOneAndUpdate(
        { _id: existing._id, workspace: request.user.workspace },
        { $set: values },
        { returnDocument: "after", runValidators: true },
      ),
      request.user.workspace,
    ).lean();

    if (!contract) return sendNotFound(response, "Contract not found.");
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "updated",
      recordType: "contract",
      recordId: contract._id,
      changedFields: Object.keys(values),
    });
    return response.status(200).json({ contract });
  } catch (error) {
    return next(error);
  }
}

export async function deleteContract(request, response, next) {
  if (invalidContractId(request)) return sendNotFound(response, "Contract not found.");

  try {
    const contract = await Contract.findOneAndDelete({
      _id: request.params.contractId,
      workspace: request.user.workspace,
    });

    if (!contract) return sendNotFound(response, "Contract not found.");
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "deleted",
      recordType: "contract",
      recordId: contract._id,
    });
    return response.status(200).json({ message: "Contract deleted." });
  } catch (error) {
    return next(error);
  }
}
