// One-shot payload for the /tasks page.
//
// Returns:
//   tasks       — manually-created tasks
//   openPosts   — posts not yet completed; the UI shows them inline,
//                 routed to assignee or reviewer depending on status
//   weeklyPostsByClient — count of posts scheduled this Mon-Sun per
//                 client, used to compute placeholder slots
//   defaultPostAssigneeId — the user placeholders get assigned to
//   clientOptions — id + name + weekly target (drives placeholders)
//   userOptions / postOptions — pickers

import type { Env } from "../../lib/auth";
import { isResponse, requireTeamSession } from "../../lib/admin";
import { getDb, getUserByEmail } from "../../db";
import { buildTasksPayload } from "../../lib/tasksPayload";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const session = await requireTeamSession(request, env);
  if (isResponse(session)) return session;

  const db = getDb(env.DB);
  const me = await getUserByEmail(db, session.email);
  if (!me) return Response.json({ error: "User not in DB" }, { status: 404 });

  const url = new URL(request.url);
  const payload = await buildTasksPayload(db, {
    includeCompleted: url.searchParams.get("includeCompleted") === "1",
    seed: true,
  });
  return Response.json({
    user: { id: me.id, name: me.name, email: me.email },
    ...payload,
  });
};
