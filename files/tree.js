"use strict";
// The file tree of a folder: git's view of it (tracked + untracked, minus ignored)
// inside a repo, a bounded directory walk elsewhere, plus each path's git status.
const fs = require("node:fs");
const path = require("node:path");
const { run } = require("../lib/rex");

const MAX_FILES = 20000;
const WALK_DEPTH = 4;
const SKIP = new Set([".git", "node_modules", ".terraform", ".venv", "__pycache__", ".DS_Store"]);

// NUL-separated `git ls-files -z` output → relative paths.
const parseLsFiles = (text) => text.split("\0").filter(Boolean);

// `git status --porcelain=v1 -z` → Map(relPath → one-letter status).
// Letters: M modified, A added, D deleted, R renamed, ? untracked, U conflict.
function parseStatus(text) {
  const out = new Map();
  const parts = text.split("\0");
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    const file = entry.slice(3);
    let s;
    if (xy === "??") s = "?";
    else if (xy.includes("U") || xy === "AA" || xy === "DD") s = "U";
    else if (xy.includes("R")) s = "R";
    else if (xy.includes("A")) s = "A";
    else if (xy.includes("D")) s = "D";
    else s = "M";
    out.set(file, s);
    // A rename's original path follows as its own NUL field.
    if (xy[0] === "R" || xy[0] === "C") i += 1;
  }
  return out;
}

// Nested tree from relative paths: { name, path, dir, children: Map }.
function build(paths) {
  const root = { name: "", path: "", dir: true, children: new Map() };
  for (const p of paths) {
    let node = root;
    const segs = p.split("/");
    segs.forEach((seg, i) => {
      const last = i === segs.length - 1;
      let child = node.children.get(seg);
      if (!child) {
        child = { name: seg, path: segs.slice(0, i + 1).join("/"), dir: !last, children: new Map() };
        node.children.set(seg, child);
      } else if (!last) child.dir = true;
      node = child;
    });
  }
  return root;
}

const sorted = (node) => [...node.children.values()].sort((a, b) => (a.dir !== b.dir ? (a.dir ? -1 : 1) : a.name.localeCompare(b.name)));

// The status a folder shows: the most urgent one under it.
const RANK = { U: 6, D: 5, M: 4, R: 3, A: 2, "?": 1 };
function dirStatus(status) {
  const out = new Map();
  for (const [file, s] of status) {
    const segs = file.split("/");
    for (let i = 1; i < segs.length; i++) {
      const dir = segs.slice(0, i).join("/");
      if ((RANK[s] || 0) > (RANK[out.get(dir)] || 0)) out.set(dir, s);
    }
  }
  return out;
}

// The visible rows: { node, depth } for each open folder's children, folders first.
function rows(root, expanded) {
  const out = [];
  const walk = (node, depth) => {
    for (const child of sorted(node)) {
      out.push({ node: child, depth });
      if (child.dir && expanded.has(child.path)) walk(child, depth + 1);
    }
  };
  walk(root, 0);
  return out;
}

// Paths whose relative path contains every space-separated word of `query`, in order
// of shortest path first.
function filter(paths, query, limit = 500) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return paths.filter((p) => { const l = p.toLowerCase(); return words.every((w) => l.includes(w)); })
    .sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(0, limit);
}

// The folders that must be open to show `file`.
const ancestors = (file) => file.split("/").slice(0, -1).map((_, i, segs) => segs.slice(0, i + 1).join("/"));

function walkDir(root, depth = WALK_DEPTH) {
  const out = [];
  const visit = (dir, rel, d) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= MAX_FILES || SKIP.has(e.name)) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (d < depth) visit(path.join(dir, e.name), r, d + 1); else out.push(`${r}/…`); }
      else out.push(r);
    }
  };
  visit(root, "", 1);
  return out;
}

// Load `cwd`'s tree: { root, git, paths, status }.
async function load(cwd) {
  const top = await run("git", ["-C", cwd, "rev-parse", "--show-toplevel"], { timeout: 3000 });
  if (!top.ok) return { root: cwd, git: false, paths: walkDir(cwd), status: new Map() };
  const root = top.stdout.trim();
  const ls = await run("git", ["-C", root, "ls-files", "-z", "-co", "--exclude-standard"], { timeout: 10000 });
  const paths = [...new Set(parseLsFiles(ls.stdout))].slice(0, MAX_FILES);
  return { root, git: true, paths, status: await status(root) };
}

async function status(root) {
  const r = await run("git", ["-C", root, "status", "--porcelain=v1", "-z", "--untracked-files=all"], { timeout: 5000 });
  return r.ok ? parseStatus(r.stdout) : new Map();
}

module.exports = { parseLsFiles, parseStatus, build, sorted, dirStatus, rows, filter, ancestors, walkDir, load, status };
