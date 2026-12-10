import assert from "node:assert/strict";
import test from "node:test";
import {
  addTeamMember,
  createTeam,
  deleteTeam,
  listWorkspaceEmployees,
  removeTeamMember,
  updateTeam,
} from "../src/controllers/teams.controller.js";
import Workspace from "../src/models/Workspace.js";

function responseStub() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test("only the workspace owner can manage team structure and membership", async () => {
  const originalFindById = Workspace.findById;
  const ownerId = "111111111111111111111111";
  const otherAdminId = "222222222222222222222222";
  const workspaceId = "333333333333333333333333";

  try {
    Workspace.findById = () => ({ select: () => ({ lean: async () => ({ owner: ownerId }) }) });
    const request = {
      params: { teamId: "444444444444444444444444", employeeId: "555555555555555555555555" },
      body: { name: "Restricted Team" },
      user: { _id: otherAdminId, workspace: workspaceId, role: "admin" },
    };

    for (const action of [
      (res) => createTeam(request, res, (error) => { throw error; }),
      (res) => updateTeam(request, res, (error) => { throw error; }),
      (res) => deleteTeam(request, res, (error) => { throw error; }),
      (res) => addTeamMember(request, res, (error) => { throw error; }),
      (res) => removeTeamMember(request, res, (error) => { throw error; }),
      (res) => listWorkspaceEmployees(request, res, (error) => { throw error; }),
    ]) {
      const response = responseStub();
      await action(response);
      assert.equal(response.statusCode, 403);
      assert.match(response.body.message, /main workspace admin/);
    }
  } finally {
    Workspace.findById = originalFindById;
  }
});
