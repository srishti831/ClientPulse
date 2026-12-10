import { Router } from "express";
import { changePassword, currentUser, login, register, updateProfile } from "../controllers/auth.controller.js";
import { authenticateToken } from "../middleware/auth.middleware.js";

const router = Router();

router.post("/register", register);
router.post("/login", login);
router.get("/me", authenticateToken, currentUser);
router.patch("/profile", authenticateToken, updateProfile);
router.patch("/password", authenticateToken, changePassword);

export default router;
