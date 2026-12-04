# Board and wiki panel

A VS Code extension: "Board: Open" and "Wiki: Open" (or the status bar items) show the board and the wiki as panels; a reply on a card lands in its log with `answered: yes`.

- Build: `pnpm dlx @vscode/vsce package --no-dependencies --allow-missing-repository --skip-license` in this folder (the `.vsix` is a build output, kept out of git). Install: `code --install-extension <the .vsix> --force`, then reload the window. Uninstall the older "board-wiki" extension if it is there.
- It works on the first workspace folder that holds `studio/tools/board.py` (a project with the Studio as a submodule) or `tools/board.py` with `vscode/` (the Studio itself, whose board is `board/`).
- Locations come from the project's `studio.config.mjs`: `board` is the cards folder, or `{ cards, out, later }` (out defaults to `BOARD.md`); `wiki` is the wiki folder. Without them, the settings `studio.board`, `studio.boardOut`, `studio.later`, `studio.wiki`. The config is read once, when the window opens.
- The wiki's classes board (pages with `tier`) reads `panel` in `<wiki>/wiki.json`: `classes` (the page the Classes button opens), `emblems` (`{ classes, people }` picture folders, `<name>.webp`), `busts` (folder, `<page name>.webp`), `fonts` (weight to font file), `iconNames` (icon to label), `families` (columns: `key`, `title`, `icon`, `marks` = icons that put a page in it, `tint`), `matchOrder` (keys, which family wins), `fallback` (key). A people's drawn mark is the first `icons` entry of its page.
- `node vscode/preview.mjs --root <project> --wiki <wiki folder> --out <folder>` writes the wiki panel as one flat page with its pictures, to shoot it without VS Code (the address takes `?theme=light`, `?mode=work`, `?click=`, `?scroll=`, `?hover=` and `#<page>`).
