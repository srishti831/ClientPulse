import mongoose from "mongoose";

const teamSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    workspace: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
    },
    managers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    members: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

teamSchema.pre("validate", function validateTeamMembership() {
  const memberIds = new Set(this.members.map((id) => id.toString()));
  if (this.managers.some((id) => !memberIds.has(id.toString()))) {
    this.invalidate("managers", "Every team manager must also be a team member.");
  }
});

teamSchema.index({ workspace: 1, name: 1 }, { unique: true });
teamSchema.index({ workspace: 1, managers: 1 });
teamSchema.index({ workspace: 1, members: 1 });

export default mongoose.model("Team", teamSchema);
