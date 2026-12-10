// GET/PATCH /api/preferences: the signed-in team member's own settings.
//   { dailyDigest: boolean }  the 9am weekday task email

import { eq } from "drizzle-orm";
import type { Env } from "../lib/auth";
import { isResponse, requireTeamSession } from "../lib/admin";
import { getDb, getUserByEmail } from "../db";
import { users } from "../db/schema";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const session = await requireTeamSession(request, env);
  if (isResponse(session)) return session;
  const me = await getUserByEmail(getDb(env.DB), session.email);
  if (!me) return Response.json({ error: "Account not found" }, { status: 404 });
  return Response.json({ dailyDigest: me.dailyDigest });
};

export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  const session = await requireTeamSession(request, env);
  if (isResponse(session)) return session;
  const body = (await request.json().catch(() => null)) as { dailyDigest?: unknown } | null;
  if (typeof body?.dailyDigest !== "boolean") {
    return Response.json({ error: "dailyDigest must be true or false" }, { status: 400 });
  }
  const db = getDb(env.DB);
  const me = await getUserByEmail(db, session.email);
  if (!me) return Response.json({ error: "Account not found" }, { status: 404 });
  await db.update(users).set({ dailyDigest: body.dailyDigest }).where(eq(users.id, me.id)).run();
  return Response.json({ dailyDigest: body.dailyDigest });
};
