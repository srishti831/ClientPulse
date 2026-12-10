import { Router } from "express";
import { PERMISSIONS } from "../constants/roles.js";
import {
  exportClientsCsv,
  importClientsCsv,
} from "../controllers/clientCsv.controller.js";
import {
  createClient,
  deleteClient,
  getClient,
  listClients,
  updateClient,
  updateClientAssignees,
} from "../controllers/client.controller.js";
import { generateClientFollowUpMessage } from "../controllers/followUpMessage.controller.js";
import { uploadClientCsv } from "../middleware/clientCsvUpload.middleware.js";
import { requirePermission } from "../middleware/permission.middleware.js";
import contactRoutes from "./contact.routes.js";
import meetingNotesRoutes from "./meetingNotes.routes.js";

const router = Router();

router
  .route("/")
  .post(requirePermission(PERMISSIONS.CLIENTS_WRITE), createClient)
  .get(requirePermission(PERMISSIONS.CLIENTS_READ), listClients);
router.get("/export", requirePermission(PERMISSIONS.CLIENTS_IMPORT_EXPORT), exportClientsCsv);
router.post(
  "/import",
  requirePermission(PERMISSIONS.CLIENTS_IMPORT_EXPORT),
  uploadClientCsv,
  importClientsCsv,
);
router.patch("/:clientId/assignees", requirePermission(PERMISSIONS.CLIENTS_WRITE), updateClientAssignees);
router.use("/:clientId/contacts", contactRoutes);
router.use("/:clientId/meeting-notes", meetingNotesRoutes);
router.post(
  "/:clientId/follow-up-message/generate",
  requirePermission(PERMISSIONS.CLIENTS_READ),
  generateClientFollowUpMessage,
);
router
  .route("/:clientId")
  .get(requirePermission(PERMISSIONS.CLIENTS_READ), getClient)
  .patch(requirePermission(PERMISSIONS.CLIENTS_WRITE), updateClient)
  .delete(requirePermission(PERMISSIONS.CLIENTS_DELETE), deleteClient);

export default router;
