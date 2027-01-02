import { and, asc, desc, eq, gte, ne } from "drizzle-orm";
import { backlogItems, contentPosts, scannedMeetings, type NewBacklogItemRow } from "./schema";
import type { DB } from "./index";
import { listBacklog, listBacklogClients, updateBacklogItemQuery } from "./backlog";
import { addDaysYmd, EMPTY_BLOCK_TITLE, isOpenStatus } from "../../src/lib/backlog";

/** Content setting holding when the scan last finished (ISO, UTC). */
export const LAST_SCAN_KEY = "meetings_scanned_at";
/** Always look back this far: a recording can take days to be transcribed. */
const LOOK_BACK_DAYS = 14;
/** After a long gap, start this far before the last meeting read. */
const OVERLAP_DAYS = 7;
/** Closed items the scan still sees, so a request dealt with isn't re-added. */
const CLOSED_DAYS = 90;
/** Enough of a post's notes to tell what it's about. */
const NOTES_PREVIEW = 300;

export interface Meeting {
  recordingId: string;
  title: string;
  date: string;
}
export interface ItemUpdate {
  id: number;
  fields: Partial<NewBacklogItemRow>;
}

export async function isMeetingScanned(db: DB, recordingId: string): Promise<boolean> {
  const row = await db
    .select({ id: scannedMeetings.recordingId })
    .from(scannedMeetings)
    .where(eq(scannedMeetings.recordingId, recordingId))
    .get();
  return !!row;
}

/** Where to read from, what's been read, and what requests are already covered. */
export async function scanContext(db: DB, today: string) {
  const latest = await db
    .select({ date: scannedMeetings.meetingDate })
    .from(scannedMeetings)
    .orderBy(desc(scannedMeetings.meetingDate))
    .limit(1)
    .get();
  const lookBack = addDaysYmd(today, -LOOK_BACK_DAYS);
  const overlap = latest ? addDaysYmd(latest.date, -OVERLAP_DAYS) : lookBack;
  const since = overlap < lookBack ? overlap : lookBack;
  const [scanned, clients, items, posts] = await Promise.all([
    db
      .select({ id: scannedMeetings.recordingId })
      .from(scannedMeetings)
      .where(gte(scannedMeetings.meetingDate, addDaysYmd(since, -1)))
      .all(),
    listBacklogClients(db),
    listBacklog(db, { includeClosed: true }),
    db
      .select({
        clientId: contentPosts.clientId,
        title: contentPosts.title,
        date: contentPosts.scheduledDate,
        status: contentPosts.status,
        notes: contentPosts.notes,
      })
      .from(contentPosts)
      .where(and(gte(contentPosts.scheduledDate, since), ne(contentPosts.title, EMPTY_BLOCK_TITLE)))
      .orderBy(asc(contentPosts.scheduledDate), asc(contentPosts.id))
      .all(),
  ]);
  return {
    today,
    since,
    scanned: scanned.map((s) => s.id),
    clients: clients.filter((c) => c.isActive).map(({ id, name }) => ({ id, name })),
    items: items
      .filter((i) => isOpenStatus(i.status) || i.createdAt.slice(0, 10) >= addDaysYmd(today, -CLOSED_DAYS))
      .map((i) => ({
        id: i.id,
        clientId: i.clientId,
        idea: i.idea,
        request: i.request,
        eventDate: i.eventDate,
        postByDate: i.postByDate,
        heavyPromotion: i.heavyPromotion,
        status: i.status,
        source: [i.sourceTitle, i.sourceDate].filter(Boolean).join(", ") || null,
        onCalendar: i.posts.map((p) => p.scheduledDate),
      })),
    posts: posts.map((p) => ({ ...p, notes: p.notes?.slice(0, NOTES_PREVIEW) ?? null })),
  };
}

/**
 * Logs the meeting and saves its items in one transaction. The log's primary
 * key is what stops a second copy: if two runs read the same meeting at once,
 * the later one saves nothing. Null when that happened.
 */
export async function saveMeeting(
  db: DB,
  meeting: Meeting,
  creates: NewBacklogItemRow[],
  updates: ItemUpdate[],
): Promise<{ added: number; updated: number } | null> {
  const counts = { added: creates.length, updated: updates.length };
  try {
    await db.batch([
      db.insert(scannedMeetings).values({
        recordingId: meeting.recordingId,
        title: meeting.title,
        meetingDate: meeting.date,
        itemsAdded: counts.added,
        itemsUpdated: counts.updated,
      }),
      ...creates.map((c) => db.insert(backlogItems).values(c)),
      ...updates.map((u) => updateBacklogItemQuery(db, u.id, u.fields)),
    ]);
  } catch (e) {
    if (await isMeetingScanned(db, meeting.recordingId)) return null;
    throw e;
  }
  return counts;
}
