import mongoose from "mongoose";
import { DEAL_STAGES } from "../constants/dealStages.js";

const dealSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    client: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Client",
      required: true,
      index: true,
    },
    dealValue: {
      type: Number,
      required: true,
      min: 0,
    },
    expectedClosingDate: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: DEAL_STAGES,
      default: "new lead",
      required: true,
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

dealSchema.index({ workspace: 1, createdAt: -1 });
dealSchema.index({ workspace: 1, assignedEmployees: 1 });
dealSchema.index({ workspace: 1, client: 1 });

const Deal = mongoose.model("Deal", dealSchema);

export default Deal;
