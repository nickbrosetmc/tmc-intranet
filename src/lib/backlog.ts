// Content backlog: types, the rules for what needs attention, and the API
// wrapper. The rules are pure and shared with functions/ (relative import),
// so the page and the server agree on them.

export type BacklogStatus = "new" | "placed" | "approved" | "done" | "dropped";
export type BacklogPriority = "high" | "medium" | "low";
export type BacklogSource = "manual" | "meeting" | "portal" | "holiday";

export const BACKLOG_STATUS_LABELS: Record<BacklogStatus, string> = {
  new: "New",
  placed: "Placed",
  approved: "Approved",
  done: "Done",
  dropped: "Dropped",
};
export const PRIORITY_LABELS: Record<BacklogPriority, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
};

/** Days before the post-by date that an item without a slot is flagged. */
export const DEFAULT_ALERT_DAYS = 14;
/** What a post block is called until someone fills it. */
export const EMPTY_BLOCK_TITLE = "Untitled";

export interface BacklogPost {
  id: number;
  title: string;
  scheduledDate: string;
  status: string;
}

export interface BacklogItem {
  id: number;
  /** Null when the meeting couldn't be matched to a client. */
  clientId: number | null;
  idea: string;
  /** What the client asked for, as close to their words as possible. */
  request: string | null;
  sourceType: BacklogSource;
  sourceTitle: string | null;
  sourceDate: string | null;
  sourceUrl: string | null;
  submissionId: number | null;
  eventDate: string | null;
  postByDate: string | null;
  /** Someone decided this one has no date, so stop asking for one. */
  noDateNeeded: boolean;
  /** The team's choice; null uses defaultPriority(). */
  priority: BacklogPriority | null;
  heavyPromotion: boolean;
  /** Null until someone sets it; counts as 1. */
  postCount: number | null;
  status: BacklogStatus;
  createdAt: string;
  /** Calendar posts made from this item, soonest first. */
  posts: BacklogPost[];
}

export interface BacklogClient {
  id: number;
  name: string;
  isActive: boolean;
  postingDays: string | null;
  portalClientId: number | null;
}

/** An unfilled block on the calendar, today or later. */
export interface EmptyBlock {
  id: number;
  clientId: number;
  scheduledDate: string;
}

export interface BacklogPayload {
  items: BacklogItem[];
  clients: BacklogClient[];
  emptyBlocks: EmptyBlock[];
  alertDays: number;
  /** Today in Central time, so every screen flags the same items. */
  today: string;
}

// ─── Rules ───────────────────────────────────────────────────────────────

type Dated = Pick<BacklogItem, "eventDate" | "postByDate">;

/** The latest date the post is useful: the post-by date, else the event. */
export function postBy(item: Dated): string | null {
  return item.postByDate ?? item.eventDate;
}

/** High: the client asked and there's a date. Low: neither. */
export function defaultPriority(item: Dated & Pick<BacklogItem, "request">): BacklogPriority {
  const asked = !!item.request?.trim();
  const dated = postBy(item) != null;
  if (asked && dated) return "high";
  return asked || dated ? "medium" : "low";
}

export function priorityOf(
  item: Dated & Pick<BacklogItem, "request" | "priority">,
): BacklogPriority {
  return item.priority ?? defaultPriority(item);
}

export function isOpenStatus(status: BacklogStatus): boolean {
  return status !== "done" && status !== "dropped";
}

/** Posts still to be put on the calendar. */
export function slotsNeeded(item: Pick<BacklogItem, "postCount" | "posts">): number {
  return Math.max(0, (item.postCount ?? 1) - item.posts.length);
}

export type BacklogFlag =
  | "overdue"
  | "due_soon"
  | "needs_client"
  | "needs_date"
  | "needs_count";

export const FLAG_LABELS: Record<BacklogFlag, string> = {
  overdue: "Overdue",
  due_soon: "Due soon, no slot",
  needs_client: "Needs a client",
  needs_date: "Needs a date",
  needs_count: "Set number of posts",
};

/** What a person needs to sort out on an open item, most urgent first. */
export function flagsFor(item: BacklogItem, today: string, alertDays: number): BacklogFlag[] {
  if (!isOpenStatus(item.status)) return [];
  const flags: BacklogFlag[] = [];
  const by = postBy(item);
  if (by && by < today) flags.push("overdue");
  else if (by && slotsNeeded(item) > 0 && by <= addDaysYmd(today, alertDays)) flags.push("due_soon");
  if (item.clientId == null) flags.push("needs_client");
  if (!by && !item.noDateNeeded) flags.push("needs_date");
  if (item.heavyPromotion && item.postCount == null) flags.push("needs_count");
  return flags;
}

const PRIORITY_RANK: Record<BacklogPriority, number> = { high: 0, medium: 1, low: 2 };

