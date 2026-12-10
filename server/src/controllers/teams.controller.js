import Team from "../models/Team.js";
import User from "../models/User.js";
import Workspace from "../models/Workspace.js";
import { getAssignmentOptions } from "../services/teamAccess.service.js";
import { isValidObjectId, sendNotFound } from "../utils/recordValidation.js";
import { isWorkspaceOwner } from "../utils/workspaceOwner.js";

function forbidden(response, message) {
  return response.status(403).json({ status: "error", message });
}

function parseName(value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 120) {
    return { error: "Team name is required and must be at most 120 characters." };
  }
  return { value: value.trim() };
}

function parseIdList(value, field) {
  if (!Array.isArray(value) || value.some((id) => typeof id !== "string" || !isValidObjectId(id))) {
    return { error: `${field} must be an array of valid employee IDs.` };
  }
  return { value: [...new Set(value)] };
}

function memberDto(user, managerIds) {
  const id = user._id.toString();
  return {
    id,
    name: user.name,
    email: user.email,
    role: user.role,
    isManager: managerIds.has(id),
  };
}

async function formatTeam(team, workspaceId, currentUserId, isMainAdmin = false) {
  const memberIds = [...new Set([
    ...team.members.map((id) => id.toString()),
    ...team.managers.map((id) => id.toString()),
  ])];
  const members = await User.find({
    _id: { $in: memberIds },
    workspace: workspaceId,
  }).select("name email role").sort({ name: 1 }).lean();
  const managerIds = new Set(team.managers.map((id) => id.toString()));
  const canViewRoster = isMainAdmin || memberIds.includes(currentUserId?.toString());
  return {
    id: team._id.toString(),
    name: team.name,
    workspace: team.workspace.toString(),
    managers: canViewRoster ? members.filter((member) => managerIds.has(member._id.toString())).map((member) => memberDto(member, managerIds)) : [],
    members: canViewRoster ? members.map((member) => memberDto(member, managerIds)) : [],
    canManageMembers: isMainAdmin,
    canRename: isMainAdmin,
    createdAt: team.createdAt,
    updatedAt: team.updatedAt,
  };
}

async function userIsMainAdmin(user) {
  const workspace = await Workspace.findById(user.workspace).select("owner").lean();
  return isWorkspaceOwner(user._id, workspace?.owner);
}

async function findTeam(request, response) {
  if (!isValidObjectId(request.params.teamId)) {
    sendNotFound(response, "Team not found.");
    return null;
  }
  const team = await Team.findOne({ _id: request.params.teamId, workspace: request.user.workspace });
  if (!team) {
    sendNotFound(response, "Team not found.");
    return null;
  }
  return team;
}

export async function listTeams(request, response, next) {
  try {
    const isMainAdmin = request.user.role === "admin" && await userIsMainAdmin(request.user);
    const filter = { workspace: request.user.workspace };
    if (request.user.role === "manager" || (request.user.role === "admin" && !isMainAdmin)) {
      filter.$or = [{ managers: request.user._id }, { members: request.user._id }];
    }
    if (request.user.role === "sales") filter.members = request.user._id;
    const teams = await Team.find(filter).sort({ name: 1, _id: 1 }).lean();
    const formatted = await Promise.all(teams.map((team) =>
      formatTeam(team, request.user.workspace, request.user._id, isMainAdmin),
    ));
    return response.status(200).json({ teams: formatted, isMainAdmin });
  } catch (error) {
    return next(error);
  }
}

export async function createTeam(request, response, next) {
  if (request.user.role !== "admin") return forbidden(response, "Only the main workspace admin can create teams.");
  const body = request.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return response.status(400).json({ status: "error", message: "A JSON object is required." });
  }
  const name = parseName(body.name);
  if (name.error) return response.status(400).json({ status: "error", message: name.error });
  const managerIds = body.managerIds === undefined ? { value: [] } : parseIdList(body.managerIds, "Manager IDs");
  if (managerIds.error) return response.status(400).json({ status: "error", message: managerIds.error });

  try {
    if (!(await userIsMainAdmin(request.user))) return forbidden(response, "Only the main workspace admin can create teams.");
    const managers = await User.find({
      _id: { $in: managerIds.value }, workspace: request.user.workspace, role: "manager",
    }).select("_id").lean();
    if (managers.length !== managerIds.value.length) {
      return response.status(400).json({ status: "error", message: "Team managers must be manager-role employees in this workspace." });
    }
    const team = await Team.create({
      name: name.value,
      workspace: request.user.workspace,
      createdBy: request.user._id,
      managers: managers.map((member) => member._id),
      members: managers.map((member) => member._id),
    });
    return response.status(201).json({ team: await formatTeam(team, request.user.workspace, request.user._id, true) });
  } catch (error) {
    if (error?.code === 11000) return response.status(409).json({ status: "error", message: "A team with this name already exists in the workspace." });
    return next(error);
  }
}

