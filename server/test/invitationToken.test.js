import assert from "node:assert/strict";
import test from "node:test";
import WorkspaceInvitation from "../src/models/WorkspaceInvitation.js";
import { acceptInvitation } from "../src/controllers/invitation.controller.js";
import {
  createInvitationToken,
  hashInvitationToken,
  isValidInvitationToken,
} from "../src/services/invitationToken.service.js";

test("invitation tokens use high-entropy hex credentials and deterministic hashes", () => {
  const { token, tokenHash } = createInvitationToken();

  assert.equal(token.length, 64);
  assert.match(token, /^[a-f\d]{64}$/);
  assert.match(tokenHash, /^[a-f\d]{64}$/);
  assert.notEqual(tokenHash, token);
  assert.equal(hashInvitationToken(token), tokenHash);
  assert.equal(isValidInvitationToken(token), true);
  assert.equal(isValidInvitationToken("short-token"), false);
});

test("invitation token hashes are excluded from normal model reads", () => {
  assert.equal(WorkspaceInvitation.schema.path("tokenHash").options.select, false);
  assert.equal(WorkspaceInvitation.schema.path("token"), undefined);
});

test("invitation acceptance rejects malformed tokens before opening a database session", async () => {
  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await acceptInvitation(
    { body: { token: "not-a-token", name: "Sam Lee", password: "a-strong-password" } },
    response,
    (error) => { throw error; },
  );

  assert.equal(response.statusCode, 400);
  assert.match(response.body.message, /invalid, expired, or already used/);
});
