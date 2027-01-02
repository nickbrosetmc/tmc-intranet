import { and, asc, eq, gte, inArray, isNotNull, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import {
  backlogItems,
  contentPosts,
  recurringClients,
  tasks,
  type BacklogItemRow,
  type NewBacklogItemRow,
} from "./schema";
import type { DB } from "./index";
import {
  EMPTY_BLOCK_TITLE,
  isOpenStatus,
  notesFromItem,
  slotsNeeded,
  type BacklogClient,
  type BacklogItem,
  type BacklogPost,
  type EmptyBlock,
  type UpcomingPost,
} from "../../src/lib/backlog";

const NOW = sql`CURRENT_TIMESTAMP`;

/** A block nobody has touched: still "Untitled", an idea, with no notes. */
const isEmptyBlock = and(
  eq(contentPosts.title, EMPTY_BLOCK_TITLE),
  eq(contentPosts.status, "idea"),
  or(isNull(contentPosts.notes), eq(contentPosts.notes, "")),
  isNull(contentPosts.editNotes),
  isNull(contentPosts.backlogItemId),
);

/**
 * A planned post whose slot can go to something else: not yet in review, and
 * nobody is waiting on edits to it.
 */
const canSwapOut = and(
  inArray(contentPosts.status, ["idea", "drafting"]),
  isNull(contentPosts.editNotes),
  ne(contentPosts.title, EMPTY_BLOCK_TITLE),
);

const postColumns = {
  id: contentPosts.id,
  title: contentPosts.title,
  scheduledDate: contentPosts.scheduledDate,
  status: contentPosts.status,
};

export async function listBacklog(
  db: DB,
  opts: { includeClosed: boolean },
): Promise<BacklogItem[]> {
  const [rows, posts] = await Promise.all([
    db
      .select()
      .from(backlogItems)
      .where(opts.includeClosed ? undefined : notInArray(backlogItems.status, ["done", "dropped"]))
      .orderBy(asc(backlogItems.id))
      .all(),
    db
      .select({ ...postColumns, itemId: contentPosts.backlogItemId })
      .from(contentPosts)
      .where(isNotNull(contentPosts.backlogItemId))
      .orderBy(asc(contentPosts.scheduledDate), asc(contentPosts.id))
      .all(),
  ]);
  const byItem = new Map<number, BacklogPost[]>();
  for (const { itemId, ...post } of posts) {
    byItem.set(itemId!, [...(byItem.get(itemId!) ?? []), post]);
  }
  return rows.map((r) => toItem(r, byItem.get(r.id) ?? []));
}

function toItem(r: BacklogItemRow, posts: BacklogPost[]): BacklogItem {
  return {
    id: r.id,
    clientId: r.clientId,
    idea: r.idea,
    request: r.request,
    sourceType: r.sourceType,
    sourceTitle: r.sourceTitle,
    sourceDate: r.sourceDate,
    sourceUrl: r.sourceUrl,
    submissionId: r.submissionId,
    eventDate: r.eventDate,
    postByDate: r.postByDate,
    noDateNeeded: r.noDateNeeded,
    priority: r.priority,
    heavyPromotion: r.heavyPromotion,
    postCount: r.postCount,
    status: r.status,
    createdAt: r.createdAt,
    posts,
  };
}

/** Clients for the backlog's pickers. Never billing: the backlog is team-wide. */
export async function listBacklogClients(db: DB): Promise<BacklogClient[]> {
  return db
    .select({
      id: recurringClients.id,
      name: recurringClients.name,
      isActive: recurringClients.isActive,
      postingDays: recurringClients.postingDays,
      portalClientId: recurringClients.portalClientId,
    })
    .from(recurringClients)
    .orderBy(asc(recurringClients.name))
    .all();
}

export async function listEmptyBlocks(db: DB, fromYmd: string): Promise<EmptyBlock[]> {
  return db
    .select({
      id: contentPosts.id,
      clientId: contentPosts.clientId,
      scheduledDate: contentPosts.scheduledDate,
    })
    .from(contentPosts)
    .where(and(isEmptyBlock, gte(contentPosts.scheduledDate, fromYmd)))
    .orderBy(asc(contentPosts.scheduledDate), asc(contentPosts.id))
    .all();
}

export async function listUpcomingPosts(db: DB, fromYmd: string): Promise<UpcomingPost[]> {
  const rows = await db
    .select({
      ...postColumns,
      clientId: contentPosts.clientId,
      backlogItemId: contentPosts.backlogItemId,
      canSwap: sql<number>`(${canSwapOut})`,
    })
    .from(contentPosts)
    .where(gte(contentPosts.scheduledDate, fromYmd))
    .orderBy(asc(contentPosts.scheduledDate), asc(contentPosts.id))
    .all();
  return rows.map((r) => ({ ...r, canSwap: !!r.canSwap }));
}

export async function clientExists(db: DB, id: number): Promise<boolean> {
  const row = await db
    .select({ id: recurringClients.id })
    .from(recurringClients)
    .where(eq(recurringClients.id, id))
    .get();
  return !!row;
}

export async function getBacklogItem(db: DB, id: number): Promise<BacklogItem | null> {
  const row = await db.select().from(backlogItems).where(eq(backlogItems.id, id)).get();
  if (!row) return null;
  const posts = await db
    .select(postColumns)
    .from(contentPosts)
    .where(eq(contentPosts.backlogItemId, id))
    .orderBy(asc(contentPosts.scheduledDate), asc(contentPosts.id))
    .all();
  return toItem(row, posts);
}

/** Null when this portal request is already in the backlog. */
export async function createBacklogItem(
  db: DB,
  data: NewBacklogItemRow,
): Promise<BacklogItemRow | null> {
  const row = await db
    .insert(backlogItems)
    .values(data)
    .onConflictDoNothing({ target: backlogItems.submissionId })
    .returning()
    .get();
  return row ?? null;
}

/** The update itself, for running inside a batch. */
export function updateBacklogItemQuery(db: DB, id: number, data: Partial<NewBacklogItemRow>) {
  return db
    .update(backlogItems)
    .set({ ...data, ...(data.status ? { statusChangedAt: NOW } : {}), updatedAt: NOW })
    .where(eq(backlogItems.id, id));
}

export async function updateBacklogItem(
  db: DB,
  id: number,
  data: Partial<NewBacklogItemRow>,
): Promise<void> {
  await updateBacklogItemQuery(db, id, data).run();
}

export type PlaceResult = { ok: true } | { ok: false; error: string };

/**
 * Puts an item into one of its client's empty blocks. A person choosing the
 * block is the approval, so the item goes straight to approved. The block is
 * checked inside the update itself: if someone filled it a moment ago,
 * nothing is written over.
 */
export async function placeItem(db: DB, item: BacklogItem, postId: number): Promise<PlaceResult> {
  const blocked = notPlaceable(item);
  if (blocked) return { ok: false, error: blocked };
  const filled = await db
    .update(contentPosts)
    .set({
      title: item.idea,
      notes: notesFromItem(item),
      backlogItemId: item.id,
      updatedAt: NOW,
    })
    .where(and(eq(contentPosts.id, postId), eq(contentPosts.clientId, item.clientId!), isEmptyBlock))
    .returning({ id: contentPosts.id })
    .all();
  if (filled.length === 0) return { ok: false, error: "That block isn't empty any more. Pick another." };
  await updateBacklogItem(db, item.id, { status: "approved" });
  return { ok: true };
}

const POST_CHANGED = "That post has changed or moved on. Check the calendar and try again.";

function notPlaceable(item: BacklogItem): string | null {
  if (!isOpenStatus(item.status)) return "This item is closed. Reopen it first.";
  if (item.clientId == null) return "Pick a client first.";
  if (slotsNeeded(item) === 0) {
    return "All its posts are placed. Raise the number of posts to add another.";
  }
  return null;
}

/**
 * Gives a planned post's slot to an item. The planned post goes back to the
 * backlog: as the request it came from, or as a new low priority item with
 * its title and notes. That's saved in the same transaction as the slot
 * changes hands, and only if the post is still the one the person saw, so
 * its content can't be lost. The slot keeps its date and people; the pillar
 * and funnel stage described the old post, so they're cleared.
 */
export async function swapItem(
  db: DB,
  item: BacklogItem,
  postId: number,
  replacing: string,
  userId: number | null,
): Promise<PlaceResult> {
  const blocked = notPlaceable(item);
  if (blocked) return { ok: false, error: blocked };
  const post = await db
    .select({
      notes: contentPosts.notes,
      scheduledDate: contentPosts.scheduledDate,
      backlogItemId: contentPosts.backlogItemId,
    })
    .from(contentPosts)
    .where(eq(contentPosts.id, postId))
    .get();
  if (!post) return { ok: false, error: POST_CHANGED };
  if (post.backlogItemId === item.id) return { ok: false, error: "That post is already this request." };
  const openTask = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.contentPostId, postId), inArray(tasks.status, ["pending", "in_progress"])))
    .get();
  if (openTask) return { ok: false, error: "That post has open tasks. Finish or move them first." };

  const displaced = post.backlogItemId;
  const samePost = and(
    eq(contentPosts.id, postId),
    eq(contentPosts.clientId, item.clientId!),
    eq(contentPosts.title, replacing),
    post.notes == null ? isNull(contentPosts.notes) : eq(contentPosts.notes, post.notes),
    displaced == null ? isNull(contentPosts.backlogItemId) : eq(contentPosts.backlogItemId, displaced),
    canSwapOut,
  );
  const fill = db
    .update(contentPosts)
    .set({
      title: item.idea,
      notes: notesFromItem(item),
      status: "idea",
      pillarId: null,
      funnelStageId: null,
      backlogItemId: item.id,
      updatedAt: NOW,
    })
    .where(samePost)
    .returning({ id: contentPosts.id });
  if (displaced != null) {
    if ((await fill.all()).length === 0) return { ok: false, error: POST_CHANGED };
    await syncItemStatus(db, displaced);
  } else {
    const keepOld = db
      .insert(backlogItems)
      .values({
        clientId: item.clientId,
        idea: replacing,
        request: post.notes?.trim() || null,
        sourceTitle: "the calendar",
        sourceDate: post.scheduledDate,
        priority: "low",
        createdBy: userId,
      })
      .returning({ id: backlogItems.id });
    const [kept, filled] = await db.batch([keepOld, fill]);
    if (filled.length === 0) {
      // The post stayed on the calendar, so it isn't needed in the backlog.
      await db.delete(backlogItems).where(eq(backlogItems.id, kept[0].id)).run();
      return { ok: false, error: POST_CHANGED };
    }
  }
  await updateBacklogItem(db, item.id, { status: "approved" });
  return { ok: true };
}

