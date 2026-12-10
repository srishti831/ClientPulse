import { Router } from "express";
import {
  addTeamMember,
  createTeam,
  deleteTeam,
  listAssignmentOptions,
  listTeams,
  listWorkspaceEmployees,
  removeTeamMember,
  updateTeam,
} from "../controllers/teams.controller.js";
import { PERMISSIONS } from "../constants/roles.js";
import { requirePermission } from "../middleware/permission.middleware.js";

const router = Router();

router.get("/", requirePermission(PERMISSIONS.TEAMS_READ), listTeams);
router.get("/assignable-employees", listAssignmentOptions);
router.get("/workspace-employees", listWorkspaceEmployees);
router.post("/", requirePermission(PERMISSIONS.TEAMS_CREATE), createTeam);
router.patch("/:teamId", requirePermission(PERMISSIONS.TEAMS_UPDATE), updateTeam);
router.delete("/:teamId", requirePermission(PERMISSIONS.TEAMS_DELETE), deleteTeam);
router.post("/:teamId/members/:employeeId", requirePermission(PERMISSIONS.TEAMS_MEMBERS_MANAGE), addTeamMember);
router.delete("/:teamId/members/:employeeId", requirePermission(PERMISSIONS.TEAMS_MEMBERS_MANAGE), removeTeamMember);

export default router;
