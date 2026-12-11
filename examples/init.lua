-- Add to ~/.config/rex/init.lua (the chezmoi-managed copy).
-- Assumes chezmoi puts this repo at ~/.config/rex/extensions (see chezmoiexternal.toml).
local ext = os.getenv("HOME") .. "/.config/rex/extensions"

dofile(ext .. "/statusbar/rex-statusbar.lua")
rex.bind("cmd+shift+b", "statusbar_toggle")

dofile(ext .. "/jira/rex-jira.lua")
rex.bind("cmd+shift+j", "jira_toggle")
