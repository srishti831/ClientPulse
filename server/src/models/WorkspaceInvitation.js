import mongoose from "mongoose";
import { USER_ROLES } from "../constants/roles.js";

const workspaceInvitationSchema = new mongoose.Schema(
  {
    workspace: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
    },
    role: {
      type: String,
      enum: USER_ROLES,
      required: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      select: false,
    },
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    acceptedAt: {
      type: Date,
      default: null,
    },
    acceptedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true },
);

workspaceInvitationSchema.index({ workspace: 1, email: 1 }, { unique: true });
workspaceInvitationSchema.index({ workspace: 1, acceptedAt: 1, expiresAt: 1 });

const WorkspaceInvitation = mongoose.model("WorkspaceInvitation", workspaceInvitationSchema);

export default WorkspaceInvitation;
