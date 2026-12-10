import Client from "../models/Client.js";
import Contact from "../models/Contact.js";
import { recordActivity } from "../services/activityLog.service.js";
import {
  isValidObjectId,
  pickTextFields,
  sendNotFound,
} from "../utils/recordValidation.js";

const contactFields = {
  name: { label: "Name", required: true, maxLength: 120 },
  email: { label: "Email", email: true, maxLength: 254 },
  phoneNumber: { label: "Phone number", maxLength: 50 },
  jobTitle: { label: "Job title", maxLength: 120 },
};

function invalidClientId(request) {
  return !isValidObjectId(request.params.clientId);
}

async function findClientInWorkspace(request) {
  if (invalidClientId(request)) return null;

  return Client.findOne({
    _id: request.params.clientId,
    workspace: request.user.workspace,
  });
}

export async function createContact(request, response, next) {
  try {
    const client = await findClientInWorkspace(request);
    if (!client) return sendNotFound(response, "Client not found.");

    const { values, error } = pickTextFields(request.body, contactFields);
    if (error) {
      return response.status(400).json({ status: "error", message: error });
    }

    const contact = await Contact.create({
      ...values,
      client: client._id,
      workspace: request.user.workspace,
      createdBy: request.user._id,
    });
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "created",
      recordType: "contact",
      recordId: contact._id,
      changedFields: Object.keys(values),
    });

    return response.status(201).json({ contact });
  } catch (error) {
    return next(error);
  }
}

export async function listContacts(request, response, next) {
  try {
    const client = await findClientInWorkspace(request);
    if (!client) return sendNotFound(response, "Client not found.");

    const contacts = await Contact.find({
      client: client._id,
      workspace: request.user.workspace,
    })
      .sort({ createdAt: -1 })
      .lean();

    return response.status(200).json({ contacts });
  } catch (error) {
    return next(error);
  }
}

export async function getContact(request, response, next) {
  if (!isValidObjectId(request.params.contactId)) {
    return sendNotFound(response, "Contact not found.");
  }

  try {
    const client = await findClientInWorkspace(request);
    if (!client) return sendNotFound(response, "Client not found.");

    const contact = await Contact.findOne({
      _id: request.params.contactId,
      client: client._id,
      workspace: request.user.workspace,
    }).lean();

    if (!contact) return sendNotFound(response, "Contact not found.");
    return response.status(200).json({ contact });
  } catch (error) {
    return next(error);
  }
}

export async function updateContact(request, response, next) {
  if (!isValidObjectId(request.params.contactId)) {
    return sendNotFound(response, "Contact not found.");
  }

  const { values, error: validationError } = pickTextFields(request.body, contactFields, {
    partial: true,
  });
  if (validationError) {
    return response.status(400).json({ status: "error", message: validationError });
  }

  try {
    const client = await findClientInWorkspace(request);
    if (!client) return sendNotFound(response, "Client not found.");

    const contact = await Contact.findOneAndUpdate(
      {
        _id: request.params.contactId,
        client: client._id,
        workspace: request.user.workspace,
      },
      { $set: values },
      { returnDocument: "after", runValidators: true },
    ).lean();

    if (!contact) return sendNotFound(response, "Contact not found.");
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "updated",
      recordType: "contact",
      recordId: contact._id,
      changedFields: Object.keys(values),
    });
    return response.status(200).json({ contact });
  } catch (error) {
    return next(error);
  }
}

export async function deleteContact(request, response, next) {
  if (!isValidObjectId(request.params.contactId)) {
    return sendNotFound(response, "Contact not found.");
  }

  try {
    const client = await findClientInWorkspace(request);
    if (!client) return sendNotFound(response, "Client not found.");

    const contact = await Contact.findOneAndDelete({
      _id: request.params.contactId,
      client: client._id,
      workspace: request.user.workspace,
    });

    if (!contact) return sendNotFound(response, "Contact not found.");
    await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "deleted",
      recordType: "contact",
      recordId: contact._id,
    });
    return response.status(200).json({ message: "Contact deleted." });
  } catch (error) {
    return next(error);
  }
}
