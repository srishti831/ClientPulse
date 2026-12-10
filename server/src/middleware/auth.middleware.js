import jwt from "jsonwebtoken";
import { getJwtSecret, JWT_ISSUER } from "../config/auth.js";
import User from "../models/User.js";

export async function authenticateToken(request, response, next) {
  const authorization = request.get("authorization") ?? "";
  const [scheme, token] = authorization.split(" ");

  if (scheme?.toLowerCase() !== "bearer" || !token) {
    return response.status(401).json({
      status: "error",
      message: "A bearer token is required.",
    });
  }

  let payload;
  try {
    payload = jwt.verify(token, getJwtSecret(), {
      algorithms: ["HS256"],
      issuer: JWT_ISSUER,
    });
  } catch (error) {
    if (error.statusCode === 503) {
      return response.status(503).json({
        status: "error",
        message: error.message,
      });
    }

    return response.status(401).json({
      status: "error",
      message: "The token is invalid or expired.",
    });
  }

  if (!payload || typeof payload === "string" || typeof payload.sub !== "string") {
    return response.status(401).json({
      status: "error",
      message: "The token is invalid or expired.",
    });
  }

  try {
    const user = await User.findById(payload.sub).select("_id name email role workspace +tokenVersion");
    if (!user) {
      return response.status(401).json({
        status: "error",
        message: "The token is invalid or expired.",
      });
    }

    if ((payload.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
      return response.status(401).json({
        status: "error",
        message: "The token is invalid or expired.",
      });
    }

    if (!user.workspace) {
      return response.status(403).json({
        status: "error",
        message: "This account has no workspace. Log in again to initialize one.",
      });
    }

    request.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
}
