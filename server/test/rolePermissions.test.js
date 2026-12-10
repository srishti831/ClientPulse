import assert from "node:assert/strict";
import test from "node:test";
import { hasPermission, PERMISSIONS } from "../src/constants/roles.js";
import { requirePermission } from "../src/middleware/permission.middleware.js";
import { removeTeamMember, updateMemberRole } from "../src/controllers/team.controller.js";
import User from "../src/models/User.js";
import Workspace from "../src/models/Workspace.js";
import { isWorkspaceOwner } from "../src/utils/workspaceOwner.js";

test("admin, manager, and sales permissions match the employee policy", () => {
  assert.equal(hasPermission("admin", PERMISSIONS.TEAM_MANAGE), true);
  assert.equal(hasPermission("manager", PERMISSIONS.TEAM_MANAGE), false);
  assert.equal(hasPermission("sales", PERMISSIONS.CLIENTS_WRITE), true);
  assert.equal(hasPermission("sales", PERMISSIONS.DEALS_WRITE), true);
  assert.equal(hasPermission("sales", PERMISSIONS.FOLLOW_UPS_WRITE), true);
  assert.equal(hasPermission("sales", PERMISSIONS.CONTRACTS_READ), true);
  assert.equal(hasPermission("sales", PERMISSIONS.CLIENTS_DELETE), false);
  assert.equal(hasPermission("sales", PERMISSIONS.CONTRACTS_WRITE), false);
  assert.equal(hasPermission("sales", PERMISSIONS.CLIENTS_IMPORT_EXPORT), false);
  assert.equal(hasPermission("admin", PERMISSIONS.TEAMS_DELETE), true);
  assert.equal(hasPermission("admin", PERMISSIONS.RECORD_ASSIGN), true);
  assert.equal(hasPermission("manager", PERMISSIONS.TEAMS_READ), true);
  assert.equal(hasPermission("manager", PERMISSIONS.TEAMS_UPDATE), false);
  assert.equal(hasPermission("manager", PERMISSIONS.TEAMS_MEMBERS_MANAGE), false);
  assert.equal(hasPermission("manager", PERMISSIONS.TEAMS_CREATE), false);
  assert.equal(hasPermission("manager", PERMISSIONS.TEAMS_DELETE), false);
  assert.equal(hasPermission("manager", PERMISSIONS.RECORD_ASSIGN), true);
  assert.equal(hasPermission("sales", PERMISSIONS.TEAMS_READ), true);
  assert.equal(hasPermission("sales", PERMISSIONS.TEAMS_UPDATE), false);
  assert.equal(hasPermission("sales", PERMISSIONS.TEAMS_MEMBERS_MANAGE), false);
  assert.equal(hasPermission("sales", PERMISSIONS.RECORD_ASSIGN), false);
  assert.equal(hasPermission("unknown", PERMISSIONS.CLIENTS_READ), false);
});

test("permission middleware rejects unauthorized roles and permits allowed roles", () => {
  const response = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  let nextCalled = false;

  requirePermission(PERMISSIONS.TEAM_MANAGE)(
    { user: { role: "manager" } },
    response,
    () => { nextCalled = true; },
  );

  assert.equal(response.statusCode, 403);
  assert.equal(nextCalled, false);

  requirePermission(PERMISSIONS.TEAM_MANAGE)(
    { user: { role: "admin" } },
    response,
    () => { nextCalled = true; },
  );
  assert.equal(nextCalled, true);
});

test("only the configured workspace owner matches the protected-owner check", () => {
  assert.equal(isWorkspaceOwner("user-1", "user-1"), true);
  assert.equal(isWorkspaceOwner("user-2", "user-1"), false);
  assert.equal(isWorkspaceOwner(null, "user-1"), false);
});

test("team APIs prevent role changes and removal of the workspace owner", async () => {
  const originalWorkspaceFindById = Workspace.findById;
  const originalUserFindOne = User.findOne;
  const originalUserFindOneAndUpdate = User.findOneAndUpdate;
  const originalUserFindOneAndDelete = User.findOneAndDelete;
  const ownerId = "111111111111111111111111";
  const workspaceId = "222222222222222222222222";
  const createResponse = () => ({
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });

  try {
    Workspace.findById = () => ({ select: async () => ({ owner: ownerId }) });
    User.findOne = () => ({
      select: async () => ({ _id: ownerId, name: "Owner", email: "owner@example.com" }),
    });
    User.findOneAndUpdate = () => {
      throw new Error("Owner role update must be blocked before writing.");
    };
    User.findOneAndDelete = () => {
      throw new Error("Owner removal must be blocked before writing.");
    };

    const request = {
      params: { userId: ownerId },
      body: { role: "manager" },
      user: { _id: ownerId, workspace: workspaceId, role: "admin" },
    };
    const roleResponse = createResponse();
    await updateMemberRole(request, roleResponse, (error) => { throw error; });
    assert.equal(roleResponse.statusCode, 403);

    const removeResponse = createResponse();
    await removeTeamMember(request, removeResponse, (error) => { throw error; });
    assert.equal(removeResponse.statusCode, 403);
  } finally {
    Workspace.findById = originalWorkspaceFindById;
    User.findOne = originalUserFindOne;
    User.findOneAndUpdate = originalUserFindOneAndUpdate;
    User.findOneAndDelete = originalUserFindOneAndDelete;
  }
});
