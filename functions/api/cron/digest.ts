// POST /api/cron/digest: sends the daily task digest. The Worker calls it at
// 14:00 and 15:00 UTC; only the call that lands at 9am Central on a weekday
// sends (one is 9am in winter, the other in summer), and the send log means
// no one gets two. ?dryRun=1 reports who would get one without sending;
// ?force=1 runs it at any hour (for testing). Needs the shared CRON_SECRET.

import type { Env } from "../../lib/auth";
import { getDb } from "../../db";
import { centralNow, isDigestTime, runDigest } from "../../lib/digest";

interface CronEnv extends Env {
  CRON_SECRET?: string;
}

export const onRequestPost: PagesFunction<CronEnv> = async ({ request, env }) => {
  if (!env.CRON_SECRET) return Response.json({ error: "Not configured" }, { status: 503 });
  const auth = request.headers.get("Authorization") ?? "";
  if (!sameString(auth, `Bearer ${env.CRON_SECRET}`)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const dryRun = url.searchParams.get("dryRun") === "1";
  const force = url.searchParams.get("force") === "1";
  if (!force && !isDigestTime()) {
    const c = centralNow();
    return Response.json({ skipped: `Not 9am on a weekday in Central time (it's ${c.hour}:00 on ${c.ymd})` });
  }

  const result = await runDigest(env, getDb(env.DB), { dryRun });
  console.log(JSON.stringify({ level: "info", msg: "cron.digest", ...result }));
  return Response.json(result);
};

/** Compares without bailing at the first differing character. */
function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
