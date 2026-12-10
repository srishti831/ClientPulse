export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export async function apiRequest(path, options = {}) {
  const { token, headers: suppliedHeaders, ...requestOptions } = options;
  const headers = new Headers(suppliedHeaders ?? {});
  headers.set("Accept", "application/json");

  if (requestOptions.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response;
  try {
    const apiUrl = import.meta.env.VITE_API_URL || "";
    response = await fetch(`${apiUrl}${path}`, { ...requestOptions, headers });
  } catch {
    throw new ApiError("Unable to connect to ClientPulse. Check that the backend is running and try again.", 0);
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    // Keep the response handling predictable when a proxy returns non-JSON content.
  }

  if (!response.ok) {
    if (response.status === 401 && token && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("clientpulse:unauthorized", { detail: { token } }));
    }
    const message = response.status >= 500
      ? (payload?.message || "ClientPulse encountered a server error. Please try again.")
      : (payload?.message || "The request could not be completed.");
    throw new ApiError(message, response.status);
  }

  return payload;
}

export function getFriendlyError(error) {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Please try again.";
}
