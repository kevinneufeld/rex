"use strict";
// Data sources for the status bar: git, the GitLab MR of the branch, and what
// Claude Code last reported for a pane (see ../claude/statusline.sh and hook.sh).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { run } = require("../lib/rex");

const CACHE = process.env.REX_STATUSBAR_CACHE || path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"), "rex-statusbar");

// `git status --porcelain=v2 --branch` → { branch, oid, upstream, ahead, behind, staged, modified, untracked, conflicts }
function parseGitStatus(text) {
  const g = { branch: null, oid: null, upstream: null, ahead: 0, behind: 0, staged: 0, modified: 0, untracked: 0, conflicts: 0 };
  for (const line of text.split("\n")) {
    if (line.startsWith("# branch.head ")) g.branch = line.slice(14);
    else if (line.startsWith("# branch.oid ")) g.oid = line.slice(13);
    else if (line.startsWith("# branch.upstream ")) g.upstream = line.slice(18);
    else if (line.startsWith("# branch.ab ")) {
      const m = line.match(/\+(\d+) -(\d+)/);
      if (m) { g.ahead = +m[1]; g.behind = +m[2]; }
    } else if (line.startsWith("1 ") || line.startsWith("2 ")) {
      const xy = line.slice(2, 4);
      if (xy[0] !== ".") g.staged += 1;
      if (xy[1] !== ".") g.modified += 1;
    } else if (line.startsWith("u ")) g.conflicts += 1;
    else if (line.startsWith("? ")) g.untracked += 1;
  }
  if (g.branch === "(detached)") g.branch = null;
  return g;
}

async function git(cwd) {
  if (!cwd) return null;
  const r = await run("git", ["-C", cwd, "status", "--porcelain=v2", "--branch"], { timeout: 4000 });
  if (!r.ok) return null;
  const g = parseGitStatus(r.stdout);
  const top = await run("git", ["-C", cwd, "rev-parse", "--show-toplevel"], { timeout: 2000 });
  g.root = top.ok ? top.stdout.trim() : cwd;
  g.repo = path.basename(g.root);
  const remote = await run("git", ["-C", cwd, "remote", "get-url", "origin"], { timeout: 2000 });
  g.remote = remote.ok ? remote.stdout.trim() : "";
  return g;
}

// MR lookups hit the GitLab API, so each (repo, branch) is cached for MR_TTL.
const MR_TTL = 60000;
const mrCache = new Map();

// `glab mr view <branch> -F json` → the fields the bar shows, or null.
function parseMr(json) {
  let m;
  try { m = JSON.parse(json); } catch { return null; }
  if (!m || !m.iid) return null;
  return {
    iid: m.iid,
    state: m.state,
    draft: !!(m.draft || m.work_in_progress),
    pipeline: m.head_pipeline?.status || m.pipeline?.status || null,
    conflicts: !!m.has_conflicts,
    url: m.web_url,
    title: m.title,
  };
}

async function mr(g, now = Date.now()) {
  if (!g?.branch || !/gitlab/i.test(g.remote)) return null;
  const key = `${g.root}\0${g.branch}`;
  const hit = mrCache.get(key);
  if (hit && now - hit.at < MR_TTL) return hit.value;
  const r = await run("glab", ["mr", "view", g.branch, "-F", "json"], { cwd: g.root, timeout: 8000 });
  const value = r.ok ? parseMr(r.stdout) : null;
  mrCache.set(key, { at: now, value });
  return value;
}

function readJson(file) {
  try {
    const st = fs.statSync(file);
    return { data: JSON.parse(fs.readFileSync(file, "utf8")), mtime: st.mtimeMs };
  } catch { return null; }
}

// Block ids go into file names, so keep them to a safe set (Rex uses "block:<uuid>").
const safeId = (id) => (id && /^[A-Za-z0-9:._-]+$/.test(id) ? id : null);

// What Claude Code last reported for `blockId`: its statusline payload, the
// account-wide rate limits (the newest payload from any pane), and its hook state.
function claude(blockId, dir = CACHE) {
  const id = safeId(blockId);
  const session = id ? readJson(path.join(dir, "claude", `${id}.json`)) : null;
  const latest = readJson(path.join(dir, "claude", "latest.json"));
  const state = id ? readJson(path.join(dir, "claude", `${id}.state`)) : null;
  // Rate limits are per account: prefer whichever payload is newest.
  const limitsFrom = [session, latest].filter((x) => x?.data?.rate_limits).sort((a, b) => b.mtime - a.mtime)[0];
  return {
    session: session?.data || null,
    sessionAt: session?.mtime || null,
    limits: limitsFrom?.data.rate_limits || null,
    limitsAt: limitsFrom?.mtime || null,
    state: state?.data || null,
  };
}

// `resets_at` as epoch ms: Claude Code sends epoch seconds; accept ms and ISO too.
function resetMs(v) {
  if (v == null) return null;
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

module.exports = { CACHE, parseGitStatus, git, parseMr, mr, claude, resetMs, safeId };
