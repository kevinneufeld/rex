-- rex-jira: the Jira issues assigned to you in the open sprint, in a column on
-- the right of a Rex tab. Uses the Atlassian CLI (acli) login.
--
--   dofile(os.getenv("HOME") .. "/.config/rex/extensions/jira/rex-jira.lua")
--   rex.bind("cmd+shift+j", "jira_toggle")
--
-- The panel is the block labelled "rex-jira"; no other state is kept.

local LABEL = "rex-jira"
local STATUSBAR = "rex-statusbar"
local TERMINAL = "com.superlogical.terminal.shell"
local WIDTH = 0.3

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

-- Where the panel goes: beside the whole tab, or beside everything above the
-- status bar when the tab has one, so the bar keeps the full width.
local function anchor_of(window, labels)
  for _, layer in ipairs(window.layers or {}) do
    if layer.kind == "tiled" and layer.layout then
      local node = layer.layout
      local s = node.split
      if s and s.direction == "vertical" and s.after and s.after.block_id and labels[s.after.block_id] == STATUSBAR then
        return node_id(s.before)
      end
      return node_id(node)
    end
  end
  return nil
end

local function toggle(ctx)
  local view = rex.call("session.view", { session_id = ctx.session_id })
  local window, blocks = find_window(view, ctx.block_id)
  if not window then error("rex-jira: no window holds the focused block") end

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
    side = "after",
    ratio = 1 - WIDTH,
    focus = false,
    layout = { block = { flavor = TERMINAL, label = LABEL, options = { command = command(), cwd = "" } } },
  })
  return { opened = opened.block_ids and opened.block_ids[1] }
end

rex.action({
  name = "jira_toggle",
  title = "Jira: My Sprint",
  description = "Show or hide the Jira issues assigned to you in the open sprint.",
  category = "jira",
  keywords = "jira sprint tickets issues assigned acli",
  run = toggle,
})
