import assert from "node:assert/strict";
import test from "node:test";
import { buildReminderNotifications } from "../src/lib/notifications.js";

const now = new Date("2026-12-10T12:00:00.000Z");

function due(offset) {
  return new Date(Date.UTC(2026, 11, 10 + offset, 8)).toISOString();
}

test("buildReminderNotifications includes due, upcoming, and overdue records only", () => {
  const followUps = [
    { _id: "late", title: "Late call", status: "pending", dueDate: due(-2), client: { _id: "c1", companyName: "Acme" } },
    { _id: "today", title: "Today's call", status: "pending", dueDate: due(0), deal: { _id: "d1", title: "Renewal deal" } },
    { _id: "soon", title: "Soon call", status: "pending", dueDate: due(3), client: { _id: "c1", companyName: "Acme" } },
    { _id: "later", title: "Later call", status: "pending", dueDate: due(4), client: { _id: "c1", companyName: "Acme" } },
    { _id: "done", title: "Completed call", status: "completed", dueDate: due(0), client: { _id: "c1", companyName: "Acme" } },
  ];
  const renewals = [
    { _id: "renewal", contractName: "Annual", renewalDate: due(30), daysUntilRenewal: 30, client: { _id: "c1", companyName: "Acme" } },
    { _id: "far", contractName: "Far renewal", renewalDate: due(31), daysUntilRenewal: 31, client: { _id: "c1", companyName: "Acme" } },
  ];

  const items = buildReminderNotifications(followUps, renewals, now);
  assert.deepEqual(items.map((item) => item.title), [
    "Overdue follow-up",
    "Follow-up due today",
    "Follow-up due soon",
    "Upcoming contract renewal",
  ]);
  assert.equal(items[1].relatedType, "Deal");
  assert.equal(items[1].relatedLabel, "Renewal deal");
  assert.match(items[0].href, /^\/clients\//);
  assert.match(items[3].href, /^\/contracts\?/);
});

test("follow-up notification identifiers remain stable as due dates approach", () => {
  const record = { _id: "stable", title: "Check in", status: "pending", dueDate: due(1), client: { _id: "c1", companyName: "Acme" } };
  const tomorrow = buildReminderNotifications([record], [], now)[0];
  const today = buildReminderNotifications([record], [], new Date("2026-12-11T00:01:00.000Z"))[0];

  assert.equal(tomorrow.id, today.id);
  assert.equal(tomorrow.title, "Follow-up due soon");
  assert.equal(today.title, "Follow-up due today");
  assert.equal(buildReminderNotifications([record, record], [], now).length, 1);
});
