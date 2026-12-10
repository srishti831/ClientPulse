import mongoose from "mongoose";

export const CONTRACT_STATUSES = ["active", "renewed", "expired", "cancelled"];

const contractSchema = new mongoose.Schema(
  {
    contractName: {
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
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      required: true,
    },
    renewalDate: {
      type: Date,
      required: true,
    },
    value: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      enum: CONTRACT_STATUSES,
      default: "active",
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
  },
  { timestamps: true },
);

contractSchema.pre("validate", function validateContractDates() {
  if (this.startDate && this.endDate && this.startDate > this.endDate) {
    this.invalidate("endDate", "End date must be on or after the start date.");
  }
  if (this.startDate && this.renewalDate && this.renewalDate < this.startDate) {
    this.invalidate("renewalDate", "Renewal date must be on or after the start date.");
  }
});

contractSchema.index({ workspace: 1, renewalDate: 1, status: 1 });
contractSchema.index({ workspace: 1, client: 1 });

const Contract = mongoose.model("Contract", contractSchema);

export default Contract;
