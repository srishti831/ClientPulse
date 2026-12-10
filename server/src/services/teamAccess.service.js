import Team from "../models/Team.js";
import User from "../models/User.js";

const ASSIGNABLE_ROLES = ["manager", "sales"];

export async function getTeamEmployeeIds(user) {
  if (user.role === "admin") return null;
  if (user.role !== "manager") return [user._id];

  const teams = await Team.find({ workspace: user.workspace, managers: user._id })
    .select("members")
    .lean();
  const ids = new Map([[user._id.toString(), user._id]]);
  for (const team of teams) {
    for (const memberId of team.members) ids.set(memberId.toString(), memberId);
  }
  return [...ids.values()];
}

export async function getRecordAccessFilter(user) {
  if (user.role === "admin") return { workspace: user.workspace };
  const employeeIds = await getTeamEmployeeIds(user);
  return {
    workspace: user.workspace,
    $or: [
      { assignedEmployees: { $in: employeeIds } },
      { assignedEmployees: { $exists: false }, createdBy: { $in: employeeIds } },
    ],
  };
}

export async function getAccessibleDealIds(user, Deal) {
  const filter = await getRecordAccessFilter(user);
  return Deal.find(filter).distinct("_id");
}

export async function getAccessibleFollowUpIds(user, FollowUp) {
  const filter = await getRecordAccessFilter(user);
  return FollowUp.find(filter).distinct("_id");
}

export async function validateAssignedEmployees(user, values, { fieldProvided = true } = {}) {
  if (!fieldProvided) return { values: undefined };
  if (!Array.isArray(values) || values.some((value) => typeof value !== "string" || !/^[a-f\d]{24}$/i.test(value))) {
    return { error: "Assigned employees must be an array of valid employee IDs." };
  }

  const uniqueIds = [...new Set(values)];
  if (uniqueIds.length === 0) {
    if (user.role === "admin") return { values: [] };
    return { error: "Assign each deal and follow-up to at least one employee." };
  }
  if (user.role === "sales") {
    if (uniqueIds.length === 1 && uniqueIds[0] === user._id.toString()) {
      return { values: [user._id] };
    }
    return { error: "Sales employees can assign records only to themselves.", statusCode: 403 };
  }

  const [employees, allowedIds] = await Promise.all([
    User.find({
      _id: { $in: uniqueIds },
      workspace: user.workspace,
      role: { $in: ASSIGNABLE_ROLES },
    }).select("_id").lean(),
    getTeamEmployeeIds(user),
  ]);
  const foundIds = new Set(employees.map((employee) => employee._id.toString()));
  if (uniqueIds.some((id) => !foundIds.has(id))) {
    return { error: "Every assigned employee must be an active manager or sales user in this workspace." };
  }
  if (allowedIds && uniqueIds.some((id) => !allowedIds.some((allowed) => allowed.toString() === id))) {
    return { error: "Team managers can assign records only to employees in their teams.", statusCode: 403 };
  }
  return { values: employees.map((employee) => employee._id) };
}

export async function getAssignmentOptions(user) {
  const employeeIds = await getTeamEmployeeIds(user);
  const filter = { workspace: user.workspace, role: { $in: ASSIGNABLE_ROLES } };
  if (employeeIds) filter._id = { $in: employeeIds };
  return User.find(filter).select("name email role").sort({ name: 1 }).lean();
}
