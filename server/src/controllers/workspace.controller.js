import Workspace from "../models/Workspace.js";

function serializeWorkspace(workspace) {
  return {
    id: workspace._id.toString(),
    companyName: workspace.companyName,
    workspaceName: workspace.workspaceName,
    owner: workspace.owner.toString(),
    createdAt: workspace.createdAt,
  };
}

export async function getWorkspace(request, response, next) {
  try {
    const workspace = await Workspace.findById(request.user.workspace)
      .select("companyName workspaceName owner createdAt")
      .lean();
    if (!workspace) return response.status(404).json({ status: "error", message: "Workspace not found." });
    return response.status(200).json({ workspace: serializeWorkspace(workspace) });
  } catch (error) {
    return next(error);
  }
}

export async function updateWorkspace(request, response, next) {
  const body = request.body ?? {};
  const allowedFields = ["companyName", "workspaceName"];
  if (Object.keys(body).some((field) => !allowedFields.includes(field))) {
    return response.status(400).json({ status: "error", message: "Only company name and workspace name can be changed here." });
  }

  const values = {};
  for (const [field, maxLength, label] of [
    ["companyName", 160, "Company name"],
    ["workspaceName", 120, "Workspace name"],
  ]) {
    if (!Object.hasOwn(body, field)) continue;
    if (typeof body[field] !== "string" || !body[field].trim() || body[field].trim().length > maxLength) {
      return response.status(400).json({ status: "error", message: `${label} is required and must be at most ${maxLength} characters.` });
    }
    values[field] = body[field].trim();
  }
  if (!Object.keys(values).length) {
    return response.status(400).json({ status: "error", message: "Provide a company name or workspace name to update." });
  }

  try {
    const workspace = await Workspace.findByIdAndUpdate(
      request.user.workspace,
      { $set: values },
      { returnDocument: "after", runValidators: true },
    ).select("companyName workspaceName owner createdAt");
    if (!workspace) return response.status(404).json({ status: "error", message: "Workspace not found." });
    return response.status(200).json({ message: "Workspace details updated.", workspace: serializeWorkspace(workspace) });
  } catch (error) {
    return next(error);
  }
}