export async function updateTeam(request, response, next) {
  if (request.user.role !== "admin") return forbidden(response, "Only the main workspace admin can rename teams.");
  try {
    if (!(await userIsMainAdmin(request.user))) return forbidden(response, "Only the main workspace admin can rename teams or assign team managers.");
    const body = request.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return response.status(400).json({ status: "error", message: "A JSON object is required." });
    }
    if (Object.keys(body).some((field) => !["name", "managerIds"].includes(field))) {
      return response.status(400).json({ status: "error", message: "Only the team name and manager assignments can be changed." });
    }
    const values = {};
    if (Object.hasOwn(body, "name")) {
      const name = parseName(body.name);
      if (name.error) return response.status(400).json({ status: "error", message: name.error });
      values.name = name.value;
    }
    let managerIds;
    if (Object.hasOwn(body, "managerIds")) {
      const parsed = parseIdList(body.managerIds, "Manager IDs");
      if (parsed.error) return response.status(400).json({ status: "error", message: parsed.error });
      managerIds = parsed.value;
    }
    if (Object.keys(values).length === 0 && managerIds === undefined) {
      return response.status(400).json({ status: "error", message: "Provide a team name or manager assignment to update." });
    }
    const team = await findTeam(request, response);
    if (!team) return;
    if (managerIds !== undefined) {
      const managers = await User.find({
        _id: { $in: managerIds }, workspace: request.user.workspace, role: "manager",
      }).select("_id").lean();
      if (managers.length !== managerIds.length) {
        return response.status(400).json({ status: "error", message: "Team managers must be manager-role employees in this workspace." });
      }
      team.managers = managers.map((member) => member._id);
      team.members = [...new Set([...team.members.map((id) => id.toString()), ...managers.map((member) => member._id.toString())])];
    }
    if (values.name !== undefined) team.name = values.name;
    await team.save();
    return response.status(200).json({ team: await formatTeam(team, request.user.workspace, request.user._id, true) });
  } catch (error) {
    if (error?.code === 11000) return response.status(409).json({ status: "error", message: "A team with this name already exists in the workspace." });
    return next(error);
  }
}

export async function deleteTeam(request, response, next) {
  if (request.user.role !== "admin") return forbidden(response, "Only the main workspace admin can delete teams.");
  if (!isValidObjectId(request.params.teamId)) return sendNotFound(response, "Team not found.");
  try {
    if (!(await userIsMainAdmin(request.user))) return forbidden(response, "Only the main workspace admin can delete teams.");
    const team = await Team.findOneAndDelete({ _id: request.params.teamId, workspace: request.user.workspace });
    if (!team) return sendNotFound(response, "Team not found.");
    return response.status(200).json({ message: "Team deleted.", teamId: team._id });
  } catch (error) {
    return next(error);
  }
}

export async function addTeamMember(request, response, next) {
  if (request.user.role !== "admin") return forbidden(response, "Only the main workspace admin can add employees to teams.");
  if (!isValidObjectId(request.params.employeeId)) return sendNotFound(response, "Employee not found.");
  try {
    if (!(await userIsMainAdmin(request.user))) return forbidden(response, "Only the main workspace admin can add employees to teams.");
    const team = await findTeam(request, response);
    if (!team) return;
    const employee = await User.findOne({ _id: request.params.employeeId, workspace: request.user.workspace }).select("_id role");
    if (!employee || !["manager", "sales"].includes(employee.role)) return sendNotFound(response, "Employee not found.");
    if (team.members.some((id) => id.toString() === employee._id.toString())) {
      return response.status(409).json({ status: "error", message: "This employee is already on the team." });
    }
    team.members.push(employee._id);
    await team.save();
    return response.status(200).json({ team: await formatTeam(team, request.user.workspace, request.user._id, true) });
  } catch (error) {
    return next(error);
  }
}

export async function removeTeamMember(request, response, next) {
  if (request.user.role !== "admin") return forbidden(response, "Only the main workspace admin can remove employees from teams.");
  if (!isValidObjectId(request.params.employeeId)) return sendNotFound(response, "Employee not found.");
  try {
    if (!(await userIsMainAdmin(request.user))) return forbidden(response, "Only the main workspace admin can remove employees from teams.");
    const team = await findTeam(request, response);
    if (!team) return;
    if (team.managers.some((id) => id.toString() === request.params.employeeId)) {
      return response.status(409).json({ status: "error", message: "Remove the employee as a team manager before removing them from the team." });
    }
    const originalLength = team.members.length;
    team.members = team.members.filter((id) => id.toString() !== request.params.employeeId);
    if (team.members.length === originalLength) return sendNotFound(response, "Employee is not on this team.");
    await team.save();
    return response.status(200).json({ team: await formatTeam(team, request.user.workspace, request.user._id, true) });
  } catch (error) {
    return next(error);
  }
}

export async function listWorkspaceEmployees(request, response, next) {
  if (request.user.role !== "admin") return forbidden(response, "Only the main workspace admin can view employees for team management.");
  try {
    if (!(await userIsMainAdmin(request.user))) return forbidden(response, "Only the main workspace admin can view employees for team management.");
    const filter = { workspace: request.user.workspace, role: { $in: ["manager", "sales"] } };
    const employees = await User.find(filter)
      .select("name email role")
      .sort({ name: 1 })
      .lean();
    return response.status(200).json({ employees: employees.map((employee) => ({ id: employee._id.toString(), name: employee.name, email: employee.email, role: employee.role })) });
  } catch (error) {
    return next(error);
  }
}

export async function listAssignmentOptions(request, response, next) {
  try {
    const employees = await getAssignmentOptions(request.user);
    return response.status(200).json({ employees: employees.map((employee) => ({ id: employee._id.toString(), name: employee.name, email: employee.email, role: employee.role })) });
  } catch (error) {
    return next(error);
  }
}
