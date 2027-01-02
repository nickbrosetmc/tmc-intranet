// The morning meeting scan (docs/meeting-scan.md). It reads recorded meetings
// elsewhere and saves what clients asked for here, one meeting at a time.
//   GET  /api/content/backlog/meetings: what the scan needs to know first
//   POST /api/content/backlog/meetings  { recordingId, title, date, items }
// A meeting saves once, all or nothing. Sending it again changes nothing.

import type { Env } from "../../../../lib/auth";
import { isResponse, requireTeamSession } from "../../../../lib/admin";
import { getDb, getUserByEmail } from "../../../../db";
import { getBacklogItem, listBacklogClients } from "../../../../db/backlog";
import { isMeetingScanned, saveMeeting, scanContext, type ItemUpdate } from "../../../../db/meetings";
import type { NewBacklogItemRow } from "../../../../db/schema";
import { isRealDate, parseBacklogFields } from "../../../../lib/backlogFields";
import { centralNow } from "../../../../lib/digest";
import { isOpenStatus, mergeMention } from "../../../../../src/lib/backlog";

/** All the scan may set. Priority, post count and status stay the team's. */
const ITEM_FIELDS = ["clientId", "idea", "request", "eventDate", "postByDate", "heavyPromotion"];
const MAX_ITEMS = 50;

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const session = await requireTeamSession(request, env);
  if (isResponse(session)) return session;
  return Response.json(await scanContext(getDb(env.DB), centralNow().ymd));
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const session = await requireTeamSession(request, env);
  if (isResponse(session)) return session;
  const fail = (error: string) => Response.json({ error }, { status: 400 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return fail("Invalid JSON");
  const { recordingId, date, items } = body;
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 200) : "";
  if (typeof recordingId !== "string" || !/^[\w-]{8,64}$/.test(recordingId)) return fail("Invalid recordingId");
  if (!title) return fail("Give the meeting's title");
  if (typeof date !== "string" || !isRealDate(date)) return fail("The meeting date must be YYYY-MM-DD");
  if (!Array.isArray(items) || items.length > MAX_ITEMS) return fail(`items must be a list of up to ${MAX_ITEMS}`);

  const db = getDb(env.DB);
  if (await isMeetingScanned(db, recordingId)) return Response.json({ alreadyScanned: true });

  const meeting = { recordingId, title, date };
  const me = await getUserByEmail(db, session.email);
  const activeClients = new Set((await listBacklogClients(db)).filter((c) => c.isActive).map((c) => c.id));
  const creates: NewBacklogItemRow[] = [];
  const updates: ItemUpdate[] = [];

  for (const [i, raw] of (items as unknown[]).entries()) {
    const bad = (error: string) => fail(`Item ${i + 1}: ${error}`);
    if (!raw || typeof raw !== "object") return bad("must be an object");
    const entry = raw as Record<string, unknown>;
    const picked = Object.fromEntries(Object.entries(entry).filter(([k]) => ITEM_FIELDS.includes(k)));
    // Null is the honest answer when the meeting doesn't make the client clear.
    const clientUnclear = picked.clientId === null;
    if (clientUnclear) delete picked.clientId;
    const parsed = parseBacklogFields(picked);
    if (!parsed.ok) return bad(parsed.error);
    const f = parsed.fields;
    if (!f.request) return bad("Quote what the client asked for in request");
    if (f.clientId != null && !activeClients.has(f.clientId)) return bad("That isn't one of the active clients");

    if (entry.id !== undefined) {
      const existing = typeof entry.id === "number" ? await getBacklogItem(db, entry.id) : null;
      if (!existing) return bad("There's no backlog item with that id");
      if (!isOpenStatus(existing.status)) return bad("That item is closed. Leave out id to add a new one");
      if (f.clientId != null && existing.clientId != null && f.clientId !== existing.clientId) {
        return bad("That item belongs to another client");
      }
      if (updates.some((u) => u.id === existing.id)) return bad("That item is already in this list. Combine them");
      const fields = mergeMention(existing, { ...f, request: f.request }, meeting);
      if (existing.clientId == null && f.clientId != null) fields.clientId = f.clientId;
      updates.push({ id: existing.id, fields });
      continue;
    }

    if (!f.idea) return bad("Give the idea a short title");
    if (f.clientId == null && !clientUnclear) return bad("Say which client, or null when it isn't clear");
    creates.push({
      ...f,
      idea: f.idea,
      clientId: f.clientId ?? null,
      sourceType: "meeting",
      sourceTitle: title,
      sourceDate: date,
      sourceRef: recordingId,
      createdBy: me?.id ?? null,
    });
  }

  const saved = await saveMeeting(db, meeting, creates, updates);
  if (!saved) return Response.json({ alreadyScanned: true });
  return Response.json(saved, { status: 201 });
};
