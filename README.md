# Studio

The game's art pipeline and its viewers, in the browser on three.js: the catalogue of props and their models, the props page, scenes walked on foot with named cameras, the drawing features and effects, and the tools that shoot, measure and take in models without a person at the screen.

`pnpm install` once at the repository root. The tools in `tools/` print their usage with `--help`; flags are not repeated here.

## Folders

- `props/`: the props page (`/props/`): every asset in a tree of families (`nature/vegetation/tree`) with a small picture and tags, searchable, each asset alone at true scale beside a 1.7 m person and a 4 m giant. The picked asset and the search are kept in the address (`?id=<ID>&view=front`).
- `live/`: a scene of `design/scenes/` walked in first person, with its tree of cameras (see its README).
- `scene/`: the drawing engine every page shares: view, sun, sky, materials, glass, water, and the effects in `scene/fx/` (see its README).
- `render/`: every drawing feature, the drawing switches and the profiles (see its README).
- `models/`: a catalogue model loaded once, dressed in its look, drawn at its level of detail wherever it is placed; `kit.js` a fighter assembled from the kit's parts (`design/kit/`) on one Mixamo skeleton, with its body's clips and the states its motions file names.
- `bake/`: `pnpm bake`: the models' levels of detail and compressed textures into `baked/`; `bake/made/` makes the lamps and banners in code.
- `export/`: one reader and writer of still GLBs, a reader of three.js objects, and the rules of a GLB Unreal imports cleanly (see its README).
- `probe/`: geometric checks of a model run before any picture, one module each (see its README).
- `catalogue/`: the one reader of `design/catalogue/<ID>.json` and the list of every asset.
- `composed/`: props built from parts (`design/composed/<ID>.json`).
- `plants/`, `pieces/`, `crystals/`, `banners/`: plants grown in code, stone pieces made in code, crystals grown from a recipe and a seed, banners made from design files.
- `shared/`: what every page and tool uses (cameras, the shot helpers, the side panel, the note taker, seeded grids).
- `config.mjs`: the one reader of the project's `studio.config.mjs` (at the root above `studio/`): the project's own pages (`pages`, served by `pnpm dev` at `/<name>/` and listed on the start page), its dev-server pieces (`desks`, each a module whose default export makes a Vite plugin), the module that draws a scene's `terrain` grid (`terrain`, imported by the scene page as `virtual:studio-terrain`), its own checks (`verify`, shell commands run at the root by `pnpm verify`) where the posing page finds SAM 3D Body (`posing`, see `posing/README.md`) and the bench entries the rig bench, posing and motion bench pages open by default (`bench: { entry, springed }`, else the first entry).
- `rig/`: the Studio skeleton (`skeleton.json`), the maps of outside rigs (`maps/`), and the node code of `rig check`, `rig intake`, `rig clips` and `rig chains` (see its README; commands in `tools/README.md`).
- `rig-bench/`: the rig bench (`/rig-bench/?entry=<technique>/<model>#move=<move>&side=<side>`): one rigged model of `design/labs/rig-bench/` playing the kit's moves, retargeted by bone name, and measured (see its README); `/rig-bench/live/` shows every entry of a model moving side by side.
- `motion-bench/` (`/motion-bench/?key=study/keys/target.glb&try=<path>`): the motion study's answer key and any clips on the springed in-parts kit model (`bench.springed` in `studio.config.mjs`, else the first bench entry), side by side on one clock; `study/` paths read the study folder through `studio/shots/motion-study`, made by `node design/tools/motion/link-study.mjs [folder]`; repo paths under `design/kit/motions/`, `design/labs/motion-bench/` and `design/labs/moves/<name>/`; a clip inside a glb is `<path>%23<clip>`; hash `side`, `speed`, `paused&at=<s>`, `still` (travel taken out), `bare`, `room`, `centre=x,z`; query `views=three,side` shows the key from several sides; query `weapon=<kind or part>` (repeatable, e.g. `weapon=axe`, `weapon=spear&weapon=shield`) puts a kit part from `design/kit/parts/` in every cell's hand, the female part first for a kind, its offset taken from the part's kit body at rest.
- `posing/` (`/posing/?move=<name>`, hash `mark=<k>&joint=<Bone>&pose=off`): a move's video takes, its marked frames lifted to poses over the frame and corrected by dragging or turning bones, saved for the pose track; read only without the dev server (see its README and `design/labs/moves/README.md`).
- `inbox/`: the user's notes from the browser (N on the scene and props pages), written by the dev server into `inbox/` at the root of the main checkout.
- `tools/`: everything run from the terminal. Use these before writing a script of your own.
- `tools/board.py`, `tools/card.py`: the board, built from one card file per piece of work and a `layout.json` (see `board/README.md`, `tools/README.md`). The Studio's own board is `BOARD.md`: `python3 tools/board.py --cards board --out BOARD.md`.
- `tools/wiki.py`: the wiki's gathered pages and checks (see `tools/README.md`).
- `vscode/`: the board and wiki panels for VS Code (see `vscode/README.md`).
- `tools/stats.mjs`: hours and tokens per project and kind of work, read from Claude Code transcripts (details in `tools/README.md`).
- `motion/`, `tools/marks.mjs`: `node tools/marks.mjs <clips.glb> [--clip <name>] [--out <folder>] [--json]` measures each clip on the Studio skeleton (blows, wind-up, feet planted, travel, loop, holds, twos) into `<clip>.marks.json` beside the glb; format and measures in `motion/README.md`.
- `sample/`: a small CC0 content set (one rigged character with clips, seven props, their catalogue records) laid out like a project's content folder, so the Studio runs without a game (sources in `sample/README.md`).
- `GLOSSARY.md`: the agreed words.

