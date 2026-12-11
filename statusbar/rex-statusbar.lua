-- rex-statusbar: a two-line bar along the bottom of a Rex tab with the focused
-- pane's git branch/status, its GitLab MR, and Claude Code's model, context,
-- cost, state and 5h/weekly limits.
--
--   dofile(os.getenv("HOME") .. "/.config/rex/extensions/statusbar/rex-statusbar.lua")
--   rex.bind("cmd+shift+b", "statusbar_toggle")
--
-- The bar is the block labelled "rex-statusbar"; no other state is kept.

local LABEL = "rex-statusbar"
local TERMINAL = "com.superlogical.terminal.shell"
-- The bar's share of the tab until bar.js fits it to two rows.
local HEIGHT = 0.12

local here = debug.getinfo(1, "S").source:gsub("^@", ""):match("^(.*)/[^/]*$") or "."
local SCRIPT = here .. "/bar.js"

-- Rex runs the pane on the machine holding the session, which may be remote. A
-- script under $HOME is found under that machine's $HOME (chezmoi puts it at the
-- same place everywhere); the relative path goes to sh as an argument.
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

-- The tiled layer's root, so the bar spans the whole tab width.
local function root_of(window)
  for _, layer in ipairs(window.layers or {}) do
    if layer.kind == "tiled" and layer.layout then
      local node = layer.layout
      return (node.split and node.split.split_id) or node.block_id
    end
  end
  return nil
end

local function toggle(ctx)
  local view = rex.call("session.view", { session_id = ctx.session_id })
  local window, blocks = find_window(view, ctx.block_id)
  if not window then error("rex-statusbar: no window holds the focused block") end

  local closed = 0
  for _, block in ipairs(blocks) do
    if block.label == LABEL then
      rex.call("block.close", { session_id = ctx.session_id, block_id = block.block_id })
      closed = closed + 1
    end
  end
  if closed > 0 then return { closed = closed } end

  local opened = rex.call("session.new_split", {
    session_id = ctx.session_id,
    anchor_id = root_of(window) or ctx.block_id,
    direction = "vertical",
    side = "after",
    ratio = 1 - HEIGHT,
    focus = false,
    layout = { block = { flavor = TERMINAL, label = LABEL, options = { command = command(), cwd = "" } } },
  })
  return { opened = opened.block_ids and opened.block_ids[1] }
end

rex.action({
  name = "statusbar_toggle",
  title = "Status Bar: Git + Claude",
  description = "Show or hide a bottom bar with git, GitLab MR and Claude Code status for the focused pane.",
  category = "statusbar",
  keywords = "status bar git branch claude usage limits mr gitlab",
  run = toggle,
})
