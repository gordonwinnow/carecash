#!/usr/bin/env node
/**
 * Feedback loop check: what users said since the last run. Read-only toward the app; prints one JSON line.
 * The scheduled task `loop-carecash-feedback` runs it, then a model groups the new items by theme
 * (see HQ/loops/README.md). Quiet days print `"new": 0` and need no model.
 *
 *   node scripts/loops/feedback.mjs [--since <ISO time>] [--state <loop state JSON>] [--save] [--tracker <path to TRACKER.md>]
 *
 * --save (needs --state): after printing, writes back to the state file `social_seen` (plus this run's social keys,
 * the last 200) when the social source was read, and `last_run_at` (this run's ran_at) when every source was read.
 * Other fields (themes, blind, note) are kept. Without --save the state file is only read.
 *
 * Sources, each reported on its own so one failing does not hide the others:
 * - feedback: GET /api/feedback (needs FEEDBACK_TOKEN). Sender names are left out; only the text, status and date.
 * - signups:  GET /api/metrics (needs METRICS_TOKEN; the route refuses FEEDBACK_TOKEN). Counts only: weekly signups vs households.
 * - social:   the replies table in growth/content/social/TRACKER.md (read from origin/main; run `git fetch` first), rows
 *             from the last 45 days whose back-and-forth holds someone's words. A row is new when its key is not in the
 *             state file's `social_seen` (the state is only read here); without --state, when it is newer than --since.
 * CARECASH_URL defaults to https://carecash.me. --since defaults to 24 hours ago.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const base = (process.env.CARECASH_URL || "https://carecash.me").replace(/\/$/, "");
const sinceArg = arg("since");
const since = sinceArg ? new Date(sinceArg) : new Date(Date.now() - 86400_000);
if (Number.isNaN(since.getTime())) {
  console.error("--since must be a date, e.g. 2026-12-18T00:00:00Z");
  process.exit(2);
}
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const trackerPath = arg("tracker");
let seen = null;
if (arg("state")) {
  try {
    seen = new Set(JSON.parse(fs.readFileSync(arg("state"), "utf8")).social_seen ?? []);
  } catch {
    seen = new Set();
  }
}

async function get(route, token) {
  if (!token) return { ok: false, reason: "no token" };
  try {
    const res = await fetch(`${base}${route}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
    return { ok: true, data: await res.json() };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.name : "fetch failed" };
  }
}

async function feedback() {
  const r = await get("/api/feedback", process.env.FEEDBACK_TOKEN);
  if (!r.ok) return { source: { ok: false, reason: r.reason }, items: [] };
  const items = r.data
    .filter((f) => new Date(f.created) > since)
    .map((f) => ({ source: "feedback", id: f.id, at: f.created, status: f.status, text: f.body, photo: Boolean(f.photo), answered: Boolean(f.reply) }));
  const open = r.data.filter((f) => f.status === "new").length;
  return { source: { ok: true, new: items.length, unanswered_new_total: open }, items };
}

async function signups() {
  const r = await get("/api/metrics", process.env.METRICS_TOKEN);
  if (!r.ok) return { ok: false, reason: r.reason };
  const [thisWeek, lastWeek] = r.data.weeks ?? [];
  return {
    ok: true,
    this_week: thisWeek ? { signups: thisWeek.signups, households: thisWeek.households } : null,
    last_week: lastWeek ? { signups: lastWeek.signups, households: lastWeek.households } : null,
    // Signed up, but no household was created that week (caregivers who joined by invite count here too)
    gap_this_week: thisWeek ? Math.max(0, thisWeek.signups - thisWeek.households) : null,
    sources_not_activated: (r.data.sources ?? []).filter((s) => s.households > s.activated).map((s) => ({ source: s.source, households: s.households, activated: s.activated })),
  };
}

/** Tracker dates look like "Sat 19 Dec 03:02" (Taipei, no year): the year is the latest one not in the future. */
function trackerDate(s) {
  const m = s.match(/(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{2}):(\d{2})/);
  if (!m) return null;
  const month = "JanFebMarAprMayJunJulAugSepOctNovDec".indexOf(m[2]) / 3;
  const now = new Date();
  for (const y of [now.getUTCFullYear(), now.getUTCFullYear() - 1]) {
    const d = new Date(Date.UTC(y, month, +m[1], +m[3] - 8, +m[4]));
    if (d <= now) return d;
  }
  return null;
}

function social() {
  let text;
  try {
    text = trackerPath
      ? fs.readFileSync(trackerPath, "utf8")
      : execFileSync("git", ["-C", repo, "show", "origin/main:growth/content/social/TRACKER.md"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return { source: { ok: false, reason: "tracker not found" }, items: [] };
  }
  const section = text.split("## Replies in other people's threads")[1]?.split("\n## ")[0] ?? "";
  const items = [];
  for (const line of section.split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    if (cells.length < 8 || !/\d{2}:\d{2}/.test(cells[1])) continue;
    const at = trackerDate(cells[1]);
    const back = cells[6];
    // Only people's words count: a question, an answer or a reply. A like or a follow is not feedback.
    if (!at || !back || !/\b(asked|answered|replied|said|wrote)\b|「/i.test(back)) continue;
    const thread = cells[2].replace(/\]\(.*?\)/g, "]").replace(/[[\]]/g, "");
    const key = crypto.createHash("sha256").update(`${cells[1]}|${thread}|${back}`).digest("hex").slice(0, 12);
    // A reply can arrive days after ours, on an older row: with a state file, rows are new by key, not by date.
    const isNew = seen ? !seen.has(key) && at > new Date(Date.now() - 45 * 86400_000) : at > since;
    if (isNew) items.push({ source: "social", key, at: at.toISOString(), thread, text: back });
  }
  return { source: { ok: true, new: items.length }, items };
}

const [fb, su] = await Promise.all([feedback(), signups()]);
const so = social();
const items = [...fb.items, ...so.items].sort((a, b) => a.at.localeCompare(b.at));
const ranAt = new Date().toISOString();
console.log(
  JSON.stringify({
    loop: "feedback",
    ran_at: ranAt,
    since: since.toISOString(),
    new: items.length,
    sources: { feedback: fb.source, signups: su.ok ? { ok: true } : su, social: so.source },
    signups: su.ok ? { ...su, ok: undefined } : null,
    items,
  }),
);

if (process.argv.includes("--save")) {
  const file = arg("state");
  if (!file) {
    console.error("--save needs --state");
    process.exit(2);
  }
  let state = {};
  try {
    state = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    state = {};
  }
  if (so.source.ok) {
    const keys = [...(state.social_seen ?? []), ...so.items.map((i) => i.key)];
    state.social_seen = [...new Set(keys)].slice(-200);
  }
  if (fb.source.ok && su.ok && so.source.ok) state.last_run_at = ranAt;
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n");
  fs.renameSync(tmp, file);
}
