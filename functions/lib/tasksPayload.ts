// The data behind a person's task list: tasks, open content posts, the
// pickers and the week's placeholder math. Shared by /api/tasks/dashboard
// (the Tasks page) and the daily digest email, so the email lists exactly
// what the page shows. Pair it with buildItemsForUser() and
// bucketByUrgency() from src/lib/tasks.ts.

import type { DB } from "../db";
import { listAllTasks } from "../db/tasks";
import { listAllUsers } from "../db/admin";
import {
  listContentSettings,
  listFunnelStages,
  listOpenPosts,
  listPillars,
  listPostsInRange,
  seedBlankPostsForCurrentWeek,
} from "../db/content";
import { listRecurringClients } from "../db/finance";

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Monday of the week containing `d` (Mon-based), as a Date at 00:00:00. */
function startOfWeek(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  const day = x.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  x.setDate(x.getDate() + diff);
  return x;
}

export async function buildTasksPayload(
  db: DB,
  opts: {
    includeCompleted: boolean;
    /** Fill in the week's blank post slots first, as opening the page does. */
    seed: boolean;
  },
) {
  const { includeCompleted } = opts;
  const today = new Date();
  const winStart = new Date(today);
  winStart.setDate(winStart.getDate() - 28);
  const winEnd = new Date(today);
  winEnd.setDate(winEnd.getDate() + 56);

  // TMC produces content a week ahead — "this week's work" is the
  // PRODUCTION week (next calendar week). All the placeholder math,
  // post counting, and posting_days seeding target that week. The
  // placeholder due date stays on THIS Friday (the production deadline).
  const calendarWeekStart = startOfWeek(today);
  const weekStart = new Date(calendarWeekStart);
  weekStart.setDate(weekStart.getDate() + 7);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekEnd.getDate() + 6);

  // Seed any missing blank-post slots for the current week BEFORE we
  // read posts, so weeklyPostsByClient reflects the seeded rows.
  const preSeedSettings = await listContentSettings(db);
  const preSeedDefaultAssigneeRaw =
    preSeedSettings.default_post_assignee_id ?? null;
  const preSeedDefaultAssigneeId =
    preSeedDefaultAssigneeRaw != null && preSeedDefaultAssigneeRaw !== ""
      ? Number(preSeedDefaultAssigneeRaw)
      : null;
  const preSeedDefaultEstRaw =
    preSeedSettings.default_post_estimated_minutes ?? null;
  const preSeedDefaultEstMinutes =
    preSeedDefaultEstRaw != null && preSeedDefaultEstRaw !== ""
      ? Number(preSeedDefaultEstRaw)
      : null;
  if (opts.seed) await seedBlankPostsForCurrentWeek(db, {
    monday: weekStart,
    today,
    defaultAssigneeId: preSeedDefaultAssigneeId,
    defaultEstimatedMinutes: preSeedDefaultEstMinutes,
  });

  const [
    allTasks,
    allUsers,
    postsInWindow,
    openPosts,
    clients,
    settings,
    weekPosts,
    pillars,
    funnelStages,
  ] = await Promise.all([
    listAllTasks(db, { includeCompleted, limit: 500 }),
    listAllUsers(db),
    listPostsInRange(db, ymd(winStart), ymd(winEnd)),
    listOpenPosts(db),
    listRecurringClients(db),
    listContentSettings(db),
    listPostsInRange(db, ymd(weekStart), ymd(new Date(weekEnd.getTime() + 86_400_000))),
    listPillars(db),
    listFunnelStages(db),
  ]);

  const userOptions = allUsers.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
  }));
  const postOptions = postsInWindow.map((p) => ({
    id: p.id,
    title: p.title,
    scheduledDate: p.scheduledDate,
    clientId: p.clientId,
  }));
  const clientOptions = clients.map((c) => ({
    id: c.id,
    name: c.name,
    isActive: c.isActive,
    weeklyPostTarget: c.weeklyPostTarget,
    postAssigneeId: c.postAssigneeId,
  }));

  // Count posts per client for the current week. We count ALL statuses
  // (even completed ones) because once a post exists it consumes a slot.
  const weeklyPostsByClient: Record<number, number> = {};
  for (const p of weekPosts) {
    weeklyPostsByClient[p.clientId] = (weeklyPostsByClient[p.clientId] ?? 0) + 1;
  }

  const defaultPostAssigneeRaw = settings.default_post_assignee_id ?? null;
  const defaultPostAssigneeId =
    defaultPostAssigneeRaw != null && defaultPostAssigneeRaw !== ""
      ? Number(defaultPostAssigneeRaw)
      : null;

  // Placeholder due date = THIS Friday (production deadline for next
  // week's content). Mon of the calendar week + 4 days.
  const friday = new Date(calendarWeekStart);
  friday.setDate(friday.getDate() + 4);

  return {
    tasks: allTasks,
    openPosts,
    userOptions,
    postOptions,
    clientOptions,
    weeklyPostsByClient,
    weekStart: ymd(weekStart),
    weekEnd: ymd(weekEnd),
    weekDueDate: ymd(friday),
    defaultPostAssigneeId,
    defaultPostEstimatedMinutes: preSeedDefaultEstMinutes,
    pillars,
    funnelStages,
  };
}
