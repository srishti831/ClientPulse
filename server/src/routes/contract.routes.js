import { Router } from "express";
import { PERMISSIONS } from "../constants/roles.js";
import {
  createContract,
  deleteContract,
  getContract,
  listContracts,
  listUpcomingRenewals,
  updateContract,
} from "../controllers/contract.controller.js";
import { requirePermission } from "../middleware/permission.middleware.js";

const router = Router();

router
  .route("/")
  .post(requirePermission(PERMISSIONS.CONTRACTS_WRITE), createContract)
  .get(requirePermission(PERMISSIONS.CONTRACTS_READ), listContracts);
router.get("/upcoming-renewals", requirePermission(PERMISSIONS.CONTRACTS_READ), listUpcomingRenewals);
router
  .route("/:contractId")
  .get(requirePermission(PERMISSIONS.CONTRACTS_READ), getContract)
  .patch(requirePermission(PERMISSIONS.CONTRACTS_WRITE), updateContract)
  .delete(requirePermission(PERMISSIONS.CONTRACTS_DELETE), deleteContract);

export default router;
