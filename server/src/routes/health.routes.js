import { Router } from "express";
import { getDatabaseStatus } from "../config/database.js";

const router = Router();

router.get("/health", (_request, response) => {
  response.status(200).json({
    status: "ok",
    service: "ClientPulse API",
    database: {
      status: getDatabaseStatus(),
    },
    timestamp: new Date().toISOString(),
  });
});

export default router;
