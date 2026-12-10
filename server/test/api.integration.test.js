import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import os from "node:os";
import test from "node:test";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import app from "../src/app.js";
import Activity from "../src/models/Activity.js";
import Client from "../src/models/Client.js";
import Deal from "../src/models/Deal.js";
import FollowUp from "../src/models/FollowUp.js";
import WorkspaceInvitation from "../src/models/WorkspaceInvitation.js";
import User from "../src/models/User.js";
import { hashInvitationToken } from "../src/services/invitationToken.service.js";

const mongoUri = process.env.CLIENTPULSE_TEST_MONGODB_URI;
const JWT_SECRET = "clientpulse-isolated-integration-test-secret-only";
const CLIENT_CSV_PREFIX = "clientpulse-";

async function api(baseUrl, path, { token, method = "GET", body, formData, rawBody } = {}) {
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (rawBody !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: formData ?? (body === undefined ? rawBody : JSON.stringify(body)),
  });
  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json")
    ? await response.json()
    : await response.text();
  return { response, payload };
}

function csvUpload(contents, { filename = "clients.csv", mimeType = "text/csv" } = {}) {
  const formData = new FormData();
  formData.append("file", new Blob([contents], { type: mimeType }), filename);
  return formData;
}

function dateText(offset) {
  return new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
}

function signExpiredToken(userId) {
  return jwt.sign({}, JWT_SECRET, {
    algorithm: "HS256",
    subject: userId,
    issuer: "clientpulse-api",
    expiresIn: "-1s",
  });
}

