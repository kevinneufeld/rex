# rex

Extensions for [Rex](https://www.superlogical.com/rex), the terminal multiplexer.

| Extension | Key | What |
| --- | --- | --- |
| [statusbar](statusbar/) | `cmd+shift+b` | Two-line bar along the bottom of a tab: git repo, branch, ahead/behind, staged/modified/untracked, GitLab MR + pipeline; Claude Code model, state, context %, cost, 5h and weekly limits |
| [jira](jira/) | `cmd+shift+j` | Right-hand panel: Jira issues assigned to you in the open sprint, grouped by status |
| [files](files/) | `cmd+shift+e` | Left-hand panel: the focused pane's repo tree, coloured by git status; files open in VS Code (your extensions, LSP, etc.) |
| [files](files/) | `cmd+shift+o` | Open the focused pane's git repo (or folder) in VS Code |
| [claude](claude/) | — | Claude Code statusline wrapper + hook feeding the bar, and reporting agent state to Rex (OSC 7501) |

```
 rex ⎇ feat/statusbar ↑1 │ +1 ~2 │ !7 open ✓ success
 ✻ Opus 5.5 ● working │ ctx 42% │ $1.23 │ 5h ██░░░░ 34% 2h10 │ wk █████░ 81% 3d0h
```

## How it works

Rex has no status-bar, plugin or web-view API (panes are terminals only, so VS Code itself can't be embedded); its config is Lua 5.1 (`init.lua`). Each extension is:

- a `rex-*.lua` file that registers an action (`rex.action`). The action toggles a pane labelled `rex-statusbar` / `rex-jira` / `rex-files` via `session.new_split` / `block.close`. The label is the only state.
- a Node script (no npm deps) running in that pane. It talks to Rex with `rex api call`, using `REX_BLOCK`.

The bar polls every 2s. It follows the tab's focused pane and uses its folder (`block.method process` → `foreground.cwd`).

Claude data: Claude Code pipes statusline JSON (model, `context_window`, `cost`, `rate_limits`) to `claude/statusline.sh`. The script saves it to `~/.cache/rex-statusbar/claude/<REX_BLOCK>.json` and `latest.json`, then passes it to your existing statusline command. `claude/hook.sh` writes the agent state (working / needs you / done) to `<REX_BLOCK>.state`. It also emits [OSC 7501](https://www.superlogical.com/rex/docs/build/program-status), so Rex shows it natively in tab headers and the session picker, like Orca's agent indicators.

## Requirements

- Rex (API revision ≥ 8), Node ≥ 18, git
- `glab` authenticated (MR + pipeline, GitLab remotes only; cached 60s per branch)
- VS Code's `code` CLI (Command Palette → "Shell Command: Install 'code' command in PATH") for files / Open in VS Code
- `acli` authenticated (`acli jira auth login`). No Jira token is read or stored by this code.

## Install (chezmoi)

1. Pull this repo into `~/.config/rex/extensions`: copy [`examples/chezmoiexternal.toml`](examples/chezmoiexternal.toml) into your chezmoi source's `.chezmoiexternal.toml`. It is pinned to a tag.
2. Add [`examples/init.lua`](examples/init.lua) to your chezmoi-managed `~/.config/rex/init.lua`.
3. Merge [`claude/settings.example.json`](claude/settings.example.json) into your chezmoi-managed `~/.config/claude/settings.json`. It wraps `statusLine` (chaining to your current `wt list statusline --format=claude-code`) and adds the hooks.
4. `chezmoi apply && rex config check && rex config reload`

Also in the command palette: **Status Bar: Git + Claude**, **Jira: My Sprint**, **Files: Repo Tree**, **Open Repo in VS Code**; or `rex do statusbar_toggle` / `jira_toggle` / `files_toggle` / `vscode_open`.

## Keys

| Pane | Keys |
| --- | --- |
| statusbar | `o` / click: open the MR · `r` refresh · `q` close |
| files | `j`/`k`/arrows/wheel move · `l`/`⏎`/click open in VS Code (folder: expand) · `h` collapse/parent · `O` open repo in VS Code · `c` changed files only · `/` find (esc clears) · `y` copy path · `r` reload · `q` close |
| jira | `j`/`k`/arrows/wheel move · `⏎`/`o`/click open in browser (`rex open`) · `y` copy key (OSC 52) · `r` refresh (auto every 5 min) · `q` close |

## Configuration

| Variable | Default |
| --- | --- |
| `REX_JIRA_JQL` | `assignee = currentUser() AND sprint in openSprints() ORDER BY statusCategory ASC, priority DESC, updated DESC` |
| `REX_JIRA_SITE` | from `acli jira auth status` |
| `REX_STATUSBAR_CACHE` | `${XDG_CACHE_HOME:-~/.cache}/rex-statusbar` |
| `REX_CODE_BIN` | `code` on `PATH`, else `/usr/local/bin`, `/opt/homebrew/bin`, then inside `Visual Studio Code.app` |
| `REX_BIN` | `rex` on `PATH`, else the one inside `Rex.app` |

## What it runs

- statusbar: `rex api call`, `git status/rev-parse/remote`, `glab mr view <branch> -F json`, `rex open <mr url>`. It reads the Claude cache files.
- files: `rex api call`, `git rev-parse/ls-files/status`, `code <repo> --goto <file>`. Outside a repo it walks the folder 4 levels deep, skipping `node_modules`, `.git`, `.terraform`, `.venv`.
- vscode_open (Lua, on the Mac): `git rev-parse --show-toplevel`, `code <repo>`.
- jira: `acli jira workitem search --json`, `acli jira auth status`, `rex open <issue url>`.
- claude: writes only under the cache dir; writes OSC 7501 to `/dev/tty`.

## Development

```sh
node --test test/
REX_CONFIG=$PWD/examples/init.lua rex config check   # after adjusting the ext path
```
