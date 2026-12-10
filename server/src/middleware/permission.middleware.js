import { hasPermission } from "../constants/roles.js";

export function requirePermission(permission) {
  return function checkPermission(request, response, next) {
    if (!request.user) {
      return response.status(401).json({
        status: "error",
        message: "Authentication is required.",
      });
    }

    if (!hasPermission(request.user.role, permission)) {
      return response.status(403).json({
        status: "error",
        message: "Your role does not have permission to perform this action.",
      });
    }

    return next();
  };
}
