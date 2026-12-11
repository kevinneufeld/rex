#!/usr/bin/env node
"use strict";
// rex-files pane: the file tree of the focused pane's git repo (or folder) on the
// left of a Rex tab, coloured by git status. Files open in VS Code (`code`), so
// its extensions apply.
//
// Keys: j/k move, l/enter open (folder: expand), h collapse, O open the repo in
// VS Code, c changed files only, / filter, y copy path, r reload, q close.
const path = require("node:path");
const { Rex } = require("../lib/rex");
const { c, clip, link, screen } = require("../lib/tui");
const tree = require("./tree");
const vscode = require("./vscode");

const POLL = 2000;
const RELOAD = 15000;
const STATUS_STYLE = { M: c.yellow, A: c.green, "?": c.green, D: c.red, R: c.cyan, U: c.red };

const rex = new Rex();
const ui = {
  cwd: null, root: null, git: false, paths: [], status: new Map(), dstat: new Map(), root_node: null,
  expanded: new Set(), cursor: 0, offset: 0, mode: "tree", query: "", typing: false,
  note: null, loadedAt: 0, list: [],
};

// The rows on show for the current mode.
function visible() {
  if (ui.mode === "filter" && ui.query) {
    return tree.filter(ui.paths, ui.query).map((p) => ({ node: { name: p, path: p, dir: false }, depth: 0 }));
  }
  if (ui.mode === "changed") {
    const changed = tree.build([...ui.status.keys()]);
    const all = new Set();
    for (const p of ui.status.keys()) for (const a of tree.ancestors(p)) all.add(a);
    return tree.rows(changed, all);
  }
  return ui.root_node ? tree.rows(ui.root_node, ui.expanded) : [];
}

function rowText({ node, depth }, selected, cols) {
  const s = node.dir ? ui.dstat.get(node.path) : ui.status.get(node.path);
  const style = (s && STATUS_STYLE[s]) || (node.dir ? c.blue : (x) => x);
  const twisty = node.dir ? (ui.expanded.has(node.path) || ui.mode === "changed" ? "▾ " : "▸ ") : "  ";
  let name = style(node.dir ? `${node.name}/` : node.name);
  if (!node.dir && ui.root) name = link(vscode.fileUrl(path.join(ui.root, node.path)), name);
  const flag = s ? ` ${style(s)}` : "";
  const line = `${"  ".repeat(depth)}${twisty}${name}${flag}`;
  return selected ? c.inverse(clip(` ${line}`, cols - 1)) : clip(` ${line}`, cols - 1);
}

function lines(cols, rows) {
  ui.list = visible();
  ui.cursor = Math.max(0, Math.min(ui.cursor, ui.list.length - 1));
  const mode = ui.mode === "changed" ? c.yellow(" changed") : ui.mode === "filter" ? c.cyan(" filter") : "";
  const head = clip(` ${c.bold(ui.root ? path.basename(ui.root) : "Files")}${ui.git ? "" : c.gray(" (no git)")}${mode}`, cols - 1);
  const room = Math.max(1, rows - 2);
  if (ui.cursor < ui.offset) ui.offset = ui.cursor;
  if (ui.cursor >= ui.offset + room) ui.offset = ui.cursor - room + 1;
  ui.offset = Math.max(0, Math.min(ui.offset, Math.max(0, ui.list.length - room)));
  const body = ui.list.slice(ui.offset, ui.offset + room).map((r, i) => rowText(r, ui.offset + i === ui.cursor, cols));
  if (!ui.list.length) body.push(c.gray(ui.root ? (ui.mode === "changed" ? " no changes" : " nothing to show") : " waiting for a pane…"));
  while (body.length < room) body.push("");
  const footer = ui.typing ? ` /${ui.query}▏` : ui.note || "⏎ open · O repo · c changed · / find · q";
  return [head, ...body, clip(c.gray(` ${footer.trim()}`), cols - 1)];
}

function draw() {
  screen.draw(lines(process.stdout.columns || 30, process.stdout.rows || 20));
}

function flash(msg) {
  ui.note = msg;
  draw();
  setTimeout(() => { ui.note = null; draw(); }, 2500);
}

async function reload(cwd = ui.cwd) {
  if (!cwd) return;
  const t = await tree.load(cwd);
  const changedRoot = t.root !== ui.root;
  Object.assign(ui, { root: t.root, git: t.git, paths: t.paths, status: t.status, dstat: tree.dirStatus(t.status), root_node: tree.build(t.paths), loadedAt: Date.now() });
  if (changedRoot) Object.assign(ui, { expanded: new Set(), cursor: 0, offset: 0, query: "", mode: ui.mode === "filter" ? "tree" : ui.mode });
}

