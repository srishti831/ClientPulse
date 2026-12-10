export const JWT_ISSUER = "clientpulse-api";

export function getJwtSecret() {
  const secret = process.env.JWT_SECRET;

  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    const error = new Error(
      "Authentication is not configured. Set JWT_SECRET to a random value of at least 32 bytes.",
    );
    error.statusCode = 503;
    throw error;
  }

  return secret;
}

export function getJwtExpiry() {
  return process.env.JWT_EXPIRES_IN || "1d";
}
