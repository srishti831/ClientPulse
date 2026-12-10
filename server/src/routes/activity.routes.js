import { Router } from "express";
import { listActivities } from "../controllers/activity.controller.js";
import { PERMISSIONS } from "../constants/roles.js";
import { requirePermission } from "../middleware/permission.middleware.js";

const router = Router();

router.get("/", requirePermission(PERMISSIONS.ACTIVITIES_READ), listActivities);

export default router;
