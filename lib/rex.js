"use strict";
// Shared helpers for panes that talk to the Rex server through the `rex` CLI.
// Rex sets REX_BLOCK to the pane's own block id; the session is looked up from it.
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const MAC_REX = "/Applications/Rex.app/Contents/Helpers/Rex Server.rex/Contents/MacOS/rex";

// The rex binary: REX_BIN, else the first `rex` on PATH, else the one in Rex.app.
function rexBin(env = process.env) {
  if (env.REX_BIN) return env.REX_BIN;
  for (const dir of (env.PATH || "").split(path.delimiter)) {
    const p = path.join(dir, "rex");
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch {}
  }
  return fs.existsSync(MAC_REX) ? MAC_REX : "rex";
}

// Run a program; never rejects. Resolves { ok, code, stdout, stderr }.
function run(cmd, args, { cwd, timeout = 10000 } = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout, maxBuffer: 8 << 20 }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? (typeof err.code === "number" ? err.code : -1) : 0, stdout: String(stdout), stderr: String(stderr), error: err });
    });
  });
}

class Rex {
  constructor({ bin = rexBin(), self = process.env.REX_BLOCK || null } = {}) {
    this.bin = bin;
    this.self = self;
    this.session = process.env.REX_SESSION || null;
  }

  // The session holding this pane, found once from REX_BLOCK.
  async sessionId() {
    if (this.session || !this.self) return this.session;
    const r = await run(this.bin, ["api", "call", "-s", this.self, "session.view", "{}"], { timeout: 5000 });
    if (!r.ok) return null;
    try { this.session = JSON.parse(r.stdout).session_id || null; } catch {}
    return this.session;
  }

  // One API call scoped to this pane's session: parsed JSON, or null.
  async api(method, args = {}) {
    const id = await this.sessionId();
    if (!id) return null;
    const r = await run(this.bin, ["api", "call", "-s", id, method, JSON.stringify({ session_id: id, ...args })], { timeout: 5000 });
    if (!r.ok) return null;
    try { return JSON.parse(r.stdout); } catch { return null; }
  }

  async blockMethod(blockId, method, args = {}) {
    return this.api("block.method", { block_id: blockId, method, args });
  }

  async open(url) {
    return run(this.bin, ["open", url], { timeout: 5000 });
  }

  // The tab's focused pane, ignoring this pane (the last one is kept then).
  // Returns { win, target }.
  async follow() {
    const view = await this.api("session.view");
    const win = findWindow(view, this.self);
    const focused = win?.focused_block_id;
    if (focused && focused !== this.self) this.target = focused;
    return { win, target: this.target || null };
  }

  // The folder of the program in the foreground of `blockId`.
  async cwdOf(blockId) {
    const p = await this.blockMethod(blockId, "process");
    return p?.foreground?.cwd || (await this.blockMethod(blockId, "pwd"))?.pwd || null;
  }
}

// The window holding `blockId`, across tiled and floating layers.
function findWindow(view, blockId) {
  for (const w of view?.windows || []) {
    for (const layer of w.layers || []) {
      if ((layer.blocks || []).some((b) => b.block_id === blockId)) return w;
    }
  }
  return null;
}

const firstLeaf = (node) => (node?.block_id ? node : node?.split ? firstLeaf(node.split.before) ?? firstLeaf(node.split.after) : null);

// The split whose `side` ("after" or "before") is `blockId` alone, in `direction`.
// Returns { split, node, other } where `other` is a leaf on the opposite side.
function splitBeside(node, blockId, direction, side = "after") {
  const s = node?.split;
  if (!s) return null;
  const other = side === "after" ? "before" : "after";
  if (s.direction === direction && s[side]?.block_id === blockId) {
    const leaf = firstLeaf(s[other]);
    return leaf ? { split: s, node, other: leaf.block_id } : null;
  }
  return splitBeside(s.before, blockId, direction, side) ?? splitBeside(s.after, blockId, direction, side);
}

function tiledLayout(window) {
  return (window?.layers || []).find((l) => l.kind === "tiled")?.layout || null;
}

// Rows (or columns) a Rex pane spends on its own frame.
const CHROME = 2;

// The ratio that gives a pane `want` cells, given its current `cells`, its share of
// the tab (`share`) and the split's share (`total`) on the same axis. The pane is the
// "after" part, so the "before" part gets the returned ratio.
function ratioFor({ cells, share, total }, want, cap = 0.6) {
  if (!cells || !share || !total) return null;
  const need = ((want + CHROME) * share) / (cells + CHROME) / total;
  return Math.max(1 - cap, Math.min(0.99, 1 - Math.min(cap, need)));
}

module.exports = { MAC_REX, rexBin, run, Rex, findWindow, firstLeaf, splitBeside, tiledLayout, ratioFor, CHROME };
