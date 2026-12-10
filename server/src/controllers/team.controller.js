import mongoose from "mongoose";
import User from "../models/User.js";
import Workspace from "../models/Workspace.js";
import Team from "../models/Team.js";
import Client from "../models/Client.js";
import Deal from "../models/Deal.js";
import FollowUp from "../models/FollowUp.js";
import { USER_ROLES } from "../constants/roles.js";
import { isWorkspaceOwner } from "../utils/workspaceOwner.js";
import { isValidObjectId, sendNotFound } from "../utils/recordValidation.js";

function forbidden(response, message) {
  return response.status(403).json({ status: "error", message });
}

function formatMember(user, ownerId) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    isOwner: isWorkspaceOwner(user._id, ownerId),
    joinedAt: user.createdAt,
  };
}

async function findWorkspaceAndMember(request, response) {
  if (!isValidObjectId(request.params.userId)) {
    sendNotFound(response, "Employee not found.");
    return null;
  }

  const workspace = await Workspace.findById(request.user.workspace).select("owner");
  if (!workspace) {
    sendNotFound(response, "Workspace not found.");
    return null;
  }

  const member = await User.findOne({
    _id: request.params.userId,
    workspace: request.user.workspace,
  }).select("name email role createdAt");
  if (!member) {
    sendNotFound(response, "Employee not found.");
    return null;
  }

  if (isWorkspaceOwner(member._id, workspace.owner)) {
    forbidden(response, "The workspace owner cannot be removed or have their role changed.");
    return null;
  }
  if (isWorkspaceOwner(member._id, request.user._id)) {
    response.status(400).json({ status: "error", message: "You cannot change or remove your own account." });
    return null;
  }

  return { workspace, member };
}

export async function listTeamMembers(request, response, next) {
  try {
    const workspace = await Workspace.findById(request.user.workspace).select("owner");
    if (!workspace) return sendNotFound(response, "Workspace not found.");

    const members = await User.find({ workspace: request.user.workspace })
      .select("name email role createdAt")
      .sort({ createdAt: 1, _id: 1 })
      .lean();

    return response.status(200).json({
      members: members.map((member) => formatMember(member, workspace.owner)),
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateMemberRole(request, response, next) {
  if (typeof request.body?.role !== "string" || !USER_ROLES.includes(request.body.role)) {
    return response.status(400).json({
      status: "error",
      message: `Role must be one of: ${USER_ROLES.join(", ")}.`,
    });
  }

  try {
    const found = await findWorkspaceAndMember(request, response);
    if (!found) return;
    if (found.member.role === "manager" && request.body.role !== "manager") {
      const managesTeams = await Team.exists({ workspace: request.user.workspace, managers: found.member._id });
      if (managesTeams) {
        return response.status(409).json({ status: "error", message: "Reassign this employee's team manager roles before changing their workspace role." });
      }
    }

    const member = await User.findOneAndUpdate(
      { _id: found.member._id, workspace: request.user.workspace },
      { $set: { role: request.body.role } },
      { returnDocument: "after", runValidators: true },
    ).select("name email role createdAt");

    if (!member) return sendNotFound(response, "Employee not found.");
    return response.status(200).json({ member: formatMember(member, found.workspace.owner) });
  } catch (error) {
    return next(error);
  }
}

export async function removeTeamMember(request, response, next) {
  try {
    const found = await findWorkspaceAndMember(request, response);
    if (!found) return;

    const session = await mongoose.startSession();
    let removed;
    try {
      await session.withTransaction(async () => {
        removed = await User.findOneAndDelete({
          _id: found.member._id,
          workspace: request.user.workspace,
        }).session(session);
        if (!removed) return;
        await Promise.all([
          Team.updateMany({ workspace: request.user.workspace }, { $pull: { members: removed._id, managers: removed._id } }, { session }),
          Client.updateMany({ workspace: request.user.workspace }, { $pull: { assignedEmployees: removed._id } }, { session }),
          Deal.updateMany({ workspace: request.user.workspace }, { $pull: { assignedEmployees: removed._id } }, { session }),
          FollowUp.updateMany({ workspace: request.user.workspace }, { $pull: { assignedEmployees: removed._id } }, { session }),
        ]);
      });
    } finally {
      await session.endSession();
    }
    if (!removed) return sendNotFound(response, "Employee not found.");

    return response.status(200).json({
      message: "Employee removed from the workspace.",
      memberId: removed._id,
    });
  } catch (error) {
    return next(error);
  }
}
