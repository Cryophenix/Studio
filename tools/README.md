# Tools

## Board and wiki

Python 3, standard library only. Run from the project root; every path is from there.

- `python3 studio/tools/board.py --cards <board folder> --out <BOARD.md> [--later <LATER.md>] [--json]`: builds the board page from the cards and the `layout.json` of the cards folder (format in `board/README.md`), prints the next free number, the answered cards and every problem (exit 1); `--later` receives the cards of the layout's `later` block; `--json` prints the board for the VS Code panel instead of writing.
- `python3 studio/tools/card.py --cards <board folder> new "<title>" --status <status> [--field key=value]... [--needs 3,4] [--body "<text>"] [--log "<text>"]` makes a card with the next free number and prints its path; `card.py --cards <board folder> log <number> "<text>"` adds a dated log line; `card.py --cards <board folder> status <number> <status> [--log "<text>"]` changes its status. Values are checked against `layout.json`.
- `python3 studio/tools/wiki.py --wiki <wiki folder> [--root <project root>]`: writes the wiki's `open.md`, `to-make.md` and each folder's `## Pages` list, prints every problem (exit 1). Optional `<wiki folder>/wiki.json`: `command` (the command named in the gathered pages), `catalogue` (asset records folder, for wanted props), `icons` (svg folder for the `icons` key), `people` (wiki folder of people pages), `tiers` (key to label, in order), `panel` (read by the VS Code panel only, see `vscode/README.md`).

## Stats

- `stats.mjs`: hours, tokens and kinds of work from Claude Code transcripts (`node tools/stats.mjs --help`); a project is the last folder of the session's working folder, without any `.claude/worktrees/...` part and compared without case, so the WSL copy, the Windows copy and worktrees count as one (`--alias name=other` merges the rest, `--project` takes the merged name); in each 15-minute stretch every folder, tool, command and agent brief goes to the first rule of `stats.kinds.json` it matches, the stretch takes the kind with the most matches, and the words of the prompt decide only when nothing matched.

## Rig

Node only, no Blender, no browser (code and formats in `rig/README.md`).

- `node tools/rigCheck.mjs <file.glb>... [--json]`: passes only when each file is on the Studio skeleton (names, tree, required bones, T-pose directions and rolls, metres, facing, feet on the ground, no transform above Hips, extras, sockets, clips); one line per fault, exit 1; a clips file without a mesh is checked the same way, without the ground.
- `node tools/rigIntake.mjs <file.glb> --out <file.glb> [--family <name>] [--height <metres>] [--keep-clips]`: any rig of a known family to a character on the Studio skeleton (mesh rebound to the T-pose); prints the family, the bones mapped, folded, dropped and kept as extras, what was inserted or turned, the height, then runs `rig check` on the result; `--height` (sole to the top of the mesh) is required for Tripo.
- `node tools/rigClips.mjs <file with clips.glb> --on <character.glb> --out <file.glb> [--family <name>]`: the clips of a source rig, once, into clips on the Studio skeleton made for that character (its rest, its leg length), written on its skeleton without the mesh; they play on any Studio character with plain glTF playback.
- `node tools/rigChains.mjs <character.glb> --spec <chains.json> --out <file.glb>`: tail, hair, coat and sleeve chains added to a character on the Studio skeleton from a short JSON (format in `rig/README.md`); the recipes stay in the game.
