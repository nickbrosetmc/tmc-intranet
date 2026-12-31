// POST /api/content/backlog/:id/place { postId }: fill one of the client's empty blocks with the item.

import type { Env } from "../../../../lib/auth";
import { isResponse, requireTeamSession } from "../../../../lib/admin";
import { getDb } from "../../../../db";
import { getBacklogItem, placeItem } from "../../../../db/backlog";
import { parseId } from "../../../../lib/ids";

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const session = await requireTeamSession(request, env);
  if (isResponse(session)) return session;
  const id = parseId(params);
  const body = (await request.json().catch(() => null)) as { postId?: unknown } | null;
  if (!id || typeof body?.postId !== "number") {
    return Response.json({ error: "Pick a block" }, { status: 400 });
  }
  const db = getDb(env.DB);
  const item = await getBacklogItem(db, id);
  if (!item) return Response.json({ error: "Not found" }, { status: 404 });
  const result = await placeItem(db, item, body.postId);
  return result.ok
    ? Response.json({ ok: true })
    : Response.json({ error: result.error }, { status: 409 });
};
