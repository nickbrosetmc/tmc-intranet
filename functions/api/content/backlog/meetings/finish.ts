// POST /api/content/backlog/meetings/finish: the scan got to the end, even if
// there was nothing new. The Backlog tab shows when that last happened, so a
// scan that has stopped running gets noticed.

import type { Env } from "../../../../lib/auth";
import { isResponse, requireTeamSession } from "../../../../lib/admin";
import { getDb } from "../../../../db";
import { setContentSetting } from "../../../../db/content";
import { LAST_SCAN_KEY } from "../../../../db/meetings";

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const session = await requireTeamSession(request, env);
  if (isResponse(session)) return session;
  const at = new Date().toISOString();
  await setContentSetting(getDb(env.DB), LAST_SCAN_KEY, at);
  return Response.json({ ok: true, at });
};
