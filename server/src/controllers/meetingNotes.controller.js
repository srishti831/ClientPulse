import Client from "../models/Client.js";
import { recordActivity } from "../services/activityLog.service.js";
import { generateMeetingNotes, MeetingNotesError } from "../services/meetingNotes.service.js";
import { isValidObjectId, sendNotFound } from "../utils/recordValidation.js";

const MAX_NOTES_BYTES = 48 * 1024;
const MAX_SUMMARY_LENGTH = 1200;

function validClientId(request) {
  return isValidObjectId(request.params.clientId);
}

export async function generateClientMeetingNotes(request, response, next) {
  if (!validClientId(request)) return sendNotFound(response, "Client not found.");
  const notes = request.body?.notes;
  if (typeof notes !== "string" || !notes.trim()) {
    return response.status(400).json({ status: "error", message: "Paste meeting notes before generating a summary." });
  }
  if (Buffer.byteLength(notes, "utf8") > MAX_NOTES_BYTES) {
    return response.status(413).json({ status: "error", message: "Meeting notes must be 48 KB or smaller." });
  }

  try {
    const client = await Client.findOne({
      _id: request.params.clientId,
      workspace: request.user.workspace,
    }).select("companyName").lean();
    if (!client) return sendNotFound(response, "Client not found.");

    const result = await generateMeetingNotes({ notes: notes.trim(), clientName: client.companyName });
    return response.status(200).json({ meetingNotes: result });
  } catch (error) {
    if (error instanceof MeetingNotesError) {
      return response.status(error.statusCode).json({ status: "error", message: error.message });
    }
    return next(error);
  }
}

export async function saveClientMeetingSummary(request, response, next) {
  if (!validClientId(request)) return sendNotFound(response, "Client not found.");
  const summary = request.body?.summary;
  if (typeof summary !== "string" || !summary.trim()) {
    return response.status(400).json({ status: "error", message: "A meeting summary is required." });
  }
  const normalizedSummary = summary.trim();
  if (normalizedSummary.length > MAX_SUMMARY_LENGTH) {
    return response.status(400).json({ status: "error", message: `Meeting summary must be ${MAX_SUMMARY_LENGTH} characters or fewer.` });
  }

  try {
    const client = await Client.findOne({
      _id: request.params.clientId,
      workspace: request.user.workspace,
    }).select("_id").lean();
    if (!client) return sendNotFound(response, "Client not found.");

    const activity = await recordActivity({
      workspace: request.user.workspace,
      performedBy: request.user._id,
      actionType: "noteAdded",
      recordType: "client",
      recordId: client._id,
      description: "Meeting summary saved.",
      details: normalizedSummary,
    });
    await activity.populate({ path: "performedBy", select: "name", match: { workspace: request.user.workspace } });
    return response.status(201).json({ activity });
  } catch (error) {
    return next(error);
  }
}

