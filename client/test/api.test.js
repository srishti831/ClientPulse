import assert from "node:assert/strict";
import test from "node:test";
import { apiRequest } from "../src/lib/api.js";

test("a protected API 401 notifies the app so it can clear an expired session", async () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;
  const fakeWindow = new EventTarget();
  globalThis.window = fakeWindow;
  globalThis.fetch = async () => new Response(JSON.stringify({ message: "The token is invalid or expired." }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });
  let unauthorizedEvents = 0;
  let rejectedToken;
  fakeWindow.addEventListener("clientpulse:unauthorized", (event) => { unauthorizedEvents += 1; rejectedToken = event.detail?.token; });

  try {
    await assert.rejects(apiRequest("/api/dashboard", { token: "expired-token" }), /token is invalid or expired/i);
    assert.equal(unauthorizedEvents, 1);
    assert.equal(rejectedToken, "expired-token");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test("unauthenticated credential failures do not clear an existing app session", async () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;
  const fakeWindow = new EventTarget();
  globalThis.window = fakeWindow;
  globalThis.fetch = async () => new Response(JSON.stringify({ message: "Invalid email or password." }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });
  let unauthorizedEvents = 0;
  fakeWindow.addEventListener("clientpulse:unauthorized", () => { unauthorizedEvents += 1; });

  try {
    await assert.rejects(apiRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ email: "x", password: "x" }) }), /invalid email or password/i);
    assert.equal(unauthorizedEvents, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});