test("authenticated API integration, permission, isolation, and file checks", {
  skip: !mongoUri && "Set CLIENTPULSE_TEST_MONGODB_URI to a local isolated test database.",
}, async (t) => {
  const uri = new URL(mongoUri);
  const databaseName = uri.pathname.replace(/^\//, "");
  assert.ok(["127.0.0.1", "localhost", "::1"].includes(uri.hostname), "integration tests must use loopback MongoDB");
  assert.ok(databaseName.includes("clientpulse_review_test"), "integration tests require a disposable clientpulse_review_test database");

  process.env.JWT_SECRET = JWT_SECRET;
  process.env.GEMINI_API_KEY = "";
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5_000 });
  await mongoose.connection.dropDatabase();

  const httpServer = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    httpServer.once("listening", resolve);
    httpServer.once("error", reject);
  });
  const baseUrl = `http://127.0.0.1:${httpServer.address().port}`;

  t.after(async () => {
    const serverClosed = new Promise((resolve) => httpServer.close(resolve));
    httpServer.closeAllConnections();
    await serverClosed;
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  const register = async (name, email, extra = {}) => api(baseUrl, "/api/auth/register", {
    method: "POST",
    body: { name, email, password: "strong-test-password", ...extra },
  });
  const login = async (email, password = "strong-test-password") => api(baseUrl, "/api/auth/login", {
    method: "POST", body: { email, password },
  });

  const ownerRegistration = await register("Owner", "owner@review.test", {
    companyName: "Northstar Review",
    workspaceName: "Northstar",
    role: "sales",
  });
  assert.equal(ownerRegistration.response.status, 201);
  assert.equal(ownerRegistration.payload.user.role, "admin", "public signup must ignore the submitted role");
  const ownerLogin = await login("owner@review.test");
  assert.equal(ownerLogin.response.status, 200);
  const adminToken = ownerLogin.payload.token;
  const workspaceId = ownerLogin.payload.user.workspaceId;
  const storedOwner = await User.findById(ownerLogin.payload.user.id).select("+password");
  assert.notEqual(storedOwner.password, "strong-test-password", "password must be hashed");
  assert.equal(await storedOwner.comparePassword("strong-test-password"), true);

  const forgedSignup = await register("Intruder", "intruder@review.test", {
    role: "sales",
    workspace: workspaceId,
    workspaceId,
    companyName: "Intruder Co",
    workspaceName: "Separate tenant",
  });
  assert.equal(forgedSignup.response.status, 201);
  assert.equal(forgedSignup.payload.user.role, "admin");
  assert.notEqual(forgedSignup.payload.user.workspaceId, workspaceId, "public signup must create its own workspace");
  const outsiderLogin = await login("intruder@review.test");
  const outsiderToken = outsiderLogin.payload.token;
  const emptyWorkspaceRegistration = await register("Empty", "empty@review.test", { companyName: "Empty Co" });
  assert.equal(emptyWorkspaceRegistration.response.status, 201);
  const emptyWorkspaceToken = (await login("empty@review.test")).payload.token;

  assert.equal((await register("Duplicate", "owner@review.test")).response.status, 409);
  assert.equal((await login("owner@review.test", "incorrect-password")).response.status, 401);
  assert.equal((await api(baseUrl, "/api/auth/login", { method: "POST", body: { email: "", password: "" } })).response.status, 400);
  assert.equal((await api(baseUrl, "/api/auth/me")).response.status, 401);
  assert.equal((await api(baseUrl, "/api/auth/me", { token: "not.a.jwt" })).response.status, 401);
  assert.equal((await api(baseUrl, "/api/auth/me", { token: signExpiredToken(ownerLogin.payload.user.id) })).response.status, 401);

  const profileEmailConflict = await api(baseUrl, "/api/auth/profile", {
    method: "PATCH", token: adminToken, body: { email: "intruder@review.test" },
  });
  assert.equal(profileEmailConflict.response.status, 409);
  const profileUpdate = await api(baseUrl, "/api/auth/profile", {
    method: "PATCH", token: adminToken, body: { name: "Owner Updated" },
  });
  assert.equal(profileUpdate.response.status, 200);
  assert.equal(profileUpdate.payload.user.name, "Owner Updated");
  assert.equal((await api(baseUrl, "/api/auth/profile", { method: "PATCH", token: adminToken, body: { role: "sales" } })).response.status, 400);
  assert.equal((await api(baseUrl, "/api/auth/password", { method: "PATCH", token: adminToken, body: { currentPassword: "bad", newPassword: "new-test-password" } })).response.status, 400);
  assert.equal((await api(baseUrl, "/api/auth/password", { method: "PATCH", token: adminToken, body: { currentPassword: "strong-test-password", newPassword: "strong-test-password" } })).response.status, 400);
  const passwordChange = await api(baseUrl, "/api/auth/password", {
    method: "PATCH", token: adminToken,
    body: { currentPassword: "strong-test-password", newPassword: "new-test-password" },
  });
  assert.equal(passwordChange.response.status, 200);
  assert.equal((await api(baseUrl, "/api/auth/me", { token: adminToken })).response.status, 401, "password changes must revoke older sessions");
  assert.equal((await api(baseUrl, "/api/auth/me", { token: passwordChange.payload.token })).response.status, 200, "the password change response must preserve the current session with a new token");
  assert.equal((await login("owner@review.test", "strong-test-password")).response.status, 401);
  const changedPasswordLogin = await login("owner@review.test", "new-test-password");
  assert.equal(changedPasswordLogin.response.status, 200);
  const currentAdminToken = passwordChange.payload.token;

  const workspaceResponse = await api(baseUrl, "/api/workspace", { token: currentAdminToken });
  assert.equal(workspaceResponse.response.status, 200);
  assert.equal(workspaceResponse.payload.workspace.id, workspaceId);
  assert.equal((await api(baseUrl, "/api/workspace", { method: "PATCH", token: outsiderToken, body: { companyName: "Changed" } })).response.status, 200, "separate workspace owner should manage their own workspace");
  assert.equal((await api(baseUrl, "/api/workspace", { method: "PATCH", token: currentAdminToken, body: { owner: forgedSignup.payload.user.id } })).response.status, 400);

  const managerInvite = await api(baseUrl, "/api/invitations", {
    method: "POST", token: currentAdminToken, body: { email: "manager@review.test", role: "manager" },
  });
  assert.equal(managerInvite.response.status, 201);
  const salesInvite = await api(baseUrl, "/api/invitations", {
    method: "POST", token: currentAdminToken, body: { email: "sales@review.test", role: "sales" },
  });
  assert.equal(salesInvite.response.status, 201);
  assert.equal((await api(baseUrl, "/api/invitations", { method: "POST", token: currentAdminToken, body: { email: "admin-invite@review.test", role: "admin" } })).response.status, 400);
  assert.equal((await api(baseUrl, "/api/invitations", { method: "POST", token: managerInvite.payload.acceptanceToken, body: { email: "blocked@review.test", role: "sales" } })).response.status, 401);

  const acceptInvite = async (invitation, name) => api(baseUrl, "/api/invitations/accept", {
    method: "POST",
    body: { token: invitation.payload.acceptanceToken, name, password: "strong-test-password" },
  });
  const managerAcceptance = await acceptInvite(managerInvite, "Manager");
  const salesAcceptance = await acceptInvite(salesInvite, "Sales");
  assert.equal(managerAcceptance.response.status, 201);
  assert.equal(salesAcceptance.response.status, 201);
  const managerToken = managerAcceptance.payload.token;
  const salesToken = salesAcceptance.payload.token;
  assert.equal(managerAcceptance.payload.user.role, "manager");
  assert.equal(salesAcceptance.payload.user.role, "sales");
  assert.equal(managerAcceptance.payload.user.workspaceId, workspaceId);
  assert.equal((await api(baseUrl, "/api/invitations/accept", { method: "POST", body: { token: managerInvite.payload.acceptanceToken, name: "Replay", password: "strong-test-password" } })).response.status, 400);
  const pendingInvite = await api(baseUrl, "/api/invitations", { method: "POST", token: currentAdminToken, body: { email: "pending@review.test", role: "sales" } });
  assert.equal(pendingInvite.response.status, 201);
  const pendingInvitationId = pendingInvite.payload.invitation.id;
  const pendingInvitationToken = pendingInvite.payload.acceptanceToken;
  const pendingList = await api(baseUrl, "/api/invitations", { token: currentAdminToken });
  const listedPendingInvite = pendingList.payload.invitations.find((item) => item.email === "pending@review.test");
  assert.ok(listedPendingInvite);
  assert.equal(JSON.stringify(listedPendingInvite).includes("token"), false, "pending invitation listing must never reveal its raw token or hash");
  for (const token of [managerToken, salesToken]) {
    assert.equal((await api(baseUrl, `/api/invitations/${pendingInvitationId}/resend`, { method: "POST", token })).response.status, 403);
    assert.equal((await api(baseUrl, `/api/invitations/${pendingInvitationId}`, { method: "DELETE", token })).response.status, 403);
  }
  assert.equal((await api(baseUrl, `/api/invitations/${pendingInvitationId}/resend`, { method: "POST", token: outsiderToken })).response.status, 404, "an admin from another workspace cannot resend this invitation");
  const priorExpiry = new Date(listedPendingInvite.expiresAt);
  const resentInvite = await api(baseUrl, `/api/invitations/${pendingInvitationId}/resend`, { method: "POST", token: currentAdminToken });
  assert.equal(resentInvite.response.status, 200);
  assert.notEqual(resentInvite.payload.acceptanceToken, pendingInvitationToken);
  assert.ok(new Date(resentInvite.payload.invitation.expiresAt) > priorExpiry, "resending must refresh the expiry window");
  const rotatedInvitation = await WorkspaceInvitation.findById(pendingInvitationId).select("+tokenHash");
  assert.equal(rotatedInvitation.tokenHash, hashInvitationToken(resentInvite.payload.acceptanceToken));
  assert.equal((await api(baseUrl, "/api/invitations/accept", { method: "POST", body: { token: pendingInvitationToken, name: "Old Link", password: "strong-test-password" } })).response.status, 400, "resending must invalidate the old link");
  const resentAcceptance = await api(baseUrl, "/api/invitations/accept", { method: "POST", body: { token: resentInvite.payload.acceptanceToken, name: "Pending Invite", password: "strong-test-password" } });
  assert.equal(resentAcceptance.response.status, 201, "the replacement link must remain usable once");
  assert.equal((await api(baseUrl, "/api/invitations/accept", { method: "POST", body: { token: resentInvite.payload.acceptanceToken, name: "Replay", password: "strong-test-password" } })).response.status, 400);

  const invitationToRevoke = await api(baseUrl, "/api/invitations", { method: "POST", token: currentAdminToken, body: { email: "revoke@review.test", role: "manager" } });
  assert.equal(invitationToRevoke.response.status, 201);
  const revokedInvitationId = invitationToRevoke.payload.invitation.id;
  const revokeResult = await api(baseUrl, `/api/invitations/${revokedInvitationId}`, { method: "DELETE", token: currentAdminToken });
  assert.equal(revokeResult.response.status, 200);
  assert.equal((await api(baseUrl, "/api/invitations/accept", { method: "POST", body: { token: invitationToRevoke.payload.acceptanceToken, name: "Revoked", password: "strong-test-password" } })).response.status, 400, "revoking must invalidate the invitation link");
  assert.equal((await api(baseUrl, `/api/invitations/${revokedInvitationId}`, { method: "DELETE", token: currentAdminToken })).response.status, 404);
  assert.equal((await api(baseUrl, `/api/invitations/${revokedInvitationId}/resend`, { method: "POST", token: currentAdminToken })).response.status, 404);
  const expiredToken = "a".repeat(64);
  await WorkspaceInvitation.create({
    workspace: workspaceId,
    email: "expired@review.test",
    role: "sales",
    tokenHash: hashInvitationToken(expiredToken),
    invitedBy: ownerRegistration.payload.user.id,
    expiresAt: new Date(Date.now() - 60_000),
  });
  assert.equal((await api(baseUrl, "/api/invitations/accept", { method: "POST", body: { token: expiredToken, name: "Expired", password: "strong-test-password" } })).response.status, 400);

  const members = await api(baseUrl, "/api/team", { token: currentAdminToken });
  assert.equal(members.response.status, 200);
  const ownerMember = members.payload.members.find((member) => member.isOwner);
  assert.ok(ownerMember);
  assert.equal((await api(baseUrl, `/api/team/${ownerMember.id}/role`, { method: "PATCH", token: currentAdminToken, body: { role: "manager" } })).response.status, 403);
  assert.equal((await api(baseUrl, `/api/team/${ownerMember.id}`, { method: "DELETE", token: currentAdminToken })).response.status, 403);
  for (const token of [managerToken, salesToken]) {
    assert.equal((await api(baseUrl, "/api/team", { token })).response.status, 403);
    assert.equal((await api(baseUrl, "/api/invitations", { token })).response.status, 403);
    assert.equal((await api(baseUrl, "/api/invitations", { method: "POST", token, body: { email: "blocked2@review.test", role: "sales" } })).response.status, 403);
  }
  assert.equal((await api(baseUrl, "/api/workspace", { method: "PATCH", token: managerToken, body: { companyName: "Forbidden" } })).response.status, 403);
  const salesMember = members.payload.members.find((member) => member.email === "sales@review.test");
  assert.equal((await api(baseUrl, `/api/team/${salesMember.id}/role`, { method: "PATCH", token: managerToken, body: { role: "manager" } })).response.status, 403);
  assert.equal((await api(baseUrl, `/api/team/${salesMember.id}/role`, { method: "PATCH", token: currentAdminToken, body: { role: "manager" } })).response.status, 200);
  assert.equal((await api(baseUrl, `/api/team/${salesMember.id}/role`, { method: "PATCH", token: currentAdminToken, body: { role: "sales" } })).response.status, 200);

  const outsiderClient = await api(baseUrl, "/api/clients", {
    method: "POST", token: outsiderToken, body: { companyName: "Outsider Client" },
  });
  assert.equal(outsiderClient.response.status, 201);
  const outsiderClientId = outsiderClient.payload.client._id;

  const invalidClient = await api(baseUrl, "/api/clients", { method: "POST", token: salesToken, body: { companyName: "", email: "not-an-email" } });
  assert.equal(invalidClient.response.status, 400);
  assert.equal((await api(baseUrl, "/api/clients", { method: "POST", token: salesToken, body: { companyName: "Bad date", contractRenewalDate: "2026-02-31" } })).response.status, 400);
  const clientCreate = await api(baseUrl, "/api/clients", {
    method: "POST", token: salesToken,
    body: { companyName: "Northstar Client", email: "client@review.test", contractRenewalDate: dateText(40), workspace: forgedSignup.payload.user.workspaceId },
  });
  assert.equal(clientCreate.response.status, 201);
  const client = clientCreate.payload.client;
  assert.equal(client.workspace.toString(), workspaceId);
  assert.equal((await api(baseUrl, `/api/clients/${outsiderClientId}`, { token: salesToken })).response.status, 404);
  assert.equal((await api(baseUrl, `/api/clients/${outsiderClientId}`, { method: "PATCH", token: salesToken, body: { companyName: "Cross tenant" } })).response.status, 404);
  assert.equal((await api(baseUrl, `/api/clients/${outsiderClientId}`, { method: "DELETE", token: currentAdminToken })).response.status, 404);
  assert.equal((await api(baseUrl, `/api/clients/${client._id}`, { method: "DELETE", token: salesToken })).response.status, 403);

  const contactCreate = await api(baseUrl, `/api/clients/${client._id}/contacts`, {
    method: "POST", token: salesToken, body: { name: "Taylor Contact", email: "TAYLOR@REVIEW.TEST" },
  });
  assert.equal(contactCreate.response.status, 201);
  const contactId = contactCreate.payload.contact._id;
  assert.equal(contactCreate.payload.contact.email, "taylor@review.test");
  assert.equal((await api(baseUrl, `/api/clients/${client._id}/contacts/${contactId}`, { method: "PATCH", token: salesToken, body: { jobTitle: "Lead" } })).response.status, 200);
  assert.equal((await api(baseUrl, `/api/clients/${client._id}/contacts/${contactId}`, { method: "DELETE", token: salesToken })).response.status, 403);
  assert.equal((await api(baseUrl, `/api/clients/${outsiderClientId}/contacts/${contactId}`, { token: outsiderToken })).response.status, 404);
  assert.equal((await api(baseUrl, `/api/clients/${client._id}/contacts/${contactId}`, { token: outsiderToken })).response.status, 404);

  const dealCreate = await api(baseUrl, "/api/deals", {
    method: "POST", token: salesToken,
    body: { title: "Design project", client: client._id, dealValue: 12500.5, expectedClosingDate: "2026-08-10", workspace: forgedSignup.payload.user.workspaceId },
  });
  assert.equal(dealCreate.response.status, 201);
  const deal = dealCreate.payload.deal;
  assert.equal(deal.workspace.toString(), workspaceId);
  assert.equal((await api(baseUrl, "/api/deals", { method: "POST", token: salesToken, body: { title: "Invalid value", client: client._id, dealValue: -1, expectedClosingDate: "2026-01-01" } })).response.status, 400);
  assert.equal((await api(baseUrl, "/api/deals", { method: "POST", token: salesToken, body: { title: "Invalid date", client: client._id, dealValue: 1, expectedClosingDate: "2026-02-31" } })).response.status, 400);
  assert.equal((await api(baseUrl, `/api/deals/${deal._id}`, { method: "PATCH", token: salesToken, body: { status: "proposal sent" } })).response.status, 200);
  assert.equal((await api(baseUrl, `/api/deals/${deal._id}`, { token: outsiderToken })).response.status, 404);
  assert.equal((await api(baseUrl, `/api/deals/${deal._id}`, { method: "DELETE", token: salesToken })).response.status, 403);

  const overdueDate = "2000-01-01";
  assert.equal((await api(baseUrl, "/api/follow-ups", { method: "POST", token: salesToken, body: { title: "Invalid date", dueDate: "2026-02-31", client: client._id } })).response.status, 400);
  const followUpCreate = await api(baseUrl, "/api/follow-ups", {
    method: "POST", token: salesToken,
    body: { title: "Overdue task", notes: "Call back", dueDate: overdueDate, client: client._id },
  });
  assert.equal(followUpCreate.response.status, 201);
  const followUpId = followUpCreate.payload.followUp._id;
  assert.equal(followUpCreate.payload.followUp.isOverdue, true);
  const healthWithOverdueFollowUp = await api(baseUrl, `/api/clients/${client._id}`, { token: salesToken });
  assert.equal(healthWithOverdueFollowUp.payload.client.healthScore.overdueFollowUps, 1);
  assert.ok(healthWithOverdueFollowUp.payload.client.healthScore.score >= 0 && healthWithOverdueFollowUp.payload.client.healthScore.score <= 100);
  assert.equal((await api(baseUrl, "/api/follow-ups", { method: "POST", token: salesToken, body: { title: "Bad target", dueDate: overdueDate, client: client._id, deal: deal._id } })).response.status, 400);
  assert.equal((await api(baseUrl, "/api/follow-ups", { method: "POST", token: salesToken, body: { title: "Foreign target", dueDate: overdueDate, deal: outsiderClientId } })).response.status, 404);
  assert.equal((await api(baseUrl, `/api/follow-ups/${followUpId}`, { token: outsiderToken })).response.status, 404);
  assert.equal((await api(baseUrl, "/api/follow-ups/overdue", { token: salesToken })).payload.followUps.some((item) => item._id === followUpId), true);
  assert.equal((await api(baseUrl, `/api/follow-ups/${followUpId}`, { method: "DELETE", token: salesToken })).response.status, 403);

  const dateOnly = dateText;
  const contractBody = { contractName: "Annual Retainer", client: client._id, startDate: dateOnly(-10), endDate: dateOnly(100), renewalDate: dateOnly(5), value: 20000 };
  assert.equal((await api(baseUrl, "/api/contracts", { method: "POST", token: salesToken, body: contractBody })).response.status, 403);
  const contractCreate = await api(baseUrl, "/api/contracts", { method: "POST", token: currentAdminToken, body: contractBody });
  assert.equal(contractCreate.response.status, 201);
  const contract = contractCreate.payload.contract;
  assert.equal((await api(baseUrl, "/api/contracts", { token: salesToken })).response.status, 200);
  assert.equal((await api(baseUrl, `/api/contracts/${contract._id}`, { token: outsiderToken })).response.status, 404);
  assert.equal((await api(baseUrl, `/api/contracts/${contract._id}`, { method: "PATCH", token: salesToken, body: { status: "renewed" } })).response.status, 403);
  assert.equal((await api(baseUrl, `/api/contracts/${contract._id}`, { method: "PATCH", token: managerToken, body: { endDate: dateOnly(-11) } })).response.status, 400);
  assert.equal((await api(baseUrl, `/api/contracts/${contract._id}`, { method: "DELETE", token: salesToken })).response.status, 403);
  const upcoming = await api(baseUrl, "/api/contracts/upcoming-renewals?days=30", { token: salesToken });
  assert.equal(upcoming.response.status, 200);
  assert.equal(upcoming.payload.renewals.some((item) => item._id === contract._id), true);

  for (const token of [currentAdminToken, managerToken, salesToken]) {
    assert.equal((await api(baseUrl, "/api/dashboard", { token })).response.status, 200);
    assert.equal((await api(baseUrl, "/api/activities", { token })).response.status, 200);
  }
  const dashboard = await api(baseUrl, "/api/dashboard", { token: currentAdminToken });
  assert.equal(dashboard.payload.dashboard.summary.totalClients, 1);
  assert.equal(dashboard.payload.dashboard.summary.activeDeals, 1);
  assert.equal(dashboard.payload.dashboard.summary.upcomingContractRenewals, 1);
  assert.equal(dashboard.payload.dashboard.summary.pendingFollowUps, 1);
  assert.equal(dashboard.payload.dashboard.summary.overdueFollowUps, 1);
  assert.equal(dashboard.payload.dashboard.dealPipeline.find((stage) => stage.stage === "proposal sent").count, 1);
  assert.equal((await api(baseUrl, "/api/activities?recordType=deal&limit=1", { token: currentAdminToken })).payload.pagination.limit, 1);
  assert.equal((await api(baseUrl, "/api/activities?recordType=bogus", { token: currentAdminToken })).response.status, 400);
  assert.equal((await api(baseUrl, "/api/activities?search=Northstar", { token: outsiderToken })).payload.pagination.total, 0);
  const completedFollowUp = await api(baseUrl, `/api/follow-ups/${followUpId}/complete`, { method: "PATCH", token: salesToken });
  assert.equal(completedFollowUp.response.status, 200);
  assert.equal(completedFollowUp.payload.followUp.isOverdue, false);

  const aiNotes = await api(baseUrl, `/api/clients/${client._id}/meeting-notes/generate`, {
    method: "POST", token: salesToken, body: { notes: "Discussed a new timeline." },
  });
  assert.equal(aiNotes.response.status, 503, "AI should fail clearly when no Gemini key is configured");
  assert.match(aiNotes.payload.message, /not configured/i);
  assert.equal((await api(baseUrl, `/api/clients/${outsiderClientId}/meeting-notes/generate`, { method: "POST", token: salesToken, body: { notes: "Private notes" } })).response.status, 404);
  const aiMessage = await api(baseUrl, `/api/deals/${deal._id}/follow-up-message/generate`, {
    method: "POST", token: salesToken, body: { tone: "friendly", channel: "email" },
  });
  assert.equal(aiMessage.response.status, 503);
  assert.equal((await api(baseUrl, `/api/deals/${deal._id}/follow-up-message/generate`, { method: "POST", token: salesToken, body: { tone: "rude", channel: "email" } })).response.status, 400);
  assert.equal((await api(baseUrl, `/api/clients/${client._id}/meeting-notes/save-summary`, { method: "POST", token: salesToken, body: { summary: "Confirmed a revised delivery date." } })).response.status, 201);
  const staleClient = await api(baseUrl, "/api/clients", { method: "POST", token: currentAdminToken, body: { companyName: "Activity health client" } });
  const staleClientId = staleClient.payload.client._id;
  const staleDate = new Date(Date.now() - 100 * 86_400_000);
  await Client.collection.updateOne({ _id: new mongoose.Types.ObjectId(staleClientId), workspace: new mongoose.Types.ObjectId(workspaceId) }, { $set: { createdAt: staleDate, updatedAt: staleDate } });
  await Activity.deleteMany({ workspace: workspaceId, recordType: "client", recordId: staleClientId });
  const staleHealth = await api(baseUrl, `/api/clients/${staleClientId}`, { token: salesToken });
  assert.equal(staleHealth.payload.client.healthScore.score, 70);
  assert.equal((await api(baseUrl, `/api/clients/${staleClientId}/meeting-notes/save-summary`, { method: "POST", token: salesToken, body: { summary: "A fresh client meeting happened today." } })).response.status, 201);
  const refreshedHealth = await api(baseUrl, `/api/clients/${staleClientId}`, { token: salesToken });
  assert.equal(refreshedHealth.payload.client.healthScore.score, 100, "a client activity timeline entry should refresh health score recency");
  assert.equal((await api(baseUrl, "/api/dashboard", { token: salesToken })).response.status, 200, "AI failure must not affect other app APIs");

  assert.equal((await api(baseUrl, "/api/clients/export", { token: salesToken })).response.status, 403);
  const tempFilesBeforeUploads = new Set((await readdir(os.tmpdir())).filter((name) => name.startsWith(CLIENT_CSV_PREFIX) && name.endsWith(".csv")));
  const importedCsv = csvUpload([
    "companyName,email",
    "One,duplicate@review.test",
    "Duplicate,duplicate@review.test",
    "No Email, ",
    "Existing,client@review.test",
  ].join("\r\n"));
  const unsupportedCsv = csvUpload("companyName,workspace\nBad,forbidden", { mimeType: "text/csv" });
  const unsupportedHeaders = await api(baseUrl, "/api/clients/import", { method: "POST", token: currentAdminToken, formData: unsupportedCsv });
  assert.equal(unsupportedHeaders.response.status, 400, "CSV workspace columns must be rejected");
  const importResult = await api(baseUrl, "/api/clients/import", { method: "POST", token: currentAdminToken, formData: importedCsv });
  assert.equal(importResult.response.status, 200);
  assert.equal(importResult.payload.summary.importedCount, 2);
  assert.equal(importResult.payload.summary.skippedCount, 2);
  assert.match(importResult.payload.skippedRows[0].reason, /duplicate email/i);
  assert.match(importResult.payload.skippedRows[1].reason, /already exists/i);
  assert.equal((await api(baseUrl, "/api/clients/import", { method: "POST", token: salesToken, formData: csvUpload("companyName\nBlocked") })).response.status, 403);
  assert.equal((await api(baseUrl, "/api/clients/export", { token: managerToken })).response.status, 200);
  assert.equal((await api(baseUrl, "/api/clients/import", { method: "POST", token: managerToken, formData: csvUpload("companyName\nManager import") })).response.status, 200);

  for (const [contents, fileOptions, expectedStatus] of [
    ["companyName\n", {}, 400],
    ["companyName,email\n\"broken,example@test.invalid", {}, 400],
    ["companyName\nBad", { filename: "clients.txt" }, 415],
    ["companyName\nBad", { mimeType: "application/json" }, 415],
    ["companyName\n" + Array.from({ length: 1001 }, (_, i) => `Row ${i}`).join("\n"), {}, 413],
    ["companyName\n" + "x".repeat(2 * 1024 * 1024 + 1), {}, 413],
  ]) {
    const result = await api(baseUrl, "/api/clients/import", {
      method: "POST", token: currentAdminToken, formData: csvUpload(contents, fileOptions),
    });
    assert.equal(result.response.status, expectedStatus, `CSV rejection status for ${fileOptions.filename || fileOptions.mimeType || expectedStatus}`);
  }
  const csvFilesAfterUploads = new Set((await readdir(os.tmpdir())).filter((name) => name.startsWith(CLIENT_CSV_PREFIX) && name.endsWith(".csv")));
  assert.deepEqual([...csvFilesAfterUploads].filter((name) => !tempFilesBeforeUploads.has(name)), [], "uploaded temporary CSV files must be removed after requests finish");

  const formulaClient = await api(baseUrl, "/api/clients", {
    method: "POST", token: currentAdminToken, body: { companyName: "=1+1" },
  });
  assert.equal(formulaClient.response.status, 201);
  const exported = await api(baseUrl, "/api/clients/export", { token: currentAdminToken });
  assert.equal(exported.response.status, 200);
  assert.match(exported.payload, /"'=1\+1"/, "CSV export must neutralize spreadsheet formulas");
  assert.doesNotMatch(exported.payload, new RegExp(outsiderClientId));

  const isolatedWorkspaceDashboard = await api(baseUrl, "/api/dashboard", { token: outsiderToken });
  assert.equal(isolatedWorkspaceDashboard.response.status, 200);
  assert.equal(isolatedWorkspaceDashboard.payload.dashboard.summary.totalClients, 1, "separate workspace should count only its own client");
  const emptyWorkspaceDashboard = await api(baseUrl, "/api/dashboard", { token: emptyWorkspaceToken });
  assert.equal(emptyWorkspaceDashboard.response.status, 200);
  assert.equal(emptyWorkspaceDashboard.payload.dashboard.summary.totalClients, 0);
  assert.deepEqual(emptyWorkspaceDashboard.payload.dashboard.dealPipeline.map((stage) => stage.count), [0, 0, 0, 0, 0, 0, 0]);
  const emptyWorkspaceClients = await api(baseUrl, "/api/clients", { token: emptyWorkspaceToken });
  assert.deepEqual(emptyWorkspaceClients.payload.clients, []);

  assert.equal((await api(baseUrl, `/api/clients/${client._id}/contacts/${contactId}`, { method: "DELETE", token: managerToken })).response.status, 200);
  const dealFollowUp = await api(baseUrl, "/api/follow-ups", {
    method: "POST", token: currentAdminToken,
    body: { title: "Deal-only follow-up", dueDate: dateOnly(4), deal: deal._id },
  });
  assert.equal(dealFollowUp.response.status, 201);
  assert.equal((await api(baseUrl, `/api/deals/${deal._id}`, { method: "DELETE", token: currentAdminToken })).response.status, 200);
  assert.equal((await api(baseUrl, `/api/follow-ups/${followUpId}`, { token: currentAdminToken })).response.status, 200, "deleting a deal must preserve client-linked follow-ups");
  assert.equal((await api(baseUrl, `/api/follow-ups/${dealFollowUp.payload.followUp._id}`, { token: currentAdminToken })).response.status, 404, "deleting a deal must delete deal-linked follow-ups");
  assert.equal((await api(baseUrl, `/api/follow-ups/${followUpId}`, { method: "DELETE", token: currentAdminToken })).response.status, 200);
  assert.equal((await api(baseUrl, `/api/contracts/${contract._id}`, { method: "DELETE", token: managerToken })).response.status, 200);

  const cascadeClient = await api(baseUrl, "/api/clients", { method: "POST", token: currentAdminToken, body: { companyName: "Cascade client" } });
  const cascadeClientId = cascadeClient.payload.client._id;
  const cascadeContact = await api(baseUrl, `/api/clients/${cascadeClientId}/contacts`, { method: "POST", token: currentAdminToken, body: { name: "Cascade contact" } });
  const cascadeDeal = await api(baseUrl, "/api/deals", { method: "POST", token: currentAdminToken, body: { title: "Cascade deal", client: cascadeClientId, dealValue: 1, expectedClosingDate: dateOnly(10) } });
  const cascadeFollowUp = await api(baseUrl, "/api/follow-ups", { method: "POST", token: currentAdminToken, body: { title: "Cascade follow-up", dueDate: dateOnly(3), deal: cascadeDeal.payload.deal._id } });
  const cascadeContract = await api(baseUrl, "/api/contracts", { method: "POST", token: currentAdminToken, body: { ...contractBody, contractName: "Cascade contract", client: cascadeClientId } });
  assert.equal((await api(baseUrl, `/api/clients/${cascadeClientId}`, { method: "DELETE", token: currentAdminToken })).response.status, 200);
  for (const path of [
    `/api/clients/${cascadeClientId}`,
    `/api/clients/${cascadeClientId}/contacts/${cascadeContact.payload.contact._id}`,
    `/api/deals/${cascadeDeal.payload.deal._id}`,
    `/api/follow-ups/${cascadeFollowUp.payload.followUp._id}`,
    `/api/contracts/${cascadeContract.payload.contract._id}`,
  ]) assert.equal((await api(baseUrl, path, { token: currentAdminToken })).response.status, 404, `cascade should remove ${path}`);

  const removedManagerId = managerAcceptance.payload.user.id;
  assert.equal((await api(baseUrl, `/api/team/${removedManagerId}`, { method: "DELETE", token: currentAdminToken })).response.status, 200);
  assert.equal((await api(baseUrl, "/api/auth/me", { token: managerToken })).response.status, 401, "removed employees' JWTs must stop authenticating");
});

