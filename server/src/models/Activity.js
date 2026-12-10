import mongoose from "mongoose";

export const ACTIVITY_RECORD_TYPES = [
  "client",
  "contact",
  "deal",
  "followUp",
  "contract",
];

export const ACTIVITY_ACTION_TYPES = ["created", "updated", "deleted", "noteAdded"];

const activitySchema = new mongoose.Schema(
  {
    workspace: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },
    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    actionType: {
      type: String,
      enum: ACTIVITY_ACTION_TYPES,
      required: true,
    },
    recordType: {
      type: String,
      enum: ACTIVITY_RECORD_TYPES,
      required: true,
    },
    recordId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 240,
    },
    details: {
      type: String,
      trim: true,
      maxlength: 3000,
    },
    changedFields: {
      type: [{ type: String, maxlength: 60 }],
      default: [],
    },
    occurredAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  { versionKey: false },
);

activitySchema.index({ workspace: 1, occurredAt: -1 });
activitySchema.index({ workspace: 1, recordType: 1, occurredAt: -1 });
activitySchema.index({ workspace: 1, recordType: 1, recordId: 1, occurredAt: -1 });

const Activity = mongoose.model("Activity", activitySchema);

export default Activity;
