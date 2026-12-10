import mongoose from "mongoose";

const contactSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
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
    jobTitle: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "",
    },
    client: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Client",
      required: true,
      index: true,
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

contactSchema.index({ workspace: 1, client: 1, createdAt: -1 });

const Contact = mongoose.model("Contact", contactSchema);

export default Contact;
