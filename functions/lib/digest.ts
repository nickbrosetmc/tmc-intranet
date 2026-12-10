// The daily task digest: at 9am Central on weekdays, everyone who has it
// turned on gets an email of their open work (overdue, due today, and due
// in the next week), built from the same items as their My Week list on the
// Tasks page. Nobody with nothing open gets an email. Run by the
// tmc-renewal-reminders Worker through /api/cron/digest.

import { and, eq, sql } from "drizzle-orm";
import type { DB } from "../db";
import { digestSends, users } from "../db/schema";
import { esc, sendEmail, type EmailEnv } from "./email";
import { buildTasksPayload } from "./tasksPayload";
import {
  STATUS_LABELS,
  bucketByUrgency,
  buildItemsForUser,
  clientIdOf,
  clientNameOf,
  formatDueDate,
  NO_CLIENT,
  type TasksDashboard,
  type WeekItem,
} from "../../src/lib/tasks";
import { statusMeta } from "../../src/lib/content";

export const DIGEST_TIME_ZONE = "America/Chicago";
export const DIGEST_HOUR = 9;
/** "Coming up" reaches this many days ahead; later work isn't listed. */
const COMING_UP_DAYS = 7;
/** Most items listed per section; the rest are counted. */
const SECTION_LIMIT = 12;
const TASKS_URL = "https://portal.tmctechhub.com/tasks";

/** The date, hour and weekday right now in Central time. */
export function centralNow(now = new Date()): { ymd: string; hour: number; weekday: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: DIGEST_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "numeric",
      hourCycle: "h23",
      weekday: "short",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  return { ymd: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), weekday };
}

export function isDigestTime(now = new Date()): boolean {
  const c = centralNow(now);
  return c.hour === DIGEST_HOUR && c.weekday >= 1 && c.weekday <= 5;
}

export interface Digest {
  overdue: WeekItem[];
  today: WeekItem[];
  comingUp: WeekItem[];
  /** Open work due after the coming-up window, or with no due date. */
  later: number;
}

/** A person's open work for the email, or null when there's nothing open. */
export function digestFor(data: TasksDashboard, userId: number, todayYmd: string): Digest | null {
  const b = bucketByUrgency(buildItemsForUser(data, userId));
  const horizon = addDays(todayYmd, COMING_UP_DAYS);
  const comingUp = b.upcoming.filter((it) => it.dueDate != null && it.dueDate <= horizon);
  const digest = {
    overdue: b.overdue,
    today: b.today,
    comingUp,
    later: b.upcoming.length - comingUp.length,
  };
  return digest.overdue.length + digest.today.length + digest.comingUp.length > 0 ? digest : null;
}

export function digestEmail(
  digest: Digest,
  data: TasksDashboard,
  firstName: string,
): { subject: string; html: string } {
  const counts = [
    digest.overdue.length && `${digest.overdue.length} overdue`,
    digest.today.length && `${digest.today.length} due today`,
    digest.comingUp.length && `${digest.comingUp.length} coming up`,
  ].filter(Boolean);
  const subject = `Your tasks: ${counts.join(", ")}`;

  const section = (title: string, items: WeekItem[], color: string) => {
    if (items.length === 0) return "";
    const shown = items.slice(0, SECTION_LIMIT);
    const rest = items.length - shown.length;
    return `
      <h3 style="margin:20px 0 6px;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:${color}">${esc(title)} (${items.length})</h3>
      <table style="border-collapse:collapse;width:100%;font-size:14px">${shown.map((it) => itemRow(it, data)).join("")}</table>
      ${rest > 0 ? `<p style="margin:6px 0 0;font-size:13px;color:#404E5C">and ${rest} more</p>` : ""}`;
  };

  const html = `
    <div style="font-family:system-ui,sans-serif;color:#0E0F19;max-width:600px">
      <p style="margin:0 0 4px;font-size:16px">Good morning, ${esc(firstName)}.</p>
      <p style="margin:0;color:#404E5C">Here's what's on your list today.</p>
      ${section("Overdue", digest.overdue, "#b91c1c")}
      ${section("Due today", digest.today, "#0E0F19")}
      ${section("Coming up this week", digest.comingUp, "#404E5C")}
      ${digest.later > 0 ? `<p style="margin:16px 0 0;font-size:13px;color:#404E5C">Plus ${digest.later} more further out.</p>` : ""}
      <p style="margin-top:20px"><a href="${TASKS_URL}" style="color:#A8884E;font-weight:600">Open your tasks →</a></p>
      <p style="margin-top:20px;font-size:12px;color:#94a3b8">You get this on weekday mornings because the daily digest is on. Turn it off on your Tasks page.</p>
    </div>`;
  return { subject, html };
}

