import { Router } from "express";
import {
  acceptInvitation,
  createInvitation,
  listPendingInvitations,
  resendInvitation,
  revokeInvitation,
} from "../controllers/invitation.controller.js";
import { PERMISSIONS } from "../constants/roles.js";
import { authenticateToken } from "../middleware/auth.middleware.js";
import { requirePermission } from "../middleware/permission.middleware.js";

const router = Router();

router.post(
  "/",
  authenticateToken,
  requirePermission(PERMISSIONS.TEAM_MANAGE),
  createInvitation,
);
router.get(
  "/",
  authenticateToken,
  requirePermission(PERMISSIONS.TEAM_MANAGE),
  listPendingInvitations,
);
router.post(
  "/:invitationId/resend",
  authenticateToken,
  requirePermission(PERMISSIONS.TEAM_MANAGE),
  resendInvitation,
);
router.delete(
  "/:invitationId",
  authenticateToken,
  requirePermission(PERMISSIONS.TEAM_MANAGE),
  revokeInvitation,
);
router.post("/accept", acceptInvitation);

export default router;
