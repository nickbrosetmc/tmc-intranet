// The portal side of the morning meeting scan (docs/meeting-scan.md):
//   node scripts/meeting-scan.mjs start         what to read, and what's covered
//   node scripts/meeting-scan.mjs save <file>   save one meeting's requests
//   node scripts/meeting-scan.mjs finish        record that the scan got to the end
// The portal token comes from the Mac's Keychain and is never printed.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const KEYCHAIN_ITEM = "tmc-meeting-scan";
const PORTAL = process.env.PORTAL_URL ?? "https://portal.tmctechhub.com";
const PATH = "/api/content/backlog/meetings";

function stop(message) {
  console.error(message);
  process.exit(1);
}

function token() {
  if (process.env.PORTAL_TOKEN) return process.env.PORTAL_TOKEN;
  try {
    return execFileSync("security", ["find-generic-password", "-s", KEYCHAIN_ITEM, "-w"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return stop(`There's no portal token in the Keychain under "${KEYCHAIN_ITEM}".`);
  }
}

async function call(method, path, body) {
  let res;
  try {
    res = await fetch(PORTAL + path, {
      method,
      headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    return stop(`Couldn't reach the portal: ${e.message}`);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) stop(`The portal said no (${res.status}): ${data?.error ?? "no reason given"}`);
  return data;
}

const [command, file] = process.argv.slice(2);
if (command === "start") {
  console.log(JSON.stringify(await call("GET", PATH), null, 1));
} else if (command === "save" && file) {
  let meeting;
  try {
    meeting = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    stop(`Couldn't read ${file}: ${e.message}`);
  }
  console.log(JSON.stringify(await call("POST", PATH, meeting)));
} else if (command === "finish") {
  console.log(JSON.stringify(await call("POST", `${PATH}/finish`, {})));
} else {
  stop("Use: start, save <file>, or finish");
}
