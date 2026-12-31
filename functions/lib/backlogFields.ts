// Validates the editable fields of a backlog item, for create and update.
// Only fields listed here reach the database.

import type { NewBacklogItemRow } from "../db/schema";

type Fields = Partial<NewBacklogItemRow>;
export type BacklogFieldsResult = { ok: true; fields: Fields } | { ok: false; error: string };

const DATES = [
  ["sourceDate", "Meeting date"],
  ["eventDate", "Event date"],
  ["postByDate", "Post by date"],
] as const;
const PRIORITIES = ["high", "medium", "low"] as const;
/** "Placed" and "approved" come from putting the item on the calendar. */
const SETTABLE_STATUSES = ["new", "done", "dropped"] as const;

export function parseBacklogFields(body: Record<string, unknown>): BacklogFieldsResult {
  const f: Fields = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
  const fail = (error: string): BacklogFieldsResult => ({ ok: false, error });

  if (has("clientId")) {
    const v = body.clientId;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1) return fail("Pick a client");
    f.clientId = v;
  }
  if (has("idea")) {
    if (typeof body.idea !== "string" || !body.idea.trim()) return fail("Give the idea a short title");
    if (body.idea.trim().length > 200) return fail("Keep the title under 200 characters");
    f.idea = body.idea.trim();
  }
  for (const [key, label, max] of [
    ["request", "The client's request", 5000],
    ["sourceTitle", "The meeting name", 200],
  ] as const) {
    if (!has(key)) continue;
    const v = body[key];
    if (v !== null && typeof v !== "string") return fail(`${label} must be text`);
    if (v && v.trim().length > max) return fail(`${label} is too long`);
    f[key] = v?.trim() || null;
  }
  if (has("sourceUrl")) {
    const v = body.sourceUrl;
    if (v !== null && typeof v !== "string") return fail("The recording link must be text");
    // Shown as a link, so only a web address will do.
    if (v?.trim() && !isWebAddress(v.trim())) return fail("The recording link must start with https://");
    f.sourceUrl = v?.trim() || null;
  }
  for (const [key, label] of DATES) {
    if (!has(key)) continue;
    const v = body[key];
    if (v === null || v === "") f[key] = null;
    else if (typeof v === "string" && isRealDate(v)) f[key] = v;
    else return fail(`${label} isn't a valid date`);
  }
  for (const key of ["noDateNeeded", "heavyPromotion"] as const) {
    if (!has(key)) continue;
    if (typeof body[key] !== "boolean") return fail(`${key} must be true or false`);
    f[key] = body[key] as boolean;
  }
  if (has("priority")) {
    const v = body.priority;
    if (v !== null && !PRIORITIES.includes(v as (typeof PRIORITIES)[number])) {
      return fail("Priority must be high, medium or low");
    }
    f.priority = v as Fields["priority"];
  }
  if (has("postCount")) {
    const v = body.postCount;
    if (v !== null && (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 30)) {
      return fail("Number of posts must be 1 to 30");
    }
    f.postCount = v as number | null;
  }
  if (has("status")) {
    const v = body.status;
    if (!SETTABLE_STATUSES.includes(v as (typeof SETTABLE_STATUSES)[number])) {
      return fail("Status can be set to new, done or dropped");
    }
    f.status = v as Fields["status"];
  }
  return { ok: true, fields: f };
}

/** YYYY-MM-DD and on the calendar (no February 30). */
export function isRealDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function isWebAddress(v: string): boolean {
  try {
    return ["https:", "http:"].includes(new URL(v).protocol);
  } catch {
    return false;
  }
}
