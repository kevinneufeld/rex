"use strict";
// Jira issues through the Atlassian CLI (acli), which keeps its own OAuth login,
// so no token passes through this code.
const { run } = require("../lib/rex");

const DEFAULT_JQL = "assignee = currentUser() AND sprint in openSprints() ORDER BY statusCategory ASC, priority DESC, updated DESC";
const FIELDS = "key,summary,status,priority,issuetype";

// Jira status categories, in the order the panel lists them.
const CATEGORIES = ["indeterminate", "new", "done"];

function parseIssues(json) {
  const raw = JSON.parse(json);
  const list = Array.isArray(raw) ? raw : raw?.issues || [];
  return list.map((i) => ({
    key: i.key,
    summary: i.fields?.summary || "",
    status: i.fields?.status?.name || "",
    category: i.fields?.status?.statusCategory?.key || "new",
    priority: i.fields?.priority?.name || "",
    type: i.fields?.issuetype?.name || "",
  }));
}

// Issues grouped by status category (in progress, to do, done), keeping query order.
function group(issues) {
  const known = new Set(CATEGORIES);
  const rank = (cat) => (known.has(cat) ? CATEGORIES.indexOf(cat) : CATEGORIES.length);
  return [...issues].map((x, i) => ({ x, i })).sort((a, b) => rank(a.x.category) - rank(b.x.category) || a.i - b.i).map(({ x }) => x);
}

async function search({ jql = DEFAULT_JQL, limit = 100, bin = "acli" } = {}) {
  const r = await run(bin, ["jira", "workitem", "search", "--jql", jql, "--fields", FIELDS, "--limit", String(limit), "--json"], { timeout: 30000 });
  if (!r.ok) throw new Error((r.stderr || r.stdout || "acli failed").trim().split("\n").pop());
  return group(parseIssues(r.stdout));
}

// The Jira site, e.g. https://example.atlassian.net, from REX_JIRA_SITE or acli's login.
async function site({ bin = "acli", env = process.env } = {}) {
  if (env.REX_JIRA_SITE) return env.REX_JIRA_SITE.replace(/\/+$/, "");
  const r = await run(bin, ["jira", "auth", "status"], { timeout: 10000 });
  const m = r.stdout.match(/Site:\s*(\S+)/);
  if (!m) return null;
  return /^https?:\/\//.test(m[1]) ? m[1] : `https://${m[1]}`;
}

module.exports = { DEFAULT_JQL, CATEGORIES, parseIssues, group, search, site };
