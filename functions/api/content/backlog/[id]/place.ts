// POST /api/content/backlog/:id/place { postId, replacing? }: fill one of the
// client's empty blocks with the item. With `replacing`, the title of a
// planned post, that post goes back to the backlog and the item takes its slot.

import type { Env } from "../../../../lib/auth";
import { isResponse, requireTeamSession } from "../../../../lib/admin";
import { getDb, getUserByEmail } from "../../../../db";
import { getBacklogItem, placeItem, swapItem } from "../../../../db/backlog";
import { parseId } from "../../../../lib/ids";

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const session = await requireTeamSession(request, env);
  if (isResponse(session)) return session;
  const id = parseId(params);
  const body = (await request.json().catch(() => null)) as { postId?: unknown; replacing?: unknown } | null;
  if (!id || typeof body?.postId !== "number") {
    return Response.json({ error: "Pick a block" }, { status: 400 });
  }
  if (body.replacing !== undefined && typeof body.replacing !== "string") {
    return Response.json({ error: "replacing must be the post's title" }, { status: 400 });
  }
  const db = getDb(env.DB);
  const item = await getBacklogItem(db, id);
  if (!item) return Response.json({ error: "Not found" }, { status: 404 });
  const result =
    body.replacing === undefined
      ? await placeItem(db, item, body.postId)
      : await swapItem(
          db,
          item,
          body.postId,
          body.replacing,
          (await getUserByEmail(db, session.email))?.id ?? null,
        );
  return result.ok
    ? Response.json({ ok: true })
    : Response.json({ error: result.error }, { status: 409 });
};
