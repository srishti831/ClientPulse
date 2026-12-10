import { Router } from "express";
import { PERMISSIONS } from "../constants/roles.js";
import {
  createContact,
  deleteContact,
  getContact,
  listContacts,
  updateContact,
} from "../controllers/contact.controller.js";
import { requirePermission } from "../middleware/permission.middleware.js";

const router = Router({ mergeParams: true });

router
  .route("/")
  .post(requirePermission(PERMISSIONS.CONTACTS_WRITE), createContact)
  .get(requirePermission(PERMISSIONS.CONTACTS_READ), listContacts);
router
  .route("/:contactId")
  .get(requirePermission(PERMISSIONS.CONTACTS_READ), getContact)
  .patch(requirePermission(PERMISSIONS.CONTACTS_WRITE), updateContact)
  .delete(requirePermission(PERMISSIONS.CONTACTS_DELETE), deleteContact);

export default router;
