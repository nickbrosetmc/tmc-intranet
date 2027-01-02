// The content backlog, for the whole team.
//   GET  /api/content/backlog[?includeClosed=1]
//   POST /api/content/backlog  { clientId, idea, ... , submissionId? }

import type { Env } from "../../../lib/auth";
import { isResponse, requireTeamSession } from "../../../lib/admin";
import { getDb, getUserByEmail } from "../../../db";
import { clientExists, createBacklogItem, listBacklog, listBacklogClients, listEmptyBlocks, listUpcomingPosts } from "../../../db/backlog";
import { getSubmissionById } from "../../../db/clientSubmissions";
import { listContentSettings } from "../../../db/content";
import { LAST_SCAN_KEY } from "../../../db/meetings";
import { parseBacklogFields } from "../../../lib/backlogFields";
import { centralNow } from "../../../lib/digest";
import { DEFAULT_ALERT_DAYS, type BacklogPayload } from "../../../../src/lib/backlog";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const session = await requireTeamSession(request, env);
  if (isResponse(session)) return session;

  const db = getDb(env.DB);
  const today = centralNow().ymd;
  const [items, clients, emptyBlocks, upcoming, settings] = await Promise.all([
    listBacklog(db, { includeClosed: new URL(request.url).searchParams.get("includeClosed") === "1" }),
    listBacklogClients(db),
    listEmptyBlocks(db, today),
    listUpcomingPosts(db, today),
    listContentSettings(db),
  ]);
  const days = Number(settings.backlog_alert_days ?? NaN);
  const payload: BacklogPayload = {
    items,
    clients,
    emptyBlocks,
    upcoming,
    alertDays: Number.isInteger(days) && days > 0 ? days : DEFAULT_ALERT_DAYS,
    today,
    lastScan: settings[LAST_SCAN_KEY] ?? null,
  };
  return Response.json(payload);
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const session = await requireTeamSession(request, env);
  if (isResponse(session)) return session;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return Response.json({ error: "Invalid JSON" }, { status: 400 });
  const parsed = parseBacklogFields(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const { idea, clientId, ...rest } = parsed.fields;
  if (!clientId) return Response.json({ error: "Pick a client" }, { status: 400 });
  if (!idea) return Response.json({ error: "Give the idea a short title" }, { status: 400 });

  const db = getDb(env.DB);
  if (!(await clientExists(db, clientId))) return Response.json({ error: "That client doesn't exist" }, { status: 400 });

  let submissionId: number | null = null;
  if (body.submissionId != null) {
    submissionId = typeof body.submissionId === "number" ? body.submissionId : NaN;
    if (!Number.isInteger(submissionId) || !(await getSubmissionById(db, submissionId))) {
      return Response.json({ error: "That portal request doesn't exist" }, { status: 400 });
    }
  }

  const me = await getUserByEmail(db, session.email);
  const row = await createBacklogItem(db, {
    ...rest,
    idea,
    clientId,
    submissionId,
    status: "new",
    sourceType: submissionId != null ? "portal" : rest.sourceTitle ? "meeting" : "manual",
    createdBy: me?.id ?? null,
  });
  if (!row) return Response.json({ error: "That request is already in the backlog" }, { status: 409 });
  return Response.json({ id: row.id }, { status: 201 });
};
