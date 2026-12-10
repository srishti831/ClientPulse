import mongoose from "mongoose";

export const FOLLOW_UP_STATUSES = ["pending", "completed"];

const followUpSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 5000,
      default: "",
    },
    dueDate: {
      type: Date,
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: FOLLOW_UP_STATUSES,
      default: "pending",
      required: true,
      index: true,
    },
    client: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Client",
      default: null,
    },
    deal: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Deal",
      default: null,
    },
    workspace: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    assignedEmployees: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: [],
    },
  },
  { timestamps: true },
);

followUpSchema.pre("validate", function validateTarget() {
  if (Boolean(this.client) === Boolean(this.deal)) {
    this.invalidate("client", "A follow-up must be linked to exactly one client or deal.");
  }
});

followUpSchema.index({ workspace: 1, status: 1, dueDate: 1 });
followUpSchema.index({ workspace: 1, assignedEmployees: 1 });
followUpSchema.index({ workspace: 1, client: 1 });
followUpSchema.index({ workspace: 1, deal: 1 });

const FollowUp = mongoose.model("FollowUp", followUpSchema);

export default FollowUp;
