"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { parseGitStatus, parseMr, claude, resetMs, safeId } = require("../statusbar/collect");
const { render } = require("../statusbar/format");
const { strip, width } = require("../lib/tui");
const { splitBeside, ratioFor } = require("../lib/rex");

test("parseGitStatus reads branch, ahead/behind and counts", () => {
  const g = parseGitStatus([
    "# branch.oid 0123456789abcdef",
    "# branch.head feat/x",
    "# branch.upstream origin/feat/x",
    "# branch.ab +2 -1",
    "1 M. N... 100644 100644 100644 a b staged.txt",
    "1 .M N... 100644 100644 100644 a b modified.txt",
    "1 MM N... 100644 100644 100644 a b both.txt",
    "u UU N... 100644 100644 100644 100644 a b c conflict.txt",
    "? new.txt",
    "? other.txt",
  ].join("\n"));
  assert.deepEqual(
    { branch: g.branch, ahead: g.ahead, behind: g.behind, staged: g.staged, modified: g.modified, untracked: g.untracked, conflicts: g.conflicts },
    { branch: "feat/x", ahead: 2, behind: 1, staged: 2, modified: 2, untracked: 2, conflicts: 1 },
  );
});

test("parseGitStatus treats a detached head as no branch", () => {
  assert.equal(parseGitStatus("# branch.oid abc\n# branch.head (detached)\n").branch, null);
});

test("parseMr keeps the fields the bar shows", () => {
  const m = parseMr(JSON.stringify({ iid: 42, state: "opened", draft: true, head_pipeline: { status: "running" }, has_conflicts: false, web_url: "https://gitlab/x/-/merge_requests/42" }));
  assert.equal(m.iid, 42);
  assert.equal(m.pipeline, "running");
  assert.equal(m.draft, true);
  assert.equal(parseMr("not json"), null);
  assert.equal(parseMr("{}"), null);
});

test("resetMs accepts epoch seconds, ms and ISO", () => {
  assert.equal(resetMs(1700000000), 1700000000000);
  assert.equal(resetMs(1700000000000), 1700000000000);
  assert.equal(resetMs("2026-12-11T00:00:00Z"), Date.parse("2026-12-11T00:00:00Z"));
  assert.equal(resetMs(null), null);
});

test("safeId refuses path tricks", () => {
  assert.equal(safeId("block:01a2-ff"), "block:01a2-ff");
  assert.equal(safeId("../etc/passwd"), null);
  assert.equal(safeId("a/b"), null);
});

test("claude prefers the newest rate limits", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rex-sb-"));
  fs.mkdirSync(path.join(dir, "claude"));
  const pane = path.join(dir, "claude", "block:1.json");
  const latest = path.join(dir, "claude", "latest.json");
  fs.writeFileSync(pane, JSON.stringify({ model: { display_name: "Opus" }, rate_limits: { five_hour: { used_percentage: 10 } } }));
  fs.writeFileSync(latest, JSON.stringify({ rate_limits: { five_hour: { used_percentage: 50 } } }));
  fs.utimesSync(pane, new Date(1000), new Date(1000));
  fs.writeFileSync(path.join(dir, "claude", "block:1.state"), JSON.stringify({ state: "working" }));
  const cl = claude("block:1", dir);
  assert.equal(cl.session.model.display_name, "Opus");
  assert.equal(cl.limits.five_hour.used_percentage, 50);
  assert.equal(cl.state.state, "working");
  assert.equal(claude("block:none", dir).session, null);
});

test("render fits both lines to the width", () => {
  const now = Date.parse("2026-12-11T12:00:00Z");
  const data = {
    git: { repo: "rex", branch: "feat/statusbar", upstream: "origin/feat/statusbar", ahead: 1, behind: 0, staged: 1, modified: 2, untracked: 0, conflicts: 0 },
    mr: { iid: 7, state: "opened", draft: false, pipeline: "success" },
    claude: {
      session: { model: { display_name: "Opus 5.5" }, context_window: { used_percentage: 42.4 }, cost: { total_cost_usd: 1.234 } },
      state: { state: "working" },
      limits: { five_hour: { used_percentage: 34, resets_at: now / 1000 + 7800 }, seven_day: { used_percentage: 81, resets_at: now / 1000 + 3 * 86400 } },
      limitsAt: now,
    },
  };
  const [l1, l2] = render(data, 200, now).map(strip);
  assert.match(l1, /rex ⎇ feat\/statusbar ↑1/);
  assert.match(l1, /!7 open ✓ success/);
  assert.match(l2, /Opus 5\.5 ● working/);
  assert.match(l2, /ctx 42%/);
  assert.match(l2, /5h .* 34% 2h10/);
  assert.match(l2, /wk .* 81% 3d0h/);
  for (const cols of [30, 60, 90]) {
    for (const line of render(data, cols, now)) assert.ok(width(line) <= cols, `${cols}: ${strip(line)}`);
  }
});

test("render without git or claude says so", () => {
  const [l1, l2] = render({ git: null, mr: null, claude: { session: null, limits: null } }, 80).map(strip);
  assert.match(l1, /no git repo/);
  assert.match(l2, /no claude in this pane/);
});

test("splitBeside and ratioFor size the bar", () => {
  const layout = { rect: [0, 0, 1, 1], split: { direction: "vertical", ratio: 0.88, before: { block_id: "a", rect: [0, 0, 1, 0.88] }, after: { block_id: "bar", rect: [0, 0.88, 1, 0.12] } } };
  const found = splitBeside(layout, "bar", "vertical");
  assert.equal(found.other, "a");
  // 0.12 of the tab holds 4 rows (+2 chrome = 6 cells); 2 rows need 4 cells = 0.08.
  const ratio = ratioFor({ cells: 4, share: 0.12, total: 1 }, 2, 0.5);
  assert.ok(Math.abs(ratio - 0.92) < 1e-9, String(ratio));
});
