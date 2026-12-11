"use strict";
// Pure rendering of the status bar's two lines from collected data.
const { c, fitSegments, bar, level, countdown, ago } = require("../lib/tui");
const { resetMs } = require("./collect");

const PIPELINE = {
  success: c.green("✓"), passed: c.green("✓"), failed: c.red("✗"), running: c.blue("●"),
  pending: c.yellow("○"), created: c.yellow("○"), canceled: c.gray("⊘"), skipped: c.gray("»"), manual: c.magenta("▶"),
};

const STATE = {
  working: c.blue("● working"), blocked: c.yellow("◆ needs you"), done: c.green("✓ done"), idle: c.gray("○ idle"), error: c.red("✗ error"),
};

function gitSegments(g) {
  if (!g) return [c.gray("no git repo")];
  const head = g.branch ? c.cyan(`⎇ ${g.branch}`) : c.yellow(`⎇ ${(g.oid || "").slice(0, 8)} detached`);
  const sync = [g.ahead ? c.green(`↑${g.ahead}`) : "", g.behind ? c.red(`↓${g.behind}`) : "", g.branch && !g.upstream ? c.gray("no upstream") : ""].filter(Boolean).join(" ");
  const tree = [
    g.conflicts ? c.red(`!${g.conflicts}`) : "",
    g.staged ? c.green(`+${g.staged}`) : "",
    g.modified ? c.yellow(`~${g.modified}`) : "",
    g.untracked ? c.gray(`?${g.untracked}`) : "",
  ].filter(Boolean).join(" ") || c.green("clean");
  return [`${c.bold(g.repo)} ${head}${sync ? ` ${sync}` : ""}`, tree];
}

function mrSegment(m) {
  if (!m) return null;
  const state = m.state === "merged" ? c.magenta("merged") : m.state === "closed" ? c.red("closed") : m.draft ? c.gray("draft") : c.green("open");
  const pipe = m.pipeline ? ` ${PIPELINE[m.pipeline] || c.gray(m.pipeline)} ${c.dim(m.pipeline)}` : "";
  return `!${m.iid} ${state}${pipe}${m.conflicts ? c.red(" conflicts") : ""}`;
}

function limitSegment(label, win, now) {
  if (!win || typeof win.used_percentage !== "number") return null;
  const pct = Math.round(win.used_percentage);
  const at = resetMs(win.resets_at);
  const left = at ? countdown((at - now) / 1000) : "";
  return `${c.dim(label)} ${level(pct)(bar(pct, 6))} ${level(pct)(`${pct}%`)}${left ? ` ${c.gray(left)}` : ""}`;
}

function claudeSegments(cl, now) {
  const s = cl?.session;
  const out = [];
  if (s) {
    const state = cl.state?.state;
    out.push(`${c.magenta("✻")} ${s.model?.display_name || s.model?.id || "Claude"}${state && STATE[state] ? ` ${STATE[state]}` : ""}`);
    const ctx = s.context_window?.used_percentage;
    if (typeof ctx === "number") out.push(`${c.dim("ctx")} ${level(ctx)(`${Math.round(ctx)}%`)}`);
    const cost = s.cost?.total_cost_usd;
    if (typeof cost === "number") out.push(c.dim(`$${cost.toFixed(2)}`));
  } else {
    out.push(c.gray("✻ no claude in this pane"));
  }
  const l = cl?.limits;
  if (l) {
    out.push(limitSegment("5h", l.five_hour, now), limitSegment("wk", l.seven_day, now));
    if (cl.limitsAt && now - cl.limitsAt > 3600000) out.push(c.gray(`limits ${ago(now - cl.limitsAt)} old`));
  }
  return out;
}

// Two lines: git + MR on the first, Claude on the second.
function render({ git, mr, claude }, cols, now = Date.now()) {
  const max = Math.max(10, cols - 1);
  return [
    " " + fitSegments([...gitSegments(git), mrSegment(mr)], max),
    " " + fitSegments(claudeSegments(claude, now), max),
  ];
}

module.exports = { render, gitSegments, mrSegment, claudeSegments, limitSegment };