test("teams keep clients shared while scoping assigned work to teams and workspaces", {
  skip: !mongoUri && "Set CLIENTPULSE_TEST_MONGODB_URI to a local isolated test database.",
}, async (t) => {
  const sourceUri = new URL(mongoUri);
  const sourceDatabase = sourceUri.pathname.replace(/^\//, "");
  assert.ok(["127.0.0.1", "localhost", "::1"].includes(sourceUri.hostname), "integration tests must use loopback MongoDB");
  assert.ok(sourceDatabase.includes("clientpulse_review_test"), "integration tests require a disposable clientpulse_review_test database");
  sourceUri.pathname = `/${sourceDatabase}_teams`;

  process.env.JWT_SECRET = JWT_SECRET;
  process.env.GEMINI_API_KEY = "";
  await mongoose.connect(sourceUri.toString(), { serverSelectionTimeoutMS: 5_000 });
  await mongoose.connection.dropDatabase();

  const httpServer = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    httpServer.once("listening", resolve);
    httpServer.once("error", reject);
  });
  const baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
  t.after(async () => {
    const serverClosed = new Promise((resolve) => httpServer.close(resolve));
    httpServer.closeAllConnections();
    await serverClosed;
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  const register = async (name, email) => api(baseUrl, "/api/auth/register", {
    method: "POST",
    body: { name, email, password: "strong-test-password", companyName: "Team Scope Co", workspaceName: "Team Scope" },
  });
  const login = async (email) => api(baseUrl, "/api/auth/login", {
    method: "POST", body: { email, password: "strong-test-password" },
  });
  const ownerSignup = await register("Team Admin", "team-admin@review.test");
  const ownerLogin = await login("team-admin@review.test");
  const adminToken = ownerLogin.payload.token;
  const workspaceId = ownerLogin.payload.user.workspaceId;

  const inviteAndAccept = async (email, role, name) => {
    const invitation = await api(baseUrl, "/api/invitations", {
      method: "POST", token: adminToken, body: { email, role },
    });
    assert.equal(invitation.response.status, 201);
    return api(baseUrl, "/api/invitations/accept", {
      method: "POST", body: { token: invitation.payload.acceptanceToken, name, password: "strong-test-password" },
    });
  };
  const managerA = await inviteAndAccept("manager-a@review.test", "manager", "Manager A");
  const managerB = await inviteAndAccept("manager-b@review.test", "manager", "Manager B");
  const salesA = await inviteAndAccept("sales-a@review.test", "sales", "Sales A");
  const salesB = await inviteAndAccept("sales-b@review.test", "sales", "Sales B");
  const managerAToken = managerA.payload.token;
  const managerBToken = managerB.payload.token;
  const salesAToken = salesA.payload.token;
  const salesBToken = salesB.payload.token;
  const managerAId = managerA.payload.user.id;
  const managerBId = managerB.payload.user.id;
  const salesAId = salesA.payload.user.id;
  const salesBId = salesB.payload.user.id;

  const teamAResponse = await api(baseUrl, "/api/teams", { method: "POST", token: adminToken, body: { name: "Team A", managerIds: [managerAId] } });
  const teamBResponse = await api(baseUrl, "/api/teams", { method: "POST", token: adminToken, body: { name: "Team B", managerIds: [managerBId] } });
  const teamAId = teamAResponse.payload.team.id;
  const teamBId = teamBResponse.payload.team.id;
  assert.equal(teamAResponse.response.status, 201);
  assert.equal(teamBResponse.response.status, 201);
  assert.equal((await api(baseUrl, "/api/teams", { token: adminToken })).payload.isMainAdmin, true);
  for (const [teamId, employeeId] of [[teamAId, salesAId], [teamBId, salesAId], [teamBId, salesBId]]) {
    assert.equal((await api(baseUrl, `/api/teams/${teamId}/members/${employeeId}`, { method: "POST", token: adminToken })).response.status, 200);
  }

  assert.equal((await api(baseUrl, "/api/teams", { method: "POST", token: managerAToken, body: { name: "Forbidden Team" } })).response.status, 403);
  assert.equal((await api(baseUrl, `/api/teams/${teamBId}`, { method: "PATCH", token: managerAToken, body: { name: "Hijacked" } })).response.status, 403);
  assert.equal((await api(baseUrl, `/api/teams/${teamBId}/members/${salesBId}`, { method: "DELETE", token: managerAToken })).response.status, 403);
  assert.equal((await api(baseUrl, `/api/teams/${teamAId}/members/${salesBId}`, { method: "POST", token: managerAToken })).response.status, 403, "only admins may add employees to teams");
  assert.equal((await api(baseUrl, `/api/teams/${teamAId}/members/${managerBId}`, { method: "POST", token: managerAToken })).response.status, 403, "managers cannot assign other managers to their own team");
  assert.equal((await api(baseUrl, `/api/teams/${teamAId}/members/${salesBId}`, { method: "POST", token: salesAToken })).response.status, 403);
  const managerTeams = await api(baseUrl, "/api/teams", { token: managerAToken });
  assert.equal(managerTeams.payload.isMainAdmin, false);
  assert.deepEqual(managerTeams.payload.teams.map((team) => team.id), [teamAId]);
  assert.equal(managerTeams.payload.teams[0].managers[0].name, "Manager A");
  assert.equal(managerTeams.payload.teams[0].managers[0].email, "manager-a@review.test", "team managers' names and emails are visible to team members");
  assert.equal(managerTeams.payload.teams[0].members.find((member) => member.id === salesAId).email, "sales-a@review.test", "team members' names and emails are visible to teammates");
  const salesTeams = await api(baseUrl, "/api/teams", { token: salesAToken });
  assert.deepEqual(new Set(salesTeams.payload.teams.map((team) => team.id)), new Set([teamAId, teamBId]), "one employee may belong to multiple teams");
  const salesBTeams = await api(baseUrl, "/api/teams", { token: salesBToken });
  assert.equal(salesBTeams.payload.isMainAdmin, false);
  assert.deepEqual(salesBTeams.payload.teams.map((team) => team.id), [teamBId], "employees see only teams they belong to");
  assert.deepEqual(new Set(salesBTeams.payload.teams[0].members.map((member) => member.id)), new Set([managerBId, salesAId, salesBId]), "team members can see the roster for their own team");
  assert.equal(salesBTeams.payload.teams[0].members.find((member) => member.id === salesAId).email, "sales-a@review.test");
  assert.equal(salesBTeams.payload.teams[0].members.some((member) => member.id === managerAId), false, "employees cannot see employees from another team");
  const adminRoster = await api(baseUrl, "/api/teams/workspace-employees", { token: adminToken });
  assert.equal(adminRoster.response.status, 200, "admins can load employees for team membership controls");
  assert.equal((await api(baseUrl, "/api/teams/workspace-employees", { token: managerAToken })).response.status, 403, "managers cannot load team management employee options");
  assert.equal((await api(baseUrl, "/api/teams/workspace-employees", { token: salesAToken })).response.status, 403);
  assert.equal((await api(baseUrl, `/api/teams/${teamAId}`, { method: "PATCH", token: managerAToken, body: { name: "Account Team" } })).response.status, 403, "team managers cannot rename teams");
  assert.equal((await api(baseUrl, `/api/teams/${teamAId}`, { method: "DELETE", token: managerAToken })).response.status, 403, "team managers cannot delete teams");
  assert.equal((await api(baseUrl, `/api/teams/${teamAId}`, { method: "PATCH", token: adminToken, body: { name: "Account Team" } })).response.status, 200, "the main admin can rename teams");

  const temporaryTeam = await api(baseUrl, "/api/teams", { method: "POST", token: adminToken, body: { name: "Temporary Team", managerIds: [managerBId] } });
  assert.equal(temporaryTeam.response.status, 201);
  assert.equal((await api(baseUrl, `/api/teams/${temporaryTeam.payload.team.id}/members/${salesBId}`, { method: "POST", token: adminToken })).response.status, 200);
  assert.equal((await api(baseUrl, `/api/teams/${temporaryTeam.payload.team.id}/members/${managerBId}`, { method: "DELETE", token: adminToken })).response.status, 409, "a team manager must be unassigned as manager before membership removal");
  assert.equal((await api(baseUrl, `/api/teams/${temporaryTeam.payload.team.id}`, { method: "PATCH", token: adminToken, body: { managerIds: [] } })).response.status, 200);
  assert.equal((await api(baseUrl, `/api/teams/${temporaryTeam.payload.team.id}/members/${managerBId}`, { method: "DELETE", token: adminToken })).response.status, 200);
  assert.equal((await api(baseUrl, `/api/teams/${temporaryTeam.payload.team.id}`, { method: "DELETE", token: adminToken })).response.status, 200);
  assert.equal((await api(baseUrl, "/api/auth/me", { token: salesBToken })).response.status, 200, "deleting a team preserves employee accounts");

  const clientResponse = await api(baseUrl, "/api/clients", { method: "POST", token: adminToken, body: { companyName: "Shared Team Client" } });
  const clientId = clientResponse.payload.client._id;
  assert.deepEqual(clientResponse.payload.client.assignedEmployees, [], "admin-created clients may begin without an employee assignment");
  assert.equal((await api(baseUrl, `/api/clients/${clientId}/assignees`, { method: "PATCH", token: managerAToken, body: { add: [salesAId] } })).response.status, 200);
  assert.equal((await api(baseUrl, `/api/clients/${clientId}/assignees`, { method: "PATCH", token: managerBToken, body: { add: [salesBId] } })).response.status, 200);
  assert.equal((await api(baseUrl, `/api/clients/${clientId}/assignees`, { method: "PATCH", token: managerAToken, body: { add: [salesBId] } })).response.status, 403);
  assert.equal((await api(baseUrl, `/api/clients/${clientId}/assignees`, { method: "PATCH", token: managerAToken, body: { add: [salesAId], remove: [managerAId] } })).response.status, 400);
  for (const token of [adminToken, managerAToken, managerBToken, salesAToken, salesBToken]) {
    assert.equal((await api(baseUrl, `/api/clients/${clientId}`, { token })).response.status, 200, "client records remain shared at workspace scope");
  }
  const sharedClient = await api(baseUrl, `/api/clients/${clientId}`, { token: adminToken });
  assert.deepEqual(new Set(sharedClient.payload.client.assignedEmployees.map((employee) => employee._id)), new Set([salesAId, salesBId]));

  const makeDeal = async (token, title) => api(baseUrl, "/api/deals", {
    method: "POST", token,
    body: { title, client: clientId, dealValue: 100, expectedClosingDate: dateText(20) },
  });
  const dealAResponse = await makeDeal(salesAToken, "Team A Deal");
  const dealBResponse = await makeDeal(salesBToken, "Team B Deal");
  const dealAId = dealAResponse.payload.deal._id;
  const dealBId = dealBResponse.payload.deal._id;
  assert.deepEqual(dealAResponse.payload.deal.assignedEmployees.map((employee) => employee._id), [salesAId]);
  assert.deepEqual(dealBResponse.payload.deal.assignedEmployees.map((employee) => employee._id), [salesBId]);
  const dealList = async (token) => (await api(baseUrl, "/api/deals", { token })).payload.deals.map((deal) => deal._id);
  assert.deepEqual(await dealList(salesAToken), [dealAId]);
  assert.deepEqual(await dealList(salesBToken), [dealBId]);
  assert.deepEqual(await dealList(managerAToken), [dealAId]);
  assert.deepEqual(new Set(await dealList(managerBToken)), new Set([dealAId, dealBId]));
  assert.deepEqual(new Set(await dealList(adminToken)), new Set([dealAId, dealBId]));
  assert.equal((await api(baseUrl, `/api/deals/${dealBId}`, { token: managerAToken })).response.status, 404);
  assert.equal((await api(baseUrl, `/api/deals/${dealBId}`, { method: "PATCH", token: managerAToken, body: { title: "Cross team edit" } })).response.status, 404);
  assert.equal((await api(baseUrl, `/api/deals/${dealAId}`, { method: "PATCH", token: managerAToken, body: { assignedEmployees: [salesBId] } })).response.status, 403);

  const makeFollowUp = async (token, title, dealId) => api(baseUrl, "/api/follow-ups", {
    method: "POST", token,
    body: { title, dueDate: "2000-01-01", deal: dealId },
  });
  const followUpAResponse = await makeFollowUp(salesAToken, "Team A Reminder", dealAId);
  const followUpBResponse = await makeFollowUp(salesBToken, "Team B Reminder", dealBId);
  const followUpAId = followUpAResponse.payload.followUp._id;
  const followUpBId = followUpBResponse.payload.followUp._id;
  const followUpList = async (token) => (await api(baseUrl, "/api/follow-ups", { token })).payload.followUps.map((followUp) => followUp._id);
  assert.deepEqual(await followUpList(salesAToken), [followUpAId]);
  assert.deepEqual(await followUpList(salesBToken), [followUpBId]);
  assert.deepEqual(await followUpList(managerAToken), [followUpAId]);
  assert.deepEqual(new Set(await followUpList(managerBToken)), new Set([followUpAId, followUpBId]));
  assert.deepEqual(new Set(await followUpList(adminToken)), new Set([followUpAId, followUpBId]));
  assert.equal((await api(baseUrl, `/api/follow-ups/${followUpBId}`, { token: managerAToken })).response.status, 404);

  const unassignedDeal = await api(baseUrl, "/api/deals", {
    method: "POST", token: adminToken,
    body: { title: "Admin Unassigned Deal", client: clientId, dealValue: 50, expectedClosingDate: dateText(30) },
  });
  assert.equal(unassignedDeal.response.status, 201);
  assert.deepEqual(unassignedDeal.payload.deal.assignedEmployees, []);
  assert.equal((await api(baseUrl, `/api/deals/${unassignedDeal.payload.deal._id}`, { token: managerAToken })).response.status, 404);

  const managerADashboard = await api(baseUrl, "/api/dashboard", { token: managerAToken });
  const managerBDashboard = await api(baseUrl, "/api/dashboard", { token: managerBToken });
  const adminDashboard = await api(baseUrl, "/api/dashboard", { token: adminToken });
  assert.equal(managerADashboard.payload.dashboard.summary.activeDeals, 1);
  assert.equal(managerADashboard.payload.dashboard.summary.pendingFollowUps, 1);
  assert.equal(managerBDashboard.payload.dashboard.summary.activeDeals, 2);
  assert.equal(managerBDashboard.payload.dashboard.summary.pendingFollowUps, 2);
  assert.equal(adminDashboard.payload.dashboard.summary.activeDeals, 3, "admins see team-assigned and unassigned workspace records");
  assert.equal(adminDashboard.payload.dashboard.summary.pendingFollowUps, 2);
  const activityA = await api(baseUrl, "/api/activities?recordType=deal", { token: managerAToken });
  assert.equal(activityA.payload.activities.some((activity) => activity.recordId === dealBId), false, "activity search omits other-team deal events");
  assert.equal(activityA.payload.activities.some((activity) => activity.recordId === dealAId), true);
  const healthA = await api(baseUrl, `/api/clients/${clientId}`, { token: managerAToken });
  const healthB = await api(baseUrl, `/api/clients/${clientId}`, { token: managerBToken });
  const healthAdmin = await api(baseUrl, `/api/clients/${clientId}`, { token: adminToken });
  assert.equal(healthA.payload.client.healthScore.overdueFollowUps, 1);
  assert.equal(healthB.payload.client.healthScore.overdueFollowUps, 2);
  assert.equal(healthAdmin.payload.client.healthScore.overdueFollowUps, 2);
  assert.equal((await api(baseUrl, `/api/deals/${dealBId}/follow-up-message/generate`, { method: "POST", token: managerAToken, body: { tone: "brief", channel: "message" } })).response.status, 404, "AI follow-up generation must respect the team record scope");
  assert.equal((await api(baseUrl, `/api/clients/${clientId}`, { method: "DELETE", token: managerAToken })).response.status, 403, "a manager cannot cascade-delete another team's linked records through a shared client");

  const legacyDealId = new mongoose.Types.ObjectId();
  await Deal.collection.insertOne({
    _id: legacyDealId,
    title: "Legacy Team Deal",
    client: new mongoose.Types.ObjectId(clientId),
    dealValue: 25,
    expectedClosingDate: new Date(Date.now() + 20 * 86_400_000),
    status: "new lead",
    workspace: new mongoose.Types.ObjectId(workspaceId),
    createdBy: new mongoose.Types.ObjectId(salesAId),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  assert.equal((await api(baseUrl, `/api/deals/${legacyDealId}`, { token: managerAToken })).response.status, 200, "pre-team records without assignment data remain visible to their creator's team");
  assert.equal((await api(baseUrl, `/api/deals/${legacyDealId}`, { token: salesBToken })).response.status, 404);
  const legacyFollowUpId = new mongoose.Types.ObjectId();
  await FollowUp.collection.insertOne({
    _id: legacyFollowUpId,
    title: "Legacy Team Reminder",
    notes: "",
    dueDate: new Date(Date.now() + 3 * 86_400_000),
    status: "pending",
    client: new mongoose.Types.ObjectId(clientId),
    deal: null,
    workspace: new mongoose.Types.ObjectId(workspaceId),
    createdBy: new mongoose.Types.ObjectId(salesAId),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  assert.equal((await api(baseUrl, `/api/follow-ups/${legacyFollowUpId}`, { token: managerAToken })).response.status, 200);
  assert.equal((await api(baseUrl, `/api/follow-ups/${legacyFollowUpId}`, { token: salesBToken })).response.status, 404);

  assert.equal((await api(baseUrl, `/api/follow-ups/${followUpAId}`, { method: "PATCH", token: adminToken, body: { assignedEmployees: [salesAId, salesBId] } })).response.status, 200);
  assert.equal((await api(baseUrl, `/api/follow-ups/${followUpAId}`, { method: "DELETE", token: managerAToken })).response.status, 403, "a manager cannot delete a follow-up shared with another team");
  assert.equal((await api(baseUrl, `/api/follow-ups/${followUpAId}`, { method: "DELETE", token: managerBToken })).response.status, 200, "a manager may delete a follow-up when all assignees are on their teams");
  assert.equal((await api(baseUrl, `/api/deals/${dealAId}`, { method: "PATCH", token: adminToken, body: { assignedEmployees: [salesAId, salesBId] } })).response.status, 200);
  assert.equal((await api(baseUrl, `/api/deals/${dealAId}`, { method: "DELETE", token: managerAToken })).response.status, 403, "a manager cannot cascade-delete a deal shared with another team");
  assert.equal((await api(baseUrl, `/api/deals/${dealAId}`, { method: "DELETE", token: managerBToken })).response.status, 200, "a manager may delete a deal and its follow-ups when all assignees are on their teams");

  const outsiderSignup = await register("Tenant Outsider", "team-outsider@review.test");
  const outsiderToken = (await login("team-outsider@review.test")).payload.token;
  const outsiderId = outsiderSignup.payload.user.id;
  assert.deepEqual((await api(baseUrl, "/api/teams", { token: outsiderToken })).payload.teams, []);
  assert.deepEqual((await api(baseUrl, "/api/clients", { token: outsiderToken })).payload.clients, []);
  assert.equal((await api(baseUrl, `/api/teams/${teamAId}/members/${outsiderId}`, { method: "POST", token: outsiderToken })).response.status, 404);
  assert.equal((await api(baseUrl, `/api/clients/${clientId}`, { token: outsiderToken })).response.status, 404);
  assert.equal((await api(baseUrl, `/api/deals/${dealAId}`, { token: outsiderToken })).response.status, 404);
  assert.equal((await api(baseUrl, `/api/follow-ups/${followUpAId}`, { token: outsiderToken })).response.status, 404);
  const workspaceUsers = await api(baseUrl, "/api/team", { token: adminToken });
  assert.equal(workspaceUsers.payload.members.some((member) => member.id === salesAId), true, "removing a team or employee from one team does not remove their workspace account");
  assert.equal((await api(baseUrl, `/api/team/${salesBId}/role`, { method: "PATCH", token: adminToken, body: { role: "admin" } })).response.status, 200);
  const secondaryAdminToken = (await login("sales-b@review.test")).payload.token;
  const secondaryAdminTeams = await api(baseUrl, "/api/teams", { token: secondaryAdminToken });
  assert.equal(secondaryAdminTeams.payload.isMainAdmin, false);
  assert.deepEqual(secondaryAdminTeams.payload.teams.map((team) => team.id), [teamBId], "non-owner admins see only teams they belong to");
  assert.equal(secondaryAdminTeams.payload.teams[0].members.some((member) => member.id === managerAId), false, "non-owner admins cannot view another team's roster");
  assert.equal((await api(baseUrl, "/api/teams", { method: "POST", token: secondaryAdminToken, body: { name: "Secondary Admin Team" } })).response.status, 403, "only the workspace owner can create teams");
  assert.equal((await api(baseUrl, `/api/teams/${teamAId}`, { method: "PATCH", token: secondaryAdminToken, body: { name: "Renamed by secondary admin" } })).response.status, 403, "only the workspace owner can rename teams");
  assert.equal((await api(baseUrl, `/api/teams/${teamAId}`, { method: "DELETE", token: secondaryAdminToken })).response.status, 403, "only the workspace owner can delete teams");
  assert.equal((await api(baseUrl, `/api/teams/${teamAId}/members/${salesBId}`, { method: "POST", token: secondaryAdminToken })).response.status, 403, "only the workspace owner can add employees to teams");
  assert.equal((await api(baseUrl, `/api/teams/${teamBId}/members/${salesBId}`, { method: "DELETE", token: secondaryAdminToken })).response.status, 403, "only the workspace owner can remove employees from teams");
  assert.equal((await api(baseUrl, `/api/teams/${teamAId}`, { method: "PATCH", token: secondaryAdminToken, body: { managerIds: [managerAId, managerBId] } })).response.status, 403, "only the workspace owner can assign team managers");
  assert.equal((await api(baseUrl, "/api/teams/workspace-employees", { token: secondaryAdminToken })).response.status, 403);
  assert.notEqual(workspaceId, outsiderSignup.payload.user.workspaceId);
  assert.equal(ownerSignup.payload.user.role, "admin");
});