/** Empties a block again. Only while it's still an idea: once drafting starts, the work stays. */
export async function unplaceItem(db: DB, item: BacklogItem, postId: number): Promise<PlaceResult> {
  const cleared = await db
    .update(contentPosts)
    .set({ title: EMPTY_BLOCK_TITLE, notes: null, backlogItemId: null, updatedAt: NOW })
    .where(
      and(
        eq(contentPosts.id, postId),
        eq(contentPosts.backlogItemId, item.id),
        eq(contentPosts.status, "idea"),
      ),
    )
    .returning({ id: contentPosts.id })
    .all();
  if (cleared.length === 0) {
    return { ok: false, error: "Work has started on that post. Move it back to Idea first." };
  }
  await syncItemStatus(db, item.id);
  return { ok: true };
}

/**
 * Keeps an item in step with its posts after one changes or is deleted:
 * done once every post it needs is completed, and back to new if none are
 * left. Dropped items, and ones a person closed themselves, stay as they are
 * unless a completed post is reopened.
 */
export async function syncItemStatus(
  db: DB,
  itemId: number,
  opts: { reopened?: boolean } = {},
): Promise<void> {
  const item = await getBacklogItem(db, itemId);
  if (!item || item.status === "dropped") return;
  const allDone = item.posts.length > 0 && item.posts.every((p) => p.status === "completed");
  // Heavy promotion with no post count yet could still need more posts.
  const countKnown = item.postCount != null || !item.heavyPromotion;
  let next = item.status;
  if (allDone && countKnown && slotsNeeded(item) === 0) next = "done";
  else if (item.status === "done" && opts.reopened) next = "approved";
  else if (item.posts.length === 0 && isOpenStatus(item.status)) next = "new";
  if (next !== item.status) await updateBacklogItem(db, itemId, { status: next });
}

/** Which of these portal requests are already in the backlog. */
export async function submissionsInBacklog(db: DB, ids: number[]): Promise<number[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: backlogItems.submissionId })
    .from(backlogItems)
    .where(inArray(backlogItems.submissionId, ids))
    .all();
  return rows.map((r) => r.id!);
}