function itemRow(it: WeekItem, data: TasksDashboard): string {
  const client = clientIdOf(it, data);
  const details = [
    client === NO_CLIENT ? null : clientNameOf(client, data),
    it.dueDate ? `due ${formatDueDate(it.dueDate)}` : "no due date",
    it.kind === "post"
      ? statusMeta(it.post.status).label
      : it.kind === "task"
        ? STATUS_LABELS[it.task.status]
        : null,
  ].filter(Boolean);
  const title =
    it.kind === "post"
      ? it.post.title || "Untitled post"
      : it.kind === "task"
        ? it.task.title
        : `Plan post ${it.slotIndex} of ${it.slotsTotal}`;
  return `<tr><td style="padding:6px 0;border-bottom:1px solid #eee">
    <div style="font-weight:600">${esc(title)}</div>
    <div style="font-size:12px;color:#404E5C">${esc(details.join(" · "))}</div>
  </td></tr>`;
}

export interface DigestRun {
  centralTime: string;
  dryRun: boolean;
  sent: { name: string; items: number }[];
  skipped: { name: string; reason: string }[];
}

/** Sends today's digest to everyone who has it on and hasn't had it yet. */
export async function runDigest(
  env: EmailEnv,
  db: DB,
  opts: { dryRun?: boolean; now?: Date } = {},
): Promise<DigestRun> {
  const now = opts.now ?? new Date();
  const c = centralNow(now);
  const run: DigestRun = {
    centralTime: `${c.ymd} ${c.hour}:00`,
    dryRun: !!opts.dryRun,
    sent: [],
    skipped: [],
  };

  const subscribers = await db
    .select()
    .from(users)
    .where(and(eq(users.dailyDigest, true), sql`${users.email} NOT LIKE '%@deactivated.local'`))
    .all();
  if (subscribers.length === 0) return run;

  const already = new Set(
    (await db.select().from(digestSends).where(eq(digestSends.sentOn, c.ymd)).all()).map((r) => r.userId),
  );
  // Read-only: the email doesn't fill in the week's blank post slots.
  const payload = await buildTasksPayload(db, { includeCompleted: false, seed: false });

  for (const u of subscribers) {
    const name = u.name ?? u.email.split("@")[0];
    if (already.has(u.id)) {
      run.skipped.push({ name, reason: "already sent today" });
      continue;
    }
    const data = { ...payload, user: { id: u.id, name: u.name, email: u.email } } as unknown as TasksDashboard;
    const digest = digestFor(data, u.id, c.ymd);
    if (!digest) {
      run.skipped.push({ name, reason: "nothing open" });
      continue;
    }
    const items = digest.overdue.length + digest.today.length + digest.comingUp.length;
    if (run.dryRun) {
      run.sent.push({ name, items });
      continue;
    }
    const msg = digestEmail(digest, data, name.split(" ")[0]);
    const ok = await sendEmail(env, { to: [u.email], ...msg });
    if (!ok) {
      run.skipped.push({ name, reason: "email failed" });
      continue;
    }
    await db
      .insert(digestSends)
      .values({ userId: u.id, sentOn: c.ymd, itemCount: items })
      .onConflictDoNothing()
      .run();
    run.sent.push({ name, items });
  }
  return run;
}

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
