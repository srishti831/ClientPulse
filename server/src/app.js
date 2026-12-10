import express from "express";
import cors from "cors";
import authRoutes from "./routes/auth.routes.js";
import activityRoutes from "./routes/activity.routes.js";
import clientRoutes from "./routes/client.routes.js";
import contractRoutes from "./routes/contract.routes.js";
import dashboardRoutes from "./routes/dashboard.routes.js";
import dealRoutes from "./routes/deal.routes.js";
import followUpRoutes from "./routes/followUp.routes.js";
import healthRoutes from "./routes/health.routes.js";
import invitationRoutes from "./routes/invitation.routes.js";
import teamRoutes from "./routes/team.routes.js";
import teamsRoutes from "./routes/teams.routes.js";
import workspaceRoutes from "./routes/workspace.routes.js";
import { authenticateToken } from "./middleware/auth.middleware.js";

const app = express();
app.use(cors({
  origin: [
    "https://client-pulse-dusky.vercel.app"
  ],
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));

const defaultJsonParser = express.json({ limit: "10kb" });
const meetingNotesJsonParser = express.json({ limit: "64kb" });
const meetingNotesEndpointPattern = /^\/api\/clients\/[^/]+\/meeting-notes\/(?:generate|save-summary)\/?$/;

app.use((request, response, next) => {
  const parser = meetingNotesEndpointPattern.test(request.path)
    ? meetingNotesJsonParser
    : defaultJsonParser;
  return parser(request, response, next);
});
app.use("/api", healthRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/invitations", invitationRoutes);
app.use("/api/activities", authenticateToken, activityRoutes);
app.use("/api/clients", authenticateToken, clientRoutes);
app.use("/api/contracts", authenticateToken, contractRoutes);
app.use("/api/dashboard", authenticateToken, dashboardRoutes);
app.use("/api/deals", authenticateToken, dealRoutes);
app.use("/api/follow-ups", authenticateToken, followUpRoutes);
app.use("/api/team", authenticateToken, teamRoutes);
app.use("/api/teams", authenticateToken, teamsRoutes);
app.use("/api/workspace", authenticateToken, workspaceRoutes);

app.use((_request, response) => {
  response.status(404).json({
    status: "error",
    message: "Route not found",
  });
});

app.use((error, request, response, _next) => {
  const isValidationError = error.name === "ValidationError" || error.name === "CastError";
  const statusCode = error.statusCode ?? error.status ?? (isValidationError ? 400 : 500);
  const isServerError = statusCode >= 500 && statusCode !== 503;

  if (isServerError) {
    console.error(error);
  }

  response.status(statusCode).json({
    status: "error",
    message: isServerError
      ? "Internal server error"
      : error.type === "entity.too.large"
        ? `Request body exceeds the ${meetingNotesEndpointPattern.test(request.path) ? 64 : 10} KB limit.`
      : isValidationError
        ? "The request data is invalid."
        : error.message,
  });
});

export default app;
