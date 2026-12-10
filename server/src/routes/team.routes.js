import { Router } from "express";
import {
  listTeamMembers,
  removeTeamMember,
  updateMemberRole,
} from "../controllers/team.controller.js";
import { PERMISSIONS } from "../constants/roles.js";
import { requirePermission } from "../middleware/permission.middleware.js";

const router = Router();

router.use(requirePermission(PERMISSIONS.TEAM_MANAGE));
router.get("/", listTeamMembers);
router.patch("/:userId/role", updateMemberRole);
router.delete("/:userId", removeTeamMember);

export default router;
