import { Router } from "express";
import { generateClientMeetingNotes, saveClientMeetingSummary } from "../controllers/meetingNotes.controller.js";
import { PERMISSIONS } from "../constants/roles.js";
import { requirePermission } from "../middleware/permission.middleware.js";

const router = Router({ mergeParams: true });

router.post("/generate", requirePermission(PERMISSIONS.CLIENTS_READ), generateClientMeetingNotes);
router.post("/save-summary", requirePermission(PERMISSIONS.CLIENTS_WRITE), saveClientMeetingSummary);

export default router;
