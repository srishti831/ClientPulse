import { Router } from "express";
import { PERMISSIONS } from "../constants/roles.js";
import {
  createDeal,
  deleteDeal,
  getDeal,
  listDeals,
  updateDeal,
} from "../controllers/deal.controller.js";
import { generateDealFollowUpMessage } from "../controllers/followUpMessage.controller.js";
import { requirePermission } from "../middleware/permission.middleware.js";

const router = Router();

router.post(
  "/:dealId/follow-up-message/generate",
  requirePermission(PERMISSIONS.DEALS_READ),
  generateDealFollowUpMessage,
);
router
  .route("/")
  .post(requirePermission(PERMISSIONS.DEALS_WRITE), createDeal)
  .get(requirePermission(PERMISSIONS.DEALS_READ), listDeals);
router
  .route("/:dealId")
  .get(requirePermission(PERMISSIONS.DEALS_READ), getDeal)
  .patch(requirePermission(PERMISSIONS.DEALS_WRITE), updateDeal)
  .delete(requirePermission(PERMISSIONS.DEALS_DELETE), deleteDeal);

export default router;
