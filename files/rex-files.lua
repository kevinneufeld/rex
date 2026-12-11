-- rex-files: a file tree of the focused pane's git repo on the left of a Rex tab,
-- opening files in VS Code; and an action that opens that repo in VS Code.
--
--   dofile(os.getenv("HOME") .. "/.config/rex/extensions/files/rex-files.lua")
--   rex.bind("cmd+shift+e", "files_toggle")
--   rex.bind("cmd+shift+o", "vscode_open")
--
-- The panel is the block labelled "rex-files"; no other state is kept.

local LABEL = "rex-files"
local STATUSBAR = "rex-statusbar"
local PANELS = { ["rex-files"] = true, ["rex-jira"] = true, ["rex-statusbar"] = true }
local TERMINAL = "com.superlogical.terminal.shell"
local WIDTH = 0.22

-- Config Lua runs with the server's bare PATH, so `code` is looked for by path.
local CODE = {
  "/usr/local/bin/code",
  "/opt/homebrew/bin/code",
  "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
}

local here = debug.getinfo(1, "S").source:gsub("^@", ""):match("^(.*)/[^/]*$") or "."
local SCRIPT = here .. "/panel.js"

local function command()
  local home = (os.getenv("HOME") or ""):gsub("/+$", "")
  if home ~= "" and SCRIPT:sub(1, #home + 1) == home .. "/" then
    return { "sh", "-c", 'p=$1; shift; exec node "$HOME$p" "$@"', LABEL, SCRIPT:sub(#home + 1) }
  end
  return { "node", SCRIPT }
end

local function find_window(view, block_id)
  for _, window in ipairs(view.windows or {}) do
    local blocks, mine = {}, false
    for _, layer in ipairs(window.layers or {}) do
      for _, block in ipairs(layer.blocks or {}) do
        table.insert(blocks, block)
        if block.block_id == block_id then mine = true end
      end
    end
    if mine then return window, blocks end
  end
  return nil, {}
end

local function node_id(node)
  return node and ((node.split and node.split.split_id) or node.block_id)
end

-- Beside the whole tab, or beside everything above the status bar.
local function anchor_of(window, labels)
  for _, layer in ipairs(window.layers or {}) do
    if layer.kind == "tiled" and layer.layout then
      local s = layer.layout.split
      if s and s.direction == "vertical" and s.after and s.after.block_id and labels[s.after.block_id] == STATUSBAR then
        return node_id(s.before)
      end
      return node_id(layer.layout)
    end
  end
  return nil
end

local function toggle(ctx)
  local view = rex.call("session.view", { session_id = ctx.session_id })
  local window, blocks = find_window(view, ctx.block_id)
  if not window then error("rex-files: no window holds the focused block") end

  local labels, closed = {}, 0
  for _, block in ipairs(blocks) do
    labels[block.block_id] = block.label
    if block.label == LABEL then
      rex.call("block.close", { session_id = ctx.session_id, block_id = block.block_id })
      closed = closed + 1
    end
  end
  if closed > 0 then return { closed = closed } end

  local opened = rex.call("session.new_split", {
    session_id = ctx.session_id,
    anchor_id = anchor_of(window, labels) or ctx.block_id,
    direction = "horizontal",
    side = "before",
    ratio = WIDTH,
    focus = false,
    layout = { block = { flavor = TERMINAL, label = LABEL, options = { command = command(), cwd = "" } } },
  })
  return { opened = opened.block_ids and opened.block_ids[1] }
end

local function exists(p)
  local f = io.open(p, "r")
  if f then f:close() return true end
  return false
end

local function code_bin()
  for _, p in ipairs(CODE) do
    if exists(p) then return p end
  end
  return nil
end

-- The folder of the focused pane's foreground program, and its git root.
local function focused_root(ctx)
  local view = rex.call("session.view", { session_id = ctx.session_id })
  local _, blocks = find_window(view, ctx.block_id)
  for _, block in ipairs(blocks) do
    if block.block_id == ctx.block_id and PANELS[block.label] then
      error("vscode_open: focus a terminal pane, not the " .. block.label .. " panel")
    end
  end
  local p = rex.call("block.method", { session_id = ctx.session_id, block_id = ctx.block_id, method = "process" })
  local cwd = p and p.foreground and p.foreground.cwd
  if not cwd or cwd == "" then error("vscode_open: can't tell the focused pane's folder") end
  local r = rex.exec({ "git", "-C", cwd, "rev-parse", "--show-toplevel" }, { timeout = 5 })
  if r and r.ok and r.stdout ~= "" then return (r.stdout:gsub("%s+$", "")) end
  return cwd
end

local function open_in_vscode(ctx)
  local code = code_bin()
  if not code then error("vscode_open: VS Code's `code` command isn't installed") end
  local root = focused_root(ctx)
  local r, err = rex.exec({ code, root }, { timeout = 15 })
  if not r then error("vscode_open: " .. tostring(err)) end
  if not r.ok then error("vscode_open: " .. (r.stderr ~= "" and r.stderr or ("code exited " .. r.code))) end
  return { opened = root }
end

rex.action({
  name = "files_toggle",
  title = "Files: Repo Tree",
  description = "Show or hide the focused pane's repo tree; files open in VS Code.",
  category = "files",
  keywords = "files tree explorer sidebar vscode code git",
  run = toggle,
})

rex.action({
  name = "vscode_open",
  title = "Open Repo in VS Code",
  description = "Open the focused pane's git repo (or folder) in VS Code.",
  category = "files",
  keywords = "vscode visual studio code editor open repo folder ide",
  run = open_in_vscode,
})
