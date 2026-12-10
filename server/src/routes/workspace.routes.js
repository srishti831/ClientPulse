import { Router } from "express";
import { getWorkspace, updateWorkspace } from "../controllers/workspace.controller.js";
import { PERMISSIONS } from "../constants/roles.js";
import { requirePermission } from "../middleware/permission.middleware.js";

const router = Router();

router.get("/", getWorkspace);
router.patch("/", requirePermission(PERMISSIONS.TEAM_MANAGE), updateWorkspace);

export default router;
