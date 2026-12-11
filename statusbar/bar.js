#!/usr/bin/env node
"use strict";
// rex-statusbar pane: two lines along the bottom of a Rex tab showing the focused
// pane's git branch and status, its GitLab MR, and what Claude Code reports there.
//
// Runs inside the pane rex-statusbar.lua opens. Rex sets REX_BLOCK to this pane.
// It follows the tab's focused pane every POLL ms and fits its own height once.
const { Rex, findWindow, splitBeside, tiledLayout, ratioFor } = require("../lib/rex");
const { screen, c } = require("../lib/tui");
const collect = require("./collect");
const { render } = require("./format");

const POLL = 2000;
const ROWS = 2;
const rex = new Rex();
let target = null; // the pane the bar follows
let fitted = false;
let last = { git: null, mr: null, claude: null };

// The focused pane of this tab, ignoring the bar itself (keep the last one then).
async function follow() {
  const view = await rex.api("session.view");
  const win = findWindow(view, rex.self);
  if (!win) return { view, win };
  const focused = win.focused_block_id;
  if (focused && focused !== rex.self) target = focused;
  return { view, win };
}

async function cwdOf(blockId) {
  const p = await rex.blockMethod(blockId, "process");
  return p?.foreground?.cwd || (await rex.blockMethod(blockId, "pwd"))?.pwd || null;
}

// Shrink the pane to ROWS once, the first time the layout is known.
async function fit(win) {
  if (fitted || !win) return;
  fitted = true;
  const found = splitBeside(tiledLayout(win), rex.self, "vertical", "after");
  if (!found) return;
  const ratio = ratioFor({ cells: process.stdout.rows, share: found.split.after.rect?.[3], total: found.node.rect?.[3] }, ROWS, 0.5);
  if (ratio != null) await rex.api("session.resize_pane", { direction: "vertical", before_block_id: found.other, after_block_id: rex.self, ratio });
}

function draw() {
  screen.draw(render(last, process.stdout.columns || 80));
}

async function tick() {
  try {
    const { win } = await follow();
    await fit(win);
    if (target) {
      const cwd = await cwdOf(target);
      const git = await collect.git(cwd);
      last = { git, mr: await collect.mr(git), claude: collect.claude(target) };
    } else {
      last = { git: null, mr: null, claude: collect.claude(null) };
    }
  } catch (err) {
    last.error = String(err?.message || err);
  }
  draw();
}

function main() {
  if (!rex.self) {
    console.error("rex-statusbar: REX_BLOCK is not set; run it from rex-statusbar.lua");
    process.exit(1);
  }
  screen.enter();
  const quit = () => { screen.leave(); process.exit(0); };
  process.on("SIGTERM", quit);
  process.on("SIGHUP", quit);
  process.stdout.on("resize", draw);
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
    process.stdin.on("data", (b) => {
      const k = b.toString();
      if (k === "q" || k === "\x03") quit();
      if (k === "r") tick();
      // Click or `o`: open the MR in the browser.
      if ((k === "o" || k.startsWith("\x1b[<0;")) && last.mr?.url) rex.open(last.mr.url);
    });
  }
  screen.draw([" " + c.gray("rex-statusbar: loading…"), ""]);
  tick();
  setInterval(tick, POLL);
}

if (require.main === module) main();
