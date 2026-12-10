import { Router } from "express";
import { PERMISSIONS } from "../constants/roles.js";
import {
  completeFollowUp,
  createFollowUp,
  deleteFollowUp,
  getFollowUp,
  listFollowUps,
  listOverdueFollowUps,
  updateFollowUp,
} from "../controllers/followUp.controller.js";
import { requirePermission } from "../middleware/permission.middleware.js";

const router = Router();

router
  .route("/")
  .post(requirePermission(PERMISSIONS.FOLLOW_UPS_WRITE), createFollowUp)
  .get(requirePermission(PERMISSIONS.FOLLOW_UPS_READ), listFollowUps);
router.get("/overdue", requirePermission(PERMISSIONS.FOLLOW_UPS_READ), listOverdueFollowUps);
router.patch("/:followUpId/complete", requirePermission(PERMISSIONS.FOLLOW_UPS_WRITE), completeFollowUp);
router
  .route("/:followUpId")
  .get(requirePermission(PERMISSIONS.FOLLOW_UPS_READ), getFollowUp)
  .patch(requirePermission(PERMISSIONS.FOLLOW_UPS_WRITE), updateFollowUp)
  .delete(requirePermission(PERMISSIONS.FOLLOW_UPS_DELETE), deleteFollowUp);

export default router;