## How to run

- Every tool runs as `node studio/bin/studio.mjs <verb> [arguments]` from anywhere in the project (`node bin/studio.mjs` inside the Studio); alone or with `help` it lists the verbs, `<verb> --help` prints the tool's flags, and `--dry-run` before the verb prints the command instead of running it.
- The project root is the nearest folder above the current one holding `studio.config.mjs`, or the Studio itself when run inside it; every tool gets it as `STUDIO_PROJECT`.
- Pages and pictures: `dev`, `look`, `shots serve`, `perf`, `same`, `prop-shot`, `prop-pictures`, `showroom`, `bake`, `verify`.
- Models: `take-download`, `intake`, `regions`, `compose`, `plants`, `pieces`, `before-after`, `props-pass`, `bench`, and the paid `picture` and `sound`.
- Materials and sounds: `pbr` (`build`, `set`, `tint`, `audit`) and `audio` (`search`, `music`, `voice`, `add`, `edit`, `keep`, `process`, `loop`, `synth`, `check`), each sub-verb in `tools/README.md`; their code in `intake/pbr/` and `intake/audio/`.
- Board and wiki: `board`, `card`, `wiki`, their folders from `board` (a folder, or `{ cards, out, later }`, default `board` and `BOARD.md`) and `wiki` in `studio.config.mjs`.
- Agents: `worktree-ready`, `merge-agent`, `claude sync [--check]`, `stats`.
- `update`: in a project, moves `studio/` to the newest pushed Studio main, installs, syncs the Claude copies if the project has them, verifies, and commits the new pointer; on a failure it puts everything back.
- `export code <Studio paths>... --to <folder>`: copies Studio code and every file it imports into the game, which then owns it; `--check` reports drift.
- Bake and export: `bake prop` (a generated model to a light game-ready GLB), `export ue` (GLBs or a project's builder module to GLBs Unreal imports cleanly), `probe floating` (parts touching nothing), each in `tools/README.md`.
- `rig`, `marks`: names kept for tools not built yet.

## Commands (from `studio/`)

- `pnpm dev`: the start page and every page with live reload, for people; it bakes by itself at start and when a catalogue, region, composed or model file changes. Tools never use it.
- `pnpm bake [-- --force]`: every model's levels of detail into `baked/` (not committed), and every model texture compressed for the graphics card (KTX2: about 2 minutes on 4 cores the first time, kept afterwards).
- `pnpm verify`: checks every import of the studio and of the project's pages resolves, bakes, then runs the project's own checks (`verify` in `studio.config.mjs`); last line `verify: ok` or what failed.
- A fresh checkout (a cloud session) has nothing baked: run `pnpm verify` before the first shot there, else the models draw as delivered, a game shot stalls on its play steps and the triangle counts read several times too high.
- `pnpm showroom`: rewrites `design/scenes/showroom.json`, every modelled prop laid out by family.
- `pnpm look -- <view>...`: one labelled contact sheet of a scene or any page, in `shots/`; also saves cameras (`--save`), prints the tree of cameras (`--tree`) and shows the shot queue.
- `pnpm look -- "game:<query>"`: shoots the game page with its address (`screen=`, `save=none`, `play=`), interface shown.
- `pnpm sound [-- <id>...]`: makes the cues of `design/sound/cues.json` that have no file yet through ElevenLabs.
- `pnpm look -- --asset <ID>`: where an asset stands in the scenes and the notes about it that wait in the inbox, then copies shot close and in their setting.
- `pnpm perf -- <view>...`: per profile the bytes fetched and the time to a first picture, then the cost per step and per feature, in `shots/perf-<name>.json`; each feature's latest cost in `shots/costs.json`.
- `pnpm prop-shot -- <ID>...`: a contact sheet of assets from the props page, with their sizes and warnings.
- `pnpm prop-pictures [-- <ID>... | --all]`: the props page's small pictures, into `props/pictures/` (not committed); the page's "Make missing pictures" button runs it.
- `pnpm picture -- <name> "<prompt>"`: the backup when Tripo refuses a picture: one picture through OpenRouter into `design/gpt/<folder>/`, with references (`--ref`), its shape and its cost logged in `design/gpt/log.json`; a refusal prints the model's own words.
- `pnpm same -- a.png b.png`: compares two pictures; exit 1 when they differ.
- `pnpm bench -- <technique>/<model>... | --all | --table | --compare <model> | --why <technique>/<model>...`: a rig bench entry shot in five moves from three sides into `design/labs/rig-bench/sheets/`, its measures into `results/`, and `RESULTS.md` rewritten. `--why` shoots nothing: it prints, for each move, which bones hold the stretched surface and what is under the floor.
- `pnpm inbox`: every note the user sent from the browser, with its picture, where it was taken and what its marks point at; `pnpm inbox -- done <id>...` removes the ones dealt with.
- `pnpm take-download -- <ID> --kind image|model`: takes a downloaded file out of Downloads for the intake.
- `pnpm intake -- <ID> <file>`: a Tripo model into `design/assets/`, lightened and fitted to its box; main checkout only. `pnpm intake -- <ID> [--triangles <n>]` rebuilds the light model from `design/assets/source/`.
- `pnpm regions -- <ID>...`: cuts a shape-only model into parts and gives each a shared material, into `design/regions/<ID>.json`, and draws `shots/regions-<ID>.png`; the same command corrects a cut (`--name`, `--merge`, `--split`, `--undo`, `--show`).
- `pnpm before-after -- <pass> --before <ID>...`, then `--after <ID> --note "<words>"`: each model shot before and after a round of work, into one page `shots/before-after-<pass>.html` the user judges in one go.
- `pnpm compose -- [<ID>...]`: builds props made from parts and writes their catalogue `model`.
- `pnpm plants -- [<ID>...]`, `pnpm pieces -- [<ID>...]`: grows plants, makes stone pieces, then runs the intake.
- `pnpm props-pass -- inventory | open <n> <ids...> | close <n> | status`: the review pass over every prop, in `design/labs/props-pass/`.
- `pnpm worktree-ready [ref] [--verify]`: brings an agent worktree up to a ref; run again after every merge.
- `pnpm merge-agent -- <branch>`: merges an agent's branch without committing and verifies.
- `pnpm shots:serve`: the shot service; `-- --stop` stops it.

## What the code does not tell
- A page takes a stylesheet from outside `studio/` (the game's `tokens.css`) by importing it in its script, never by a link in its html: the dev server's root is `studio/` and the shot service's is the repository, so a link works in one and is silently missing in the other.
- A project page (`pages` in `studio.config.mjs`) is at `/<name>/` in `pnpm dev`, and shot by its real path from the repository: `pnpm look -- "page:../<folder>/"`.
- A scene with a `terrain` grid is drawn on the scene page by the project's terrain module (`loadDiorama(scene, { invalidate })` and `showMapLayers(diorama, address)`); its format is that module's (Placeholder: `design/labs/diorama/README.md`).
- A scene file is `{ format: "scene/1", name, note, ground: { box }, areas: [{ name, box }], props: [{ asset, at: [x, y], level?, turn? }], paths? }`: plan metres, x east and y south, `turn` in degrees, `level` the height of the prop's foot.
- Plan (x, y, level) is three.js (x, level, y).
- Cameras live in `design/views/<scene>.json` (`world.json` for cameras saved with `--scene` at the root): `{ name, under, at: [x, y], z, yaw, pitch, note }`, `z` the eye's height, `under` an area or a group of the scene; a camera's path is scene/under/name. A scene or area with no camera of its own gets an aerial stand-in camera. Every camera has a `note`, one plain line of what it shows.
- The third number of a look address is the feet level; the eye stands 1.7 m above it.
- Only the orchestrator starts the shot service: the first `look`, `perf` or `prop-shot` in the main checkout does. A worktree never starts it, except a private one on its own port (`SHOT_SERVICE_PORT`).
- The shot service runs headless Chrome (`/usr/bin/google-chrome`) through playwright-core; pages say they are ready through `window.drawnFrames` (complete frames only) or `window.propsReady`, never a time budget.
- `SHOT_GL=card` runs the shot service on the graphics card; `SHOT_GL=software` draws in software (SwiftShader), slower but the same picture on every machine; `SHOT_VSYNC=off` draws as fast as it can.
- `perf` times compare only between runs on the same machine; counts hold anywhere.
- A shot depends only on its address, so `pnpm same --within 0` is the test for "unchanged". Shoot reference pictures before touching code.
- The shot service freezes the water, so a fault that needs a page redrawing every frame (water flowing, walking) shows only in a real browser.
- `picture` reads `OPENROUTER_API_KEY` from the `.env` at the root (gitignored); OpenAI's model costs about 0.13 $ a picture and gives 1280x720 at 16:9. Tripo's image tab refuses some prompts OpenAI accepts (maps of raised square tiles) and says nothing about why.
- `take-download` reads `--from`, else `DOWNLOADS`, else `~/Downloads`; under WSL with a Windows browser, set `DOWNLOADS` to the Windows user's downloads folder as WSL sees it.
- Heavy models are always written to the main checkout; light models and catalogue files are written where the intake runs.
- A note's picture is the drawn view only, not the interface; its marks are found by a ray from the camera through the centre of each red mark. A note opens with Crop on: the first drag keeps that part of the view, then drags mark.
- Vite rewrites `new URL('<literal>', import.meta.url)` as a bundled asset; a URL to a server route or a generated file is built from `const HERE = import.meta.url` so Vite leaves it alone. A template `new URL` with `${}` makes Vite request every file the pattern matches.
- Side panels hold only what is acted on (controls, lists, results), each retractable; explanations are tooltips.
- A command's flags are one table in its own file, passed to `tools/cli.mjs`: a new flag is one line there, and `--help` prints them.
- Loading work runs as generators: `drain` runs them at once in Node, `inSlices` hands back to the browser every 12 ms (`shared/slices.js`).
- Concept pictures under `design/gpt/` are webp (Tripo's own format) or PNG; tools read either with `readPicture` (`tools/lighten.mjs`), which decodes webp in headless Chrome.
- A region file's model axes run 0 to 1 across the model: x left to right, y bottom to top, z back to front.
- Region `glass` is see-through; `flame` glows and casts no shadow; `wax` glows faintly.
- Gold leaf reads warm painted colours as gilt; an asset written `"gilt": false` is wood, fur or cloth and keeps its paint.
- People and animals (families `people`, `nature/animal`) keep their painted Tripo texture and have no region file.
- If an intake comes in sideways, set `model.turn` in the catalogue and run the intake again.
- Lamps and banners are made in code (`bake/made/`), never a catalogue model: their catalogue status is `made`, and the bake builds each one's default piece under the asset's id.
- A composed prop keeps the `front` of the model it replaces. Composed kinds: block, lathe, fluted, sweep, tube, cushion, plate, drape, drawer, hinge, knob, stud, model, globe, stave, rope, row, canopy, valance; any part takes `around`, `scale`, `prints`; materials may carry `finish` (`satin`, `damask`, `velvet`, `leaf`, `weave`).
- `box_clipped` and `groundcover` are drawn by `design/tools/drawn_foliage.py`; `python design/tools/atlases/<name>.py` paints a plant atlas (regrow the plants after repainting one).
- The `fx/*.json` costs were measured in the earlier Frost Hold project, on its baked places; nothing here has re-measured them yet.
- A hub scene carries `spots: [{ id, at: [x, y], faces }]`, where people stand: plan metres, `faces` in degrees, 0 north, 90 east.
- A catalogue `"look": "painted"`, like people and animals, is drawn with its own texture: no region file, no surface effect.
- The game's dev server answers the studio's `api/props/` routes through the studio's `propsDesk` plugin.
- Under WSL the shot service draws in software whatever `SHOT_GL` says (a frame of a diorama takes 0.5 to 2 s there): its frame times mean nothing, only its counts; read frame time in a real browser with `?stats=1` and the window in front (a covered or locked window is throttled to one frame a second).
- `?stats=1` shows the time between frames, held at the screen's pace; the graphics card's own time per frame needs a WebGL timer query (`EXT_disjoint_timer_query_webgl2`) on the page's canvas.
- A shot service left running from an older checkout answers with old code: `pnpm shots:serve -- --stop`, then any `look` starts a fresh one.