async function tick() {
  try {
    const { target } = await rex.follow();
    const cwd = target ? await rex.cwdOf(target) : null;
    if (cwd && (cwd !== ui.cwd || !ui.root)) {
      ui.cwd = cwd;
      // Only a move to another repo or folder reloads the whole tree.
      if (!ui.root || !(cwd === ui.root || cwd.startsWith(`${ui.root}/`)) || !ui.git) await reload(cwd);
    } else if (ui.root && Date.now() - ui.loadedAt > RELOAD) {
      await reload();
    } else if (ui.git) {
      ui.status = await tree.status(ui.root);
      ui.dstat = tree.dirStatus(ui.status);
    }
  } catch (err) {
    ui.note = String(err?.message || err);
  }
  draw();
}

async function openRow(row = ui.list[ui.cursor]) {
  if (!row) return;
  if (row.node.dir) {
    if (ui.expanded.has(row.node.path)) ui.expanded.delete(row.node.path);
    else ui.expanded.add(row.node.path);
    return draw();
  }
  if (row.node.name.endsWith("/…")) return;
  const r = await vscode.open(ui.root, path.join(ui.root, row.node.path));
  if (!r.ok) flash(`✗ ${(r.stderr || "code failed").trim().split("\n").pop()}`);
}

function collapse() {
  const row = ui.list[ui.cursor];
  if (!row) return;
  if (row.node.dir && ui.expanded.has(row.node.path)) { ui.expanded.delete(row.node.path); return draw(); }
  // Jump to the parent folder.
  const parent = tree.ancestors(row.node.path).pop();
  if (parent != null) {
    const i = ui.list.findIndex((r) => r.node.path === parent);
    if (i >= 0) ui.cursor = i;
  }
  draw();
}

function move(d) {
  ui.cursor = Math.max(0, Math.min(ui.list.length - 1, ui.cursor + d));
  draw();
}

function copy(text) {
  process.stdout.write(`\x1b]52;c;${Buffer.from(text).toString("base64")}\x07`);
  flash(`copied ${text}`);
}

function onFilterKey(k) {
  if (k === "\x1b") { Object.assign(ui, { typing: false, query: "", mode: "tree" }); return draw(); }
  if (k === "\r") { ui.typing = false; return draw(); }
  if (k === "\x7f") ui.query = ui.query.slice(0, -1);
  else if (k >= " " && !k.startsWith("\x1b")) ui.query += k;
  ui.cursor = 0;
  draw();
}

function onKey(k) {
  if (ui.typing) return onFilterKey(k);
  const m = k.match(/^\x1b\[<(\d+);(\d+);(\d+)M/);
  if (m) {
    const [btn, y] = [+m[1], +m[3] - 1];
    if (btn === 64) return move(-3);
    if (btn === 65) return move(3);
    if (btn === 0 && y >= 1) {
      const i = ui.offset + y - 1;
      if (i < ui.list.length) { ui.cursor = i; draw(); openRow(); }
    }
    return;
  }
  switch (k) {
    case "q": case "\x03": return quit();
    case "j": case "\x1b[B": return move(1);
    case "k": case "\x1b[A": return move(-1);
    case "\x1b[6~": return move(10);
    case "\x1b[5~": return move(-10);
    case "g": return move(-Infinity);
    case "G": return move(Infinity);
    case "l": case "\r": case "o": case "\x1b[C": return openRow();
    case "h": case "\x1b[D": return collapse();
    case "O": return vscode.open(ui.root).then((r) => r.ok || flash("✗ code failed"));
    case "c": ui.mode = ui.mode === "changed" ? "tree" : "changed"; ui.cursor = 0; return draw();
    case "/": Object.assign(ui, { mode: "filter", typing: true, query: "", cursor: 0 }); return draw();
    case "\x1b": if (ui.mode !== "tree") { ui.mode = "tree"; ui.query = ""; } return draw();
    case "y": { const r = ui.list[ui.cursor]; if (r) copy(r.node.path); return; }
    case "r": return reload().then(draw);
  }
}

function quit() {
  screen.leave();
  process.exit(0);
}

function main() {
  if (!rex.self) {
    console.error("rex-files: REX_BLOCK is not set; run it from rex-files.lua");
    process.exit(1);
  }
  screen.enter();
  process.on("SIGTERM", quit);
  process.on("SIGHUP", quit);
  process.stdout.on("resize", draw);
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
    process.stdin.on("data", (b) => onKey(b.toString()));
  }
  draw();
  tick();
  setInterval(tick, POLL);
}

if (require.main === module) main();

module.exports = { ui, lines, visible, onKey };
