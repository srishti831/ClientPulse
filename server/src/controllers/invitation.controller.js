import mongoose from "mongoose";
import { getJwtSecret } from "../config/auth.js";
import { createAuthToken, publicUser } from "./auth.controller.js";
import User from "../models/User.js";
import Workspace from "../models/Workspace.js";
import WorkspaceInvitation from "../models/WorkspaceInvitation.js";
import { createInvitationToken, hashInvitationToken, isValidInvitationToken } from "../services/invitationToken.service.js";
import { isValidEmail, isValidPassword } from "../utils/authValidation.js";
import { isValidObjectId, sendNotFound } from "../utils/recordValidation.js";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const INVITABLE_ROLES = ["manager", "sales"];

class InvitationAcceptanceError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

export async function createInvitation(request, response, next) {
  const body = request.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return response.status(400).json({ status: "error", message: "A JSON object is required." });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!isValidEmail(email)) {
    return response.status(400).json({ status: "error", message: "Enter a valid email address." });
  }
  if (typeof body.role !== "string" || !INVITABLE_ROLES.includes(body.role)) {
    return response.status(400).json({
      status: "error",
      message: `Invited employees must have one of these roles: ${INVITABLE_ROLES.join(", ")}.`,
    });
  }

  try {
    const workspace = await Workspace.findById(request.user.workspace).select("_id");
    if (!workspace) return sendNotFound(response, "Workspace not found.");

    const existingUser = await User.exists({ email });
    if (existingUser) {
      return response.status(409).json({
        status: "error",
        message: "An account with this email already exists.",
      });
    }

    const now = new Date();
    const existingInvitation = await WorkspaceInvitation.findOne({
      workspace: workspace._id,
      email,
    });
    if (
      existingInvitation &&
      !existingInvitation.acceptedAt &&
      existingInvitation.expiresAt > now
    ) {
      return response.status(409).json({
        status: "error",
        message: "A pending invitation already exists for this email.",
      });
    }

    const { token, tokenHash } = createInvitationToken();
    const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS);
    let invitation;

    if (existingInvitation) {
      existingInvitation.role = body.role;
      existingInvitation.tokenHash = tokenHash;
      existingInvitation.invitedBy = request.user._id;
      existingInvitation.expiresAt = expiresAt;
      existingInvitation.acceptedAt = null;
      existingInvitation.acceptedBy = null;
      invitation = await existingInvitation.save();
    } else {
      invitation = await WorkspaceInvitation.create({
        workspace: workspace._id,
        email,
        role: body.role,
        tokenHash,
        invitedBy: request.user._id,
        expiresAt,
      });
    }

    return response.status(201).json({
      message: "Invitation created. Share the acceptance token with the invitee.",
      invitation: {
        id: invitation._id,
        email: invitation.email,
        role: invitation.role,
        invitedBy: { id: request.user._id, name: request.user.name },
        expiresAt: invitation.expiresAt,
      },
      acceptanceToken: token,
    });
  } catch (error) {
    if (error?.code === 11000) {
      return response.status(409).json({
        status: "error",
        message: "An account or invitation with this email already exists.",
      });
    }
    return next(error);
  }
}

export async function listPendingInvitations(request, response, next) {
  try {
    const invitations = await WorkspaceInvitation.find({
      workspace: request.user.workspace,
      acceptedAt: null,
      expiresAt: { $gt: new Date() },
    })
      .select("email role invitedBy expiresAt createdAt updatedAt")
      .populate({
        path: "invitedBy",
        select: "name",
        match: { workspace: request.user.workspace },
      })
      .sort({ updatedAt: -1 })
      .lean();

    return response.status(200).json({ invitations });
  } catch (error) {
    return next(error);
  }
}

