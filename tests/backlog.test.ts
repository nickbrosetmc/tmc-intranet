// The content backlog's rules. Run with `npm test`.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultPriority,
  flagsFor,
  notesFromItem,
  openPostingDays,
  reviewSections,
  sortBacklog,
  type BacklogItem,
} from "../src/lib/backlog.ts";

const TODAY = "2027-01-04";
let nextId = 1;
function item(over: Partial<BacklogItem> = {}): BacklogItem {
  return {
    id: nextId++,
    clientId: 3,
    idea: "Open house",
    request: "Can you post about our open house?",
    sourceType: "meeting",
    sourceTitle: null,
    sourceDate: null,
    sourceUrl: null,
    submissionId: null,
    eventDate: null,
    postByDate: null,
    noDateNeeded: false,
    priority: null,
    heavyPromotion: false,
    postCount: null,
    status: "new",
    createdAt: "2027-01-04 15:00:00",
    posts: [],
    ...over,
  };
}
const post = { id: 1, title: "Open house", scheduledDate: "2027-01-12", status: "idea" };
const flags = (over: Partial<BacklogItem>) => flagsFor(item(over), TODAY, 14);

test("priority: asked with a date is high, asked without is medium, neither is low", () => {
  assert.equal(defaultPriority({ request: "x", eventDate: "2027-01-30", postByDate: null }), "high");
  assert.equal(defaultPriority({ request: "x", eventDate: null, postByDate: null }), "medium");
  assert.equal(defaultPriority({ request: " ", eventDate: null, postByDate: null }), "low");
});

test("heavy promotion for an event weeks away asks for a post count, and only that", () => {
  assert.deepEqual(flags({ eventDate: "2027-01-31", heavyPromotion: true }), ["needs_count"]);
  assert.deepEqual(flags({ eventDate: "2027-01-31", heavyPromotion: true, postCount: 4 }), []);
});

test("an item within 14 days of its post by date with no slot is flagged", () => {
  assert.deepEqual(flags({ postByDate: "2027-01-18" }), ["due_soon"]);
  assert.deepEqual(flags({ postByDate: "2027-01-19" }), []);
  assert.deepEqual(flags({ postByDate: "2027-01-18", posts: [post] }), []);
  assert.deepEqual(flags({ postByDate: "2027-01-18", postCount: 2, posts: [post] }), ["due_soon"]);
});

test("overdue items stay flagged until done or dropped", () => {
  assert.deepEqual(flags({ postByDate: "2027-01-03", posts: [post], status: "approved" }), ["overdue"]);
  assert.deepEqual(flags({ postByDate: "2027-01-04" }), ["due_soon"]);
  assert.deepEqual(flags({ postByDate: "2027-01-03", status: "done" }), []);
  assert.deepEqual(flags({ postByDate: "2027-01-03", status: "dropped" }), []);
});

test("a missing date or client is flagged", () => {
  assert.deepEqual(flags({}), ["needs_date"]);
  assert.deepEqual(flags({ noDateNeeded: true }), []);
  assert.deepEqual(flags({ clientId: null, eventDate: "2027-03-01" }), ["needs_client"]);
});

test("soonest post by date first, then priority, undated last", () => {
  const undated = item({ id: 101 });
  const low = item({ id: 102, postByDate: "2027-01-20", priority: "low" });
  const high = item({ id: 103, postByDate: "2027-01-20" });
  const soon = item({ id: 104, eventDate: "2027-01-10", priority: "low" });
  assert.deepEqual(sortBacklog([undated, low, high, soon]).map((i) => i.id), [104, 103, 102, 101]);
});

test("the review list shows each item once, under its most urgent flag", () => {
  const both = item({ id: 201, postByDate: "2027-01-10", heavyPromotion: true });
  const fresh = item({ id: 202, eventDate: "2027-03-01" });
  const older = item({ id: 203, eventDate: "2027-03-01", createdAt: "2026-12-20 15:00:00" });
  assert.deepEqual(
    reviewSections([both, fresh, older], TODAY, 14).map((s) => [s.id, s.items.map((i) => i.id)]),
    [
      ["due_soon", [201]],
      ["recent", [202]],
    ],
  );
});

test("a post's notes carry the client's request", () => {
  assert.equal(
    notesFromItem(item({ eventDate: "2027-01-31", sourceTitle: "Monthly call", sourceDate: "2027-01-01" })),
    "Client's request: Can you post about our open house?\nEvent date: 2027-01-31\nFrom: Monthly call, 2027-01-01",
  );
  assert.equal(notesFromItem(item({ request: null })), "From the backlog: Open house");
});

test("weekly blocks: only posting days with no post get one", () => {
  const days = ["2027-01-12", "2027-01-14", "2027-01-16"];
  assert.deepEqual(openPostingDays(days, []), days);
  // Two of three days already planned: the third still gets its block.
  assert.deepEqual(openPostingDays(days, ["2027-01-12", "2027-01-14"]), ["2027-01-16"]);
  // A post moved to Friday uses up a posting day, the earlier one on a tie.
  assert.deepEqual(openPostingDays(days, ["2027-01-15"]), ["2027-01-12", "2027-01-16"]);
  // Never more than the week's posting days, and extras don't go negative.
  assert.deepEqual(openPostingDays(days, [...days, "2027-01-15"]), []);
  // Two posts on one posting day: the second counts as moved.
  assert.deepEqual(openPostingDays(days, ["2027-01-12", "2027-01-12"]), ["2027-01-16"]);
});
