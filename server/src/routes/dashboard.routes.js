import { Router } from "express";
import { getDashboard } from "../controllers/dashboard.controller.js";
import { PERMISSIONS } from "../constants/roles.js";
import { requirePermission } from "../middleware/permission.middleware.js";

const router = Router();

router.get("/", requirePermission(PERMISSIONS.DASHBOARD_READ), getDashboard);

export default router;
