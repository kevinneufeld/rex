"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const tree = require("../files/tree");
const vscode = require("../files/vscode");
const { link, width, clip, strip } = require("../lib/tui");

test("parseStatus maps porcelain codes and skips rename sources", () => {
  const raw = [" M a.js", "M  b.js", "A  c.js", " D d.js", "?? e.js", "UU f.js", "R  new.js", "old.js", ""].join("\0");
  const s = tree.parseStatus(raw);
  assert.deepEqual(Object.fromEntries(s), { "a.js": "M", "b.js": "M", "c.js": "A", "d.js": "D", "e.js": "?", "f.js": "U", "new.js": "R" });
});

test("build and rows list folders first and only open folders' children", () => {
  const root = tree.build(["src/b.js", "src/a.js", "README.md", "src/lib/x.js"]);
  const names = (rows) => rows.map((r) => `${"  ".repeat(r.depth)}${r.node.name}`);
  assert.deepEqual(names(tree.rows(root, new Set())), ["src", "README.md"]);
  assert.deepEqual(names(tree.rows(root, new Set(["src"]))), ["src", "  lib", "  a.js", "  b.js", "README.md"]);
});

test("dirStatus bubbles the most urgent status up", () => {
  const d = tree.dirStatus(new Map([["src/a.js", "?"], ["src/lib/b.js", "M"], ["docs/c.md", "?"]]));
  assert.equal(d.get("src"), "M");
  assert.equal(d.get("src/lib"), "M");
  assert.equal(d.get("docs"), "?");
});

test("filter matches every word, shortest path first", () => {
  const paths = ["src/statusbar/bar.js", "bar.js", "src/jira/panel.js", "test/bar.test.js"];
  assert.deepEqual(tree.filter(paths, "bar"), ["bar.js", "test/bar.test.js", "src/statusbar/bar.js"]);
  assert.deepEqual(tree.filter(paths, "src bar"), ["src/statusbar/bar.js"]);
  assert.deepEqual(tree.filter(paths, "  "), []);
});

test("ancestors lists the folders above a file", () => {
  assert.deepEqual(tree.ancestors("a/b/c.js"), ["a", "a/b"]);
  assert.deepEqual(tree.ancestors("c.js"), []);
});

test("walkDir skips heavy folders and stops at the depth", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rex-files-"));
  fs.mkdirSync(path.join(dir, "node_modules/x"), { recursive: true });
  fs.mkdirSync(path.join(dir, "a/b"), { recursive: true });
  fs.writeFileSync(path.join(dir, "a/b/deep.txt"), "");
  fs.writeFileSync(path.join(dir, "top.txt"), "");
  assert.deepEqual(tree.walkDir(dir).sort(), ["a/b/deep.txt", "top.txt"]);
  assert.deepEqual(tree.walkDir(dir, 1).sort(), ["a/…", "top.txt"]);
});

test("load reads a git repo's files and status", async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rex-files-git-")));
  const { execFileSync } = require("node:child_process");
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { stdio: "pipe" });
  git("init", "-q");
  fs.writeFileSync(path.join(dir, ".gitignore"), "ignored.txt\n");
  fs.writeFileSync(path.join(dir, "kept.txt"), "1");
  fs.writeFileSync(path.join(dir, "ignored.txt"), "");
  git("add", ".");
  git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");
  fs.writeFileSync(path.join(dir, "kept.txt"), "2");
  fs.mkdirSync(path.join(dir, "sub"));
  fs.writeFileSync(path.join(dir, "sub/new.txt"), "");
  const t = await tree.load(path.join(dir, "sub"));
  assert.equal(t.root, dir);
  assert.equal(t.git, true);
  assert.deepEqual(t.paths.sort(), [".gitignore", "kept.txt", "sub/new.txt"]);
  assert.equal(t.status.get("kept.txt"), "M");
  assert.equal(t.status.get("sub/new.txt"), "?");
});

test("vscode openArgs open the file in the repo's window", () => {
  assert.deepEqual(vscode.openArgs("/r"), ["/r"]);
  assert.deepEqual(vscode.openArgs("/r", "/r/a.js"), ["/r", "--goto", "/r/a.js"]);
  assert.deepEqual(vscode.openArgs("/r", "/r/a.js", 12), ["/r", "--goto", "/r/a.js:12"]);
  assert.equal(vscode.fileUrl("/r/my file.js"), "vscode://file/r/my%20file.js");
});

test("codeBin prefers REX_CODE_BIN, then PATH", () => {
  assert.equal(vscode.codeBin({ REX_CODE_BIN: "/x/code" }), "/x/code");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rex-code-"));
  fs.writeFileSync(path.join(dir, "code"), "#!/bin/sh\n", { mode: 0o755 });
  assert.equal(vscode.codeBin({ PATH: dir }), path.join(dir, "code"));
});

test("hyperlinks take no width and survive clipping", () => {
  const s = link("vscode://file/a", "hello world");
  assert.equal(width(s), 11);
  const cut = clip(s, 6);
  assert.equal(strip(cut), "hello…");
  assert.ok(cut.endsWith("\x1b]8;;\x1b\\"), "closes the link");
});
