// The content backlog's rules. Run with `npm test`.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultPriority,
  flagsFor,
  mergeMention,
  notesFromItem,
  openPostingDays,
  reviewSections,
  sortBacklog,
  suggestSlots,
  type BacklogItem,
  type BacklogPayload,
  type UpcomingPost,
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
  assert.equal(notesFromItem(item({ sourceType: "manual", request: "Use the blue photo" })), "Request: Use the blue photo");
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

// Posting days Tue and Thu. Today is Monday Jan 4, so blocks are open through
// Sunday Jan 17; the next ones are Tue Jan 19 and Thu Jan 21.
function planned(id: number, scheduledDate: string, over: Partial<UpcomingPost> = {}): UpcomingPost {
  return { id, clientId: 3, title: `Post ${id}`, scheduledDate, status: "idea", backlogItemId: null, canSwap: true, ...over };
}
const FULL = [planned(1, "2027-01-05"), planned(2, "2027-01-07"), planned(3, "2027-01-12"), planned(4, "2027-01-14")];
function suggest(items: BacklogItem[], upcoming: UpcomingPost[], emptyBlocks: BacklogPayload["emptyBlocks"] = []) {
  const clients = [{ id: 3, name: "Test", isActive: true, postingDays: "tue,thu", portalClientId: null }];
  const map = suggestSlots({ items, clients, emptyBlocks, upcoming, alertDays: 14, today: TODAY, lastScan: null });
  return [...map].map(([postId, list]) => [postId, list.map((i) => i.id)]);
}

test("a dated request with every slot full is suggested as a swap, on the latest post in time", () => {
  assert.deepEqual(suggest([item({ id: 1, postByDate: "2027-01-13" })], FULL), [[3, [1]]]);
});

test("a request that can wait for a later block isn't suggested", () => {
  assert.deepEqual(suggest([item({ id: 1, postByDate: "2027-01-22" })], FULL), []);
  // Unless that later week is already planned too.
  const further = [...FULL, planned(5, "2027-01-19"), planned(6, "2027-01-21")];
  assert.deepEqual(suggest([item({ id: 1, postByDate: "2027-01-22" })], further), [[6, [1]]]);
});

test("an empty block is suggested before a swap", () => {
  const blocks = [{ id: 9, clientId: 3, scheduledDate: "2027-01-12" }];
  assert.deepEqual(suggest([item({ id: 1, postByDate: "2027-01-13" })], FULL.slice(0, 2), blocks), [[9, [1]]]);
});

test("a request with no date is suggested when nothing opens within the warning window", () => {
  assert.deepEqual(suggest([item({ id: 1 })], FULL), [[4, [1]]]);
  assert.deepEqual(suggest([item({ id: 1 })], []), []);
});

test("posts under way, or holding a dated or equal request, keep their slot", () => {
  const by = { postByDate: "2027-01-13" };
  const dated = item({ id: 50, eventDate: "2027-01-12", status: "approved", posts: [post] });
  const undated = item({ id: 51, status: "approved", posts: [post] });
  const locked = [
    planned(1, "2027-01-05", { canSwap: false, status: "review" }),
    planned(3, "2027-01-12", { backlogItemId: 50 }),
  ];
  assert.deepEqual(suggest([item({ id: 1, ...by }), dated], locked), []);
  // An undated medium request gives way to a high one, not to another medium.
  const holding = [planned(3, "2027-01-12", { backlogItemId: 51 })];
  assert.deepEqual(suggest([item({ id: 1, ...by }), undated], holding), [[3, [1]]]);
  assert.deepEqual(suggest([item({ id: 1, ...by, priority: "medium" }), undated], holding), []);
});

test("two requests are spread over two posts, then share", () => {
  const by = "2027-01-08";
  const two = [item({ id: 1, postByDate: by }), item({ id: 2, postByDate: by })];
  assert.deepEqual(suggest(two, FULL), [[2, [1]], [1, [2]]]);
  assert.deepEqual(suggest([...two, item({ id: 3, postByDate: by })], FULL), [[2, [1, 3]], [1, [2]]]);
});

test("an overdue request gets no suggestion, only its flag", () => {
  assert.deepEqual(suggest([item({ id: 1, postByDate: "2027-01-03" })], FULL), []);
});

test("a post that was swapped out isn't suggested to displace another", () => {
  assert.deepEqual(suggest([item({ id: 1, priority: "low" })], FULL), []);
  // It still gets an empty block when there is one.
  const blocks = [{ id: 9, clientId: 3, scheduledDate: "2027-01-12" }];
  assert.deepEqual(suggest([item({ id: 1, priority: "low" })], FULL.slice(0, 2), blocks), [[9, [1]]]);
});

const MEETING = { title: "Monthly call", date: "2027-01-04" };

test("a later mention adds its words and fills in what was missing", () => {
  const merged = mergeMention(item({ request: "Push the open house" }), {
    request: "It's on the 30th",
    eventDate: "2027-01-30",
    heavyPromotion: true,
  }, MEETING);
  assert.deepEqual(merged, {
    eventDate: "2027-01-30",
    heavyPromotion: true,
    request: "Push the open house\n\nMonthly call, Mon, Jan 4: It's on the 30th",
  });
});

test("a changed date replaces the old one and says what it was", () => {
  const dated = item({ request: "Push it", eventDate: "2027-01-30", postByDate: "2027-01-28" });
  const later = mergeMention(dated, { request: "Moved to the 6th", eventDate: "2027-02-06", postByDate: "2027-02-04" }, MEETING);
  assert.equal(later.eventDate, "2027-02-06");
  assert.equal(later.postByDate, "2027-02-04");
  assert.match(later.request!, /Moved to the 6th \(event date was Sat, Jan 30, post by date was Thu, Jan 28\)$/);
  // Moved up past the old post by date: that date no longer makes sense.
  const sooner = mergeMention(dated, { request: "It's the 20th now", eventDate: "2027-01-20" }, MEETING);
  assert.equal(sooner.postByDate, null);
});

test("a mention with nothing new to say about dates leaves them alone", () => {
  const dated = item({ request: null, eventDate: "2027-01-30" });
  const merged = mergeMention(dated, { request: "Still on", eventDate: "2027-01-30" }, MEETING);
  assert.deepEqual(merged, { request: "Monthly call, Mon, Jan 4: Still on" });
});

test("an item whose every post is after its date is flagged", () => {
  const on = (scheduledDate: string) => ({ ...post, scheduledDate });
  const flags = (posts: BacklogItem["posts"]) =>
    flagsFor(item({ eventDate: "2027-01-10", status: "approved", posts }), TODAY, 14);
  assert.deepEqual(flags([on("2027-01-12")]), ["slot_late"]);
  assert.deepEqual(flags([on("2027-01-07")]), []);
  // A recap after the event is fine when something went out before it.
  assert.deepEqual(flags([on("2027-01-07"), on("2027-01-12")]), []);
});
