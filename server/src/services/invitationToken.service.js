import crypto from "node:crypto";

const INVITATION_TOKEN_PATTERN = /^[a-f\d]{64}$/i;

export function createInvitationToken() {
  const token = crypto.randomBytes(32).toString("hex");
  return {
    token,
    tokenHash: hashInvitationToken(token),
  };
}

export function isValidInvitationToken(token) {
  return typeof token === "string" && INVITATION_TOKEN_PATTERN.test(token);
}

export function hashInvitationToken(token) {
  if (!isValidInvitationToken(token)) {
    throw new TypeError("Invitation token must be a 32-byte hexadecimal token.");
  }
  return crypto.createHash("sha256").update(token, "hex").digest("hex");
}
