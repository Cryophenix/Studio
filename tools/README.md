# Tools

## Board and wiki

Python 3, standard library only. Run from the project root; every path is from there.

- `python3 studio/tools/board.py --cards <board folder> --out <BOARD.md> [--later <LATER.md>] [--json]`: builds the board page from the cards and the `layout.json` of the cards folder (format in `board/README.md`), prints the next free number, the answered cards and every problem (exit 1); `--later` receives the cards of the layout's `later` block; `--json` prints the board for the VS Code panel instead of writing.
- `python3 studio/tools/card.py --cards <board folder> new "<title>" --status <status> [--field key=value]... [--needs 3,4] [--body "<text>"] [--log "<text>"]` makes a card with the next free number and prints its path; `card.py --cards <board folder> log <number> "<text>"` adds a dated log line; `card.py --cards <board folder> status <number> <status> [--log "<text>"]` changes its status. Values are checked against `layout.json`.
- `python3 studio/tools/wiki.py --wiki <wiki folder> [--root <project root>]`: writes the wiki's `open.md`, `to-make.md` and each folder's `## Pages` list, prints every problem (exit 1). Optional `<wiki folder>/wiki.json`: `command` (the command named in the gathered pages), `catalogue` (asset records folder, for wanted props), `icons` (svg folder for the `icons` key), `people` (wiki folder of people pages), `tiers` (key to label, in order), `panel` (read by the VS Code panel only, see `vscode/README.md`).

## Stats

- `stats.mjs`: hours, tokens and kinds of work from Claude Code transcripts (`node tools/stats.mjs --help`); a project is the last folder of the session's working folder, without any `.claude/worktrees/...` part and compared without case, so the WSL copy, the Windows copy and worktrees count as one (`--alias name=other` merges the rest, `--project` takes the merged name); in each 15-minute stretch every folder, tool, command and agent brief goes to the first rule of `stats.kinds.json` it matches, the stretch takes the kind with the most matches, and the words of the prompt decide only when nothing matched.