/** Soonest post-by date first, undated last, then by priority, then oldest. */
export function sortBacklog<T extends BacklogItem>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const byA = postBy(a) ?? "9999-12-31";
    const byB = postBy(b) ?? "9999-12-31";
    if (byA !== byB) return byA < byB ? -1 : 1;
    const p = PRIORITY_RANK[priorityOf(a)] - PRIORITY_RANK[priorityOf(b)];
    return p !== 0 ? p : a.id - b.id;
  });
}

/** Days a new item with nothing to fix stays on the review list. */
const RECENT_DAYS = 7;

export interface ReviewSection {
  id: BacklogFlag | "recent";
  label: string;
  items: BacklogItem[];
}

/**
 * The review list: open items that need someone, each listed once under its
 * most urgent flag, then anything else added in the last week.
 */
export function reviewSections(
  items: BacklogItem[],
  today: string,
  alertDays: number,
): ReviewSection[] {
  const order = ["overdue", "due_soon", "needs_client", "needs_date", "needs_count"] as const;
  const sections: ReviewSection[] = [
    ...order.map((id) => ({ id, label: FLAG_LABELS[id], items: [] as BacklogItem[] })),
    { id: "recent", label: "Added this week", items: [] },
  ];
  for (const item of sortBacklog(items)) {
    const [first] = flagsFor(item, today, alertDays);
    const recent = item.status === "new" && item.createdAt.slice(0, 10) >= addDaysYmd(today, -RECENT_DAYS);
    const id = first ?? (recent ? "recent" : null);
    if (id) sections.find((s) => s.id === id)!.items.push(item);
  }
  return sections.filter((s) => s.items.length > 0);
}

/** Items on the review list that need someone to act. */
export function reviewCount(data: BacklogPayload | null): number {
  if (!data) return 0;
  return data.items.filter((i) => flagsFor(i, data.today, data.alertDays).length > 0).length;
}

/** The notes a post starts with, so the client's request travels with it. */
export function notesFromItem(
  item: Pick<
    BacklogItem,
    "idea" | "request" | "sourceType" | "sourceTitle" | "sourceDate" | "eventDate"
  >,
): string {
  const lines: string[] = [];
  if (item.request?.trim()) lines.push(`Client's request: ${item.request.trim()}`);
  if (item.eventDate) lines.push(`Event date: ${item.eventDate}`);
  const source = [item.sourceTitle, item.sourceDate].filter(Boolean).join(", ");
  if (source) lines.push(`From: ${source}`);
  return lines.join("\n") || `From the backlog: ${item.idea}`;
}

/**
 * The posting days in a week that still need a block. A post moved off its
 * usual day (a holiday, say) uses up the nearest free posting day, the
 * earlier one on a tie, so moving a post never adds an extra block.
 */
export function openPostingDays(postingDates: string[], postDates: string[]): string[] {
  const free = new Set(postingDates);
  const moved: string[] = [];
  for (const d of postDates) if (!free.delete(d)) moved.push(d);
  for (const d of moved.sort()) {
    const nearest = [...free].sort(
      (a, b) => Math.abs(dayNumber(a) - dayNumber(d)) - Math.abs(dayNumber(b) - dayNumber(d)) || (a < b ? -1 : 1),
    )[0];
    if (nearest) free.delete(nearest);
  }
  return [...free].sort();
}

function dayNumber(ymd: string): number {
  return Date.parse(`${ymd}T00:00:00Z`) / 86_400_000;
}

export function addDaysYmd(ymd: string, days: number): string {
  return new Date((dayNumber(ymd) + days) * 86_400_000).toISOString().slice(0, 10);
}

/** "Tue, Jan 12" */
export function shortDate(ymd: string): string {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

// ─── API wrapper ─────────────────────────────────────────────────────────

export type BacklogFields = Partial<
  Pick<
    BacklogItem,
    | "clientId"
    | "idea"
    | "request"
    | "sourceTitle"
    | "sourceDate"
    | "sourceUrl"
    | "eventDate"
    | "postByDate"
    | "noDateNeeded"
    | "priority"
    | "heavyPromotion"
    | "postCount"
    | "status"
  >
>;

async function req<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !data) throw new Error(data?.error ?? `${res.status}`);
  return data;
}

export const backlogApi = {
  /** Open items only, unless includeClosed. */
  list: (includeClosed = false) =>
    req<BacklogPayload>(`/api/content/backlog${includeClosed ? "?includeClosed=1" : ""}`),
  create: (data: BacklogFields & { submissionId?: number }) =>
    req<{ id: number }>("/api/content/backlog", "POST", data),
  update: (id: number, data: BacklogFields) =>
    req<{ ok: true }>(`/api/content/backlog/${id}`, "PATCH", data),
  /** Fills an empty block with the item. */
  place: (id: number, postId: number) =>
    req<{ ok: true }>(`/api/content/backlog/${id}/place`, "POST", { postId }),
  /** Empties the block again and returns the item to the backlog. */
  unplace: (id: number, postId: number) =>
    req<{ ok: true }>(`/api/content/backlog/${id}/unplace`, "POST", { postId }),
};
