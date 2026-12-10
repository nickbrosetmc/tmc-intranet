import { isResponse, requireAdmin } from "../../../lib/admin";
import type { Env } from "../../../lib/auth";
import { getDb, getUserByEmail } from "../../../db";
import { removeUser, setUserDailyDigest, updateUserRole } from "../../../db/admin";

function parseId(params: Record<string, string | string[]>): number | null {
  const raw = params.id;
  const idStr = Array.isArray(raw) ? raw[0] : raw;
  const id = Number(idStr);
  return Number.isFinite(id) && id > 0 ? id : null;
}

interface PatchBody {
  role?: "user" | "admin";
  dailyDigest?: boolean;
}

export const onRequestPatch: PagesFunction<Env> = async ({
  request,
  env,
  params,
}) => {
  const session = await requireAdmin(request, env);
  if (isResponse(session)) return session;

  const id = parseId(params);
  if (!id) return Response.json({ error: "Invalid id" }, { status: 400 });

  let body: PatchBody;
  try {
    body = (await request.json()) as PatchBody;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (body.role === undefined && body.dailyDigest === undefined) {
    return Response.json({ error: "Nothing to change" }, { status: 400 });
  }
  if (body.role !== undefined && body.role !== "user" && body.role !== "admin") {
    return Response.json({ error: "role must be user or admin" }, { status: 400 });
  }
  if (body.dailyDigest !== undefined && typeof body.dailyDigest !== "boolean") {
    return Response.json({ error: "dailyDigest must be true or false" }, { status: 400 });
  }

  const db = getDb(env.DB);
  if (body.role !== undefined) await updateUserRole(db, id, body.role);
  if (body.dailyDigest !== undefined) await setUserDailyDigest(db, id, body.dailyDigest);
  return Response.json({ ok: true });
};

export const onRequestDelete: PagesFunction<Env> = async ({
  request,
  env,
  params,
}) => {
  const session = await requireAdmin(request, env);
  if (isResponse(session)) return session;

  const id = parseId(params);
  if (!id) return Response.json({ error: "Invalid id" }, { status: 400 });

  const db = getDb(env.DB);
  const actor = await getUserByEmail(db, session.email);
  if (!actor) return Response.json({ error: "Account not found" }, { status: 401 });
  const result = await removeUser(db, id, actor.id);
  if (!result.ok) return Response.json({ error: result.error }, { status: 409 });
  return Response.json(result);
};
