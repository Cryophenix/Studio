# Studio

- `tools/board.py`, `tools/card.py`: the board, built from one card file per piece of work and a `layout.json` (see `board/README.md`, `tools/README.md`). The Studio's own board is `BOARD.md`: `python3 tools/board.py --cards board --out BOARD.md`.
- `tools/wiki.py`: the wiki's gathered pages and checks (see `tools/README.md`).
- `vscode/`: the board and wiki panels for VS Code (see `vscode/README.md`).
- `tools/stats.mjs`: hours and tokens per project and kind of work, read from Claude Code transcripts (details in `tools/README.md`).
- `sample/`: a small CC0 content set (one rigged character with clips, seven props, their catalogue records) laid out like a project's content folder, so the Studio runs without a game (sources in `sample/README.md`).