export async function resendInvitation(request, response, next) {
  if (!isValidObjectId(request.params.invitationId)) {
    return sendNotFound(response, "Pending invitation not found.");
  }

  try {
    const now = new Date();
    const { token, tokenHash } = createInvitationToken();
    const invitation = await WorkspaceInvitation.findOneAndUpdate(
      {
        _id: request.params.invitationId,
        workspace: request.user.workspace,
        acceptedAt: null,
        expiresAt: { $gt: now },
      },
      {
        $set: {
          tokenHash,
          invitedBy: request.user._id,
          expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
        },
      },
      { returnDocument: "after", runValidators: true },
    ).select("email role invitedBy expiresAt");

    if (!invitation) return sendNotFound(response, "Pending invitation not found.");

    return response.status(200).json({
      message: "Invitation resent. The previous link is no longer valid.",
      invitation: {
        id: invitation._id,
        email: invitation.email,
        role: invitation.role,
        invitedBy: { id: request.user._id, name: request.user.name },
        expiresAt: invitation.expiresAt,
      },
      acceptanceToken: token,
    });
  } catch (error) {
    return next(error);
  }
}

export async function revokeInvitation(request, response, next) {
  if (!isValidObjectId(request.params.invitationId)) {
    return sendNotFound(response, "Pending invitation not found.");
  }

  try {
    const result = await WorkspaceInvitation.deleteOne({
      _id: request.params.invitationId,
      workspace: request.user.workspace,
      acceptedAt: null,
      expiresAt: { $gt: new Date() },
    });

    if (result.deletedCount !== 1) return sendNotFound(response, "Pending invitation not found.");

    return response.status(200).json({ message: "Pending invitation revoked. Its link is no longer valid." });
  } catch (error) {
    return next(error);
  }
}

export async function acceptInvitation(request, response, next) {
  const body = request.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return response.status(400).json({ status: "error", message: "A JSON object is required." });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 120) {
    return response.status(400).json({
      status: "error",
      message: "Name is required and must be at most 120 characters.",
    });
  }
  if (!isValidPassword(body.password)) {
    return response.status(400).json({
      status: "error",
      message: "Password must be at least 8 characters and no more than 72 UTF-8 bytes.",
    });
  }
  if (!isValidInvitationToken(body.token)) {
    return response.status(400).json({
      status: "error",
      message: "Invitation token is invalid, expired, or already used.",
    });
  }

  try {
    getJwtSecret();
    const session = await mongoose.startSession();
    let acceptedUser;

    try {
      await session.withTransaction(async () => {
        const invitation = await WorkspaceInvitation.findOneAndUpdate(
          {
            tokenHash: hashInvitationToken(body.token),
            acceptedAt: null,
            expiresAt: { $gt: new Date() },
          },
          { $set: { acceptedAt: new Date() } },
          { returnDocument: "after", runValidators: true, session },
        );

        if (!invitation) {
          throw new InvitationAcceptanceError(
            400,
            "Invitation token is invalid, expired, or already used.",
          );
        }

        const existingUser = await User.findOne({ email: invitation.email })
          .select("_id")
          .session(session);
        if (existingUser) {
          throw new InvitationAcceptanceError(
            409,
            "An account with this email already exists and cannot join another workspace.",
          );
        }

        const workspaceExists = await Workspace.exists({ _id: invitation.workspace }).session(session);
        if (!workspaceExists) {
          throw new InvitationAcceptanceError(410, "The invited workspace no longer exists.");
        }

        const user = new User({
          name,
          email: invitation.email,
          password: body.password,
          role: invitation.role,
          workspace: invitation.workspace,
        });
        await user.save({ session });

        invitation.acceptedBy = user._id;
        await invitation.save({ session });
        acceptedUser = user;
      });
    } finally {
      await session.endSession();
    }

    return response.status(201).json({
      message: "Invitation accepted.",
      token: createAuthToken(acceptedUser),
      user: publicUser(acceptedUser),
    });
  } catch (error) {
    if (error instanceof InvitationAcceptanceError) {
      return response.status(error.statusCode).json({ status: "error", message: error.message });
    }
    if (error?.code === 11000) {
      return response.status(409).json({
        status: "error",
        message: "An account with this email already exists.",
      });
    }
    return next(error);
  }
}
