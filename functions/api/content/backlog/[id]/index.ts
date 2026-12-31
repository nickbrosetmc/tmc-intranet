// PATCH /api/content/backlog/:id: edit an item, or set it to new, done or
// dropped. Items are never deleted; dropping keeps the record.

import type { Env } from "../../../../lib/auth";
import { isResponse, requireTeamSession } from "../../../../lib/admin";
import { getDb } from "../../../../db";
import { clientExists, getBacklogItem, syncItemStatus, updateBacklogItem } from "../../../../db/backlog";
import { parseBacklogFields } from "../../../../lib/backlogFields";
import { parseId } from "../../../../lib/ids";

export const onRequestPatch: PagesFunction<Env> = async ({ request, env, params }) => {
  const session = await requireTeamSession(request, env);
  if (isResponse(session)) return session;
  const id = parseId(params);
  if (!id) return Response.json({ error: "Invalid id" }, { status: 400 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return Response.json({ error: "Invalid JSON" }, { status: 400 });
  const parsed = parseBacklogFields(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const fields = parsed.fields;
  if (Object.keys(fields).length === 0) return Response.json({ error: "Nothing to change" }, { status: 400 });

  const db = getDb(env.DB);
  const item = await getBacklogItem(db, id);
  if (!item) return Response.json({ error: "Not found" }, { status: 404 });

  if (fields.clientId != null && fields.clientId !== item.clientId) {
    if (item.posts.length > 0) {
      return Response.json({ error: "It's on the calendar for this client. Take its posts off first." }, { status: 409 });
    }
    if (!(await clientExists(db, fields.clientId))) {
      return Response.json({ error: "That client doesn't exist" }, { status: 400 });
    }
  }
  if (fields.postCount != null && fields.postCount < item.posts.length) {
    return Response.json(
      { error: `It already has ${item.posts.length} posts on the calendar. Take some off first.` },
      { status: 409 },
    );
  }
  // Reopening an item that still has posts puts it back where it was.
  if (fields.status === "new" && item.posts.length > 0) fields.status = "approved";

  await updateBacklogItem(db, id, fields);
  // The posts already completed may now be all it needs.
  if (fields.postCount !== undefined && fields.status === undefined) await syncItemStatus(db, id);
  return Response.json({ ok: true });
};
