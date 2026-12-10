import Client from "../models/Client.js";
import Deal from "../models/Deal.js";
import FollowUp from "../models/FollowUp.js";
import { generateFollowUpMessage } from "../services/followUpMessage.service.js";
import { MeetingNotesError } from "../services/meetingNotes.service.js";
import { getRecordAccessFilter } from "../services/teamAccess.service.js";
import { isValidObjectId, sendNotFound } from "../utils/recordValidation.js";

const ALLOWED_TONES = ["professional", "friendly", "brief"];
const ALLOWED_CHANNELS = ["email", "message"];

function validateOptions(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "A JSON object is required." };
  }
  if (!ALLOWED_TONES.includes(body.tone)) {
    return { error: `Tone must be one of: ${ALLOWED_TONES.join(", ")}.` };
  }
  if (!ALLOWED_CHANNELS.includes(body.channel)) {
    return { error: `Format must be one of: ${ALLOWED_CHANNELS.join(", ")}.` };
  }
  return { tone: body.tone, channel: body.channel };
}

function dateOnly(value) {
  return value instanceof Date && !Number.isNaN(value.getTime())
    ? value.toISOString().slice(0, 10)
    : "";
}

function followUpContext(followUps) {
  return followUps.map((followUp) => ({
    title: followUp.title,
    notes: String(followUp.notes || "").slice(0, 400),
    dueDate: dateOnly(followUp.dueDate),
    status: followUp.status,
  }));
}

async function generate(request, response, context) {
  const options = validateOptions(request.body);
  if (options.error) {
    return response.status(400).json({ status: "error", message: options.error });
  }

  try {
    const message = await generateFollowUpMessage({ ...options, ...context });
    return response.status(200).json({ followUpMessage: message });
  } catch (error) {
    if (error instanceof MeetingNotesError) {
      return response.status(error.statusCode).json({ status: "error", message: error.message });
    }
    return response.status(503).json({
      status: "error",
      message: "The follow-up message could not be generated. Please try again.",
    });
  }
}

export async function generateClientFollowUpMessage(request, response, next) {
  if (!isValidObjectId(request.params.clientId)) return sendNotFound(response, "Client not found.");
  const options = validateOptions(request.body);
  if (options.error) return response.status(400).json({ status: "error", message: options.error });

  try {
    const recordFilter = await getRecordAccessFilter(request.user);
    const client = await Client.findOne({
      _id: request.params.clientId,
      workspace: request.user.workspace,
    }).select("companyName").lean();
    if (!client) return sendNotFound(response, "Client not found.");

    const deals = await Deal.find({ ...recordFilter, client: client._id })
      .select("title status dealValue expectedClosingDate")
      .sort({ updatedAt: -1 })
      .limit(5)
      .lean();
    const followUps = await FollowUp.find({
      $and: [
        recordFilter,
        { $or: [
          { client: client._id },
          { deal: { $in: deals.map((deal) => deal._id) } },
        ] },
      ],
    })
      .select("title notes dueDate status")
      .sort({ updatedAt: -1 })
      .limit(5)
      .lean();

    return await generate(request, response, {
      ...options,
      targetType: "client",
      context: {
        client: { companyName: client.companyName },
        relatedDeals: deals.map((deal) => ({
          title: deal.title,
          stage: deal.status,
          value: deal.dealValue,
          expectedClosingDate: dateOnly(deal.expectedClosingDate),
        })),
        recentFollowUps: followUpContext(followUps),
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function generateDealFollowUpMessage(request, response, next) {
  if (!isValidObjectId(request.params.dealId)) return sendNotFound(response, "Deal not found.");
  const options = validateOptions(request.body);
  if (options.error) return response.status(400).json({ status: "error", message: options.error });

  try {
    const recordFilter = await getRecordAccessFilter(request.user);
    const deal = await Deal.findOne({
      _id: request.params.dealId,
      ...recordFilter,
    })
      .select("title status dealValue expectedClosingDate client")
      .populate({ path: "client", select: "companyName", match: { workspace: request.user.workspace } })
      .lean();
    if (!deal) return sendNotFound(response, "Deal not found.");

    const followUpFilter = {
      $and: [
        recordFilter,
        { $or: [
          { deal: deal._id },
          ...(deal.client?._id ? [{ client: deal.client._id }] : []),
        ] },
      ],
    };
    const followUps = await FollowUp.find(followUpFilter)
      .select("title notes dueDate status")
      .sort({ updatedAt: -1 })
      .limit(5)
      .lean();

    return await generate(request, response, {
      ...options,
      targetType: "deal",
      context: {
        client: deal.client ? { companyName: deal.client.companyName } : null,
        deal: {
          title: deal.title,
          stage: deal.status,
          value: deal.dealValue,
          expectedClosingDate: dateOnly(deal.expectedClosingDate),
        },
        recentFollowUps: followUpContext(followUps),
      },
    });
  } catch (error) {
    return next(error);
  }
}
