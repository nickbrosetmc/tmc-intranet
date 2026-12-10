// The portal's clock. Pages Functions can't run on a schedule, so this
// Worker calls the portal at set times and the portal does the work, with
// its own database and email setup. CRON_SECRET is shared with the portal.
//
//   13:00 UTC  /api/cron/daily   rate changes take effect, renewal reminders
//   14:00 UTC  /api/cron/digest  daily task digest; one of these two is 9am
//   15:00 UTC  /api/cron/digest  Central (summer, winter), and only that one sends

interface Env {
  PORTAL_URL: string;
  CRON_SECRET: string;
}

const DAILY = "0 13 * * *";

export default {
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(run(env, event.cron === DAILY ? "/api/cron/daily" : "/api/cron/digest"));
  },
} satisfies ExportedHandler<Env>;

async function run(env: Env, path: string): Promise<void> {
  const res = await fetch(`${env.PORTAL_URL}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.CRON_SECRET}` },
  });
  const body = await res.text();
  console.log(JSON.stringify({ msg: path, status: res.status, body }));
  // Throwing marks the run failed in the Worker's cron history.
  if (!res.ok) throw new Error(`Portal returned ${res.status}`);
}
