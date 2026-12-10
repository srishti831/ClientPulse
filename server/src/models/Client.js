import mongoose from "mongoose";

const clientSchema = new mongoose.Schema(
  {
    companyName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 254,
      default: "",
    },
    phoneNumber: {
      type: String,
      trim: true,
      maxlength: 50,
      default: "",
    },
    website: {
      type: String,
      trim: true,
      maxlength: 2048,
      default: "",
    },
    address: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    contractRenewalDate: {
      type: Date,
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

clientSchema.index({ workspace: 1, createdAt: -1 });
clientSchema.index({ workspace: 1, assignedEmployees: 1 });

const Client = mongoose.model("Client", clientSchema);

export default Client;
