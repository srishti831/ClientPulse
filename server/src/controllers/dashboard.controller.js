import { getWorkspaceDashboard } from "../services/dashboard.service.js";

export async function getDashboard(request, response, next) {
  try {
    const dashboard = await getWorkspaceDashboard(request.user.workspace, new Date(), request.user);
    return response.status(200).json({ dashboard });
  } catch (error) {
    return next(error);
  }
}
