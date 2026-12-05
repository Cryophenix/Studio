# Studio

An art pipeline and its viewers, in the browser on three.js: the catalogue of props and their models, the props page, scenes walked on foot with named cameras, the drawing features and effects, and the tools that shoot, measure and take in models without a person at the screen. A project holds it as a git submodule at `studio/` and tells it where its content is through `studio.config.mjs`; run alone, the Studio works on its own `sample/`.

`pnpm install` once in the Studio folder (`pnpm --dir studio install` from a project): the Studio has its own lockfile and its own three.js, and is never a member of the project's pnpm workspace. The tools print their usage with `--help`; flags are not repeated here.

## Project config

`studio.config.mjs` at the project's root, read only by `config.mjs` (`projectPaths()` gives every absolute path; no other file builds a project path). Every key is optional; paths are from the project's root.

- `content` (default `content`): the content folder, holding `catalogue/`, `assets/`, `regions/`, `scenes/`, `views/`, `materials/`, `composed/`, `plants/`, `kit/`, `graphs/` (motion graphs), `labs/` (look labs), and `lod.json`: `{ "overrides": [{ "ids"?, "families"?, "onScreen"?, "make"? }] }`, the project's level-of-detail rules per asset id or family glob, applied after `bake/lod.json`'s.
- `out` (default `.studio`): every generated file: `baked/`, `shots/`, `pictures/` (the props page's small pictures). Never committed.
- `board` (a folder, or `{ cards, out, later }`, default `board` and `BOARD.md`), `wiki`, `inbox`: the board, the wiki, the notes from the browser (written in the main checkout).
- `pages`: the project's own pages, `name: { folder, group?, title?, note?, interface?, notes? }`, or `name: { link, group, title, note }` for a start page entry that opens an address (from the project's root). A page with a title is listed on the start page; `interface: true` keeps its interface on in a `look` sheet; `notes: false` keeps the note tool off its pages, for a page whose keyboard is taken.
- `desks`: dev-server pieces, each a module whose default export makes a Vite plugin.
- `terrain`: the module that draws a scene's `terrain` grid, imported by the scene page as `virtual:studio-terrain`.
- `props`: the prop source, a module that builds props in code, imported by the pages as `virtual:studio-props` and by the tools in Node (its contract in `catalogue/README.md`).
- `effects`, `features`, `profiles`: folders of the project's own effects (`<id>.js` and `<id>.json` in the effects contract of `lab/README.md`, data in `<id>/`), feature notes (`<id>.json`, like `render/features/`) and profiles (`<name>.json`, like `render/profiles/`), joined to the Studio's in the one registry for every page and tool; one with the id or name of a Studio one is refused unless its json says `"override": true`, and then drawn instead of the Studio's. `studio fx list` lists them all.
- `makers`: a folder of the project's maker modules, run by `bake` beside `bake/made/` for the catalogue records of status `made` that name them (contract in `catalogue/README.md`).
- `verify`: shell commands run at the project's root by `verify`.
- `never`: page files no tool opens (`look` and the shot service refuse them).
- `tripo`: `{ pbr, maxCredits, floor }` for the model intake.
- `bench`: `{ entry, springed, folder, clips }`: the entries the rig bench, posing and motion bench open by default, the rig bench's folder (entries, rigged models, results, `models.json`, videos), and the globs of extra clips the motion bench lists.
- `posing`: `{ sam, python, lock, threads, moves, tools }`: where the posing page finds SAM 3D Body, the moves folder, and the folder of the motion tools it runs (`sam3d/lift.py`, `joints-to-clip.mjs`, `kimodo/poses.mjs`, `program/pose-track.mjs`).

`verify` refuses unknown keys and named folders that do not exist.

## Folders

- `props/`: the props page (`/studio/props/`): every asset in a tree of families (`nature/vegetation/tree`) with a small picture and tags, searchable and filtered by family and tag chips (`?tag=`), each asset alone at true scale beside a 1.7 m person and a 4 m giant. The picked asset and the search are kept in the address (`?id=<ID>&view=front`); `?node=<path>` lists only the assets placed in that place and the places under it.
- On the props page a seeded asset has a seed field and Reroll (`?seed=`), and Variations shows that seed and the eight after it (`?grid=1`); Proposal shows the current asset and its proposal side by side (`?proposal=0` hides it); Own is the view the asset suggests (`?view=own`); Comments sends a note about the asset with its picture, seed and camera to the inbox and lists the earlier ones, Open reopening each exact view; Parts and variant swaps and recolours parts of a model and saves a variant record.
- `live/`: a scene of the content's `scenes/`, or one place of it, walked in first person, with its tree of places and cameras (see its README).
- `scene/`: the drawing engine every page shares: view, sun, sky, materials, glass, water, the effects in `scene/fx/`, and the scene files' format and node loader (see its README).
- `lab/`: the look labs: `studio lab new|list` makes and lists isolated lab folders in the content's `labs/` (a brief, the effects contract, an example effect), the page `/studio/lab/?lab=<name>` runs one effect of a lab on a small test scene with sliders, A/B and kept sets; the effects contract, written once, is in its README.
- `render/`: every drawing feature, the drawing switches and the profiles (see its README).
- `models/`: a catalogue model loaded once, dressed in its look, drawn at its level of detail wherever it is placed; `kit.js` a fighter assembled from the content's `kit/` parts on the Studio skeleton, with its body's clips and the states its motions file names; the caller hands it those files (`kitFiles`), so a game can export it and pass its own.
- `bake/`: the models' levels of detail and compressed textures into `<out>/baked/`; `bake/made/` makes the lamps and banners in code; `makers.mjs` finds a record's maker there or in the project's `makers` folder.
- `export/`: one reader and writer of still GLBs, a reader of three.js objects, and the rules of a GLB Unreal imports cleanly (see its README).
- `probe/`: geometric checks of a model run before any picture, one module each (see its README).
- `catalogue/`: the one reader of `catalogue/<ID>.json`, the prop source's reader (`source.js` in a page, `source.mjs` in Node) and the list of every asset (fields, files and the prop source in its README).
- `composed/`: props built from parts (`composed/<ID>.json`).
- `plants/`, `pieces/`, `crystals/`, `banners/`: plants grown in code, stone pieces made in code, crystals grown from a recipe and a seed, banners made from design files.
- `shared/`: what every page and tool uses (cameras, the shot helpers, the side panel, seeded grids, `project.js` for addresses in the project).
- `config.mjs`: the project root, the project config and every path from it, the virtual modules pages import (`virtual:studio-files/`, `-urls/`, `-lazy/` with a glob from a place: `{content}`, `{bench}`, `{moves}`, or `{clips}`; `virtual:studio-places`, `-pages`, `-bench`, `-terrain`, `-props`) and the Vite plugins that serve the project.
- `vite.mjs`: the dev server, rooted at the project: Studio pages under `/studio/`, project pages at their own path and at `/<name>/`, one three.js (the Studio's).
- `rig-bench/`: the rig bench (`/studio/rig-bench/?entry=<technique>/<model>#move=<move>&side=<side>`): one rigged model of the bench folder, on the Studio skeleton, playing the kit's moves, and measured (see its README); `/studio/rig-bench/live/` shows every entry of a model moving side by side.
- `motion-bench/` (`/studio/motion-bench/?key=study/keys/target.glb&try=<path>`): the motion study's answer key and any clips on the springed in-parts kit model (`bench.springed`, else the first bench entry), side by side on one clock; `study/` paths read the study folder linked at `<out>/shots/motion-study`; other paths are from the project's root: the content's `kit/motions/` and the `bench.clips` globs; a clip inside a glb is `<path>%23<clip>`; hash `side`, `speed`, `paused&at=<s>`, `still` (travel taken out), `bare`, `room`, `centre=x,z`; query `views=three,side` shows the key from several sides; query `weapon=<kind or part>` (repeatable, e.g. `weapon=axe`, `weapon=spear&weapon=shield`) puts a kit part in every cell's hand, the female part first for a kind, its offset taken from the part's kit body at rest.
- `model-lab/` (`/studio/model-lab/?file=<path from the project root>`, hash `clip`, `second`, `mode=after|side`, `blend`, `part`, `on=<socket>`, `paused&at=<s>`, `speed`, `loop=off`, `names`, `skeleton=off`, `mesh=off`, `travel=on`): any glb of the content, or one dropped on the page: its `rig report` (asked from the dev server's `/api/model-lab/`, else read from `<out>/model-lab/` where `rig report --save` writes it), the skeleton over the mesh (body bones blue, extra bones orange, sockets and helper nodes green and purple, names on demand), the clips with play, scrub, speed, loop and their marks on the timeline, a second clip after the first through a fade or side by side with their `clips distance`, and a part hung on a socket playing its clips of the same names with the body (see its README).
- `posing/` (`/studio/posing/?move=<name>`, hash `mark=<k>&joint=<Bone>&pose=off`): a move's video takes, its marked frames lifted to poses over the frame and corrected by dragging or turning bones, saved for the pose track; read only without the dev server (see its README).
- `feedback/`: the note tool (N on any page `dev` serves: a picture of the view, cropped, red marks, words) and the inbox it writes into the project's inbox folder in the main checkout (see its README).
- `rig/`: the Studio skeleton (`skeleton.json`), the maps of outside rigs (`maps/`), and the node code of `rig check`, `rig intake`, `rig clips`, `rig chains` and the family fit of `rig report` (see its README; commands in `tools/README.md`).
- `tools/`: everything run from the terminal. Use these before writing a script of your own.
- `tools/board.py`, `tools/card.py`: the board, built from one card file per piece of work and a `layout.json` (see `claude/board.md`, `tools/README.md`). The Studio's own board is `BOARD.md`: `node bin/studio.mjs board`.
- `tools/wiki.py`: the wiki's gathered pages and checks (see `tools/README.md`).
- `vscode/`: the board and wiki panels for VS Code (see `vscode/README.md`).
- `tools/stats.mjs`: hours and tokens per project and kind of work, read from Claude Code transcripts (details in `tools/README.md`).
- `sample/`: a small CC0 content set (one rigged character with clips and a motion graph of them, eight props, a prop source of two kinds built from boxes and cylinders, one seeded and one moving, a maker of a signpost from boxes with a variant, one project effect and one profile, their catalogue records, the yard scene, three levels deep with a `sees` link, a sub-file and a place open to the outside, and its cameras) laid out like a project's content folder: the Studio's own `studio.config.mjs` names it, so the Studio runs without a game (sources in `sample/README.md`).
- `motion/`: what the Studio measures on clips (formats and measures in `motion/README.md`): `studio marks <clips.glb>` each clip's blows, wind-up, feet planted, travel, loop, holds and twos into `<clip>.marks.json`; `studio clips list|distance|merge|teardown` an index of clips, which clip can follow which, clips merged onto one character, the timing figures of one clip; `studio motion audit <sequence.json>` a sequence of clips played through its blends, failing on a pop; `studio motion graph check|case` a graph of states (`studio-graph/1`) checked, and its cases as sequences; the page `motion/graph/` (`/studio/motion/graph/?graph=<name>&case=<case>`) draws and edits the graph, plays a path through it with its blends and retimes it on a timeline.
- `GLOSSARY.md`: the agreed words.

## How to run

- Every tool runs as `node studio/bin/studio.mjs <verb> [arguments]` from anywhere in the project (`node bin/studio.mjs` inside the Studio); alone or with `help` it lists the verbs, `<verb> --help` prints the tool's flags, and `--dry-run` before the verb prints the command instead of running it.
- The project root is `STUDIO_PROJECT` when set (the command line sets it), else the nearest folder above the current one holding `studio.config.mjs`; inside the Studio that is the Studio itself, working on `sample/`.
- Pages and pictures: `dev`, `look`, `shots serve`, `perf`, `same`, `prop-shot`, `prop-pictures`, `showroom`, `scene`, `bake`, `verify`.
- Models: `take-download`, `intake`, `regions`, `compose`, `plants`, `pieces`, `before-after`, `props-pass`, `bench`, and the paid `picture`.
- Board and wiki: `board`, `card`, `wiki`, their folders from `board` and `wiki` in `studio.config.mjs`.
- Materials and sounds: `pbr` (`build`, `set`, `tint`, `audit`) and `audio` (`search`, `music`, `voice`, `effects`, `add`, `edit`, `keep`, `process`, `loop`, `synth`, `check`), each sub-verb in `tools/README.md`; their code in `intake/pbr/` and `intake/audio/`, the paid services every tool calls in `intake/services.mjs`.
- Agents: `worktree-ready`, `merge-agent`, `claude sync [--check]`, `stats`, `lab new|list`.
- Rendering: `fx list`: every feature, effect and profile, the Studio's and the project's, with its file, and the problems of their notes (exit 1 on one); `verify`'s config step fails on the same problems.
- `update`: in a project, moves `studio/` to the newest pushed Studio main, installs, syncs the Claude copies if the project has them, verifies, and commits the new pointer; on a failure it puts everything back.
- `export code <Studio paths>... --to <folder>`: copies Studio code and every file it imports into the game, which then owns it, with the declaration file beside a module (`pace.d.ts` beside `pace.js`) when there is one; `--check` reports drift.
- Bake and export: `bake prop` (a generated model to a light game-ready GLB), `export ue` (GLBs or a project's builder module to GLBs Unreal imports cleanly), `probe floating` (parts touching nothing, in a model or a node's props), each in `tools/README.md`.
- `rig check|intake|clips|chains|report`, `marks`, `clips`, `motion audit`: the skeleton and motion tools (`tools/README.md`).

## Verbs

- `dev`: the start page (`/studio/`, or `/` when the Studio runs alone) listing Studio pages, the project's titled pages and the scenes, every page with live reload, for people; it bakes by itself at start and when a catalogue, region, composed or model file changes. Tools never use it.
- `bake [<node path>...] [--force]`: every model's levels of detail into `<out>/baked/`, and every model texture compressed for the graphics card (KTX2: about 2 minutes on 4 cores the first time, kept afterwards; a WebP texture stays WebP, since Node has no WebP decoder to feed the KTX2 encoder); with node paths, also one merged GLB per place and the tree file into `<out>/nodes/`, for a game that loads by node or ignores the tree.
- `scene convert <scene file>...`: a `scene/1` file and its cameras into `scene/2`, once; `scene check`: every scene, its sub-files and its cameras (parents, ids, boxes, `sees`, cameras' places, assets' records); `scene load <path>...`: what the node loader reads and builds for a node path, without a page.
- `verify`: checks the project config, the Claude copies (`claude sync --check`, when the project's `.claude/` holds the synced hook), that every import of the Studio and of the project's pages resolves, the scenes (`scene check`), bakes, then runs the project's own checks; last line `verify: ok` or what failed.
- A fresh checkout (a cloud session) has nothing baked: run `verify` before the first shot there, else the models draw as delivered, a game shot stalls on its play steps and the triangle counts read several times too high.
- `showroom`: rewrites the content's `scenes/showroom.json`, every modelled prop laid out by family; fields it does not lay out (`sees`, `note` of an area) stay on the nodes of the same path.
- `props list [--tag <word>] | proposals | accept <ID> | drop <ID> | variant <NEW_ID> --of <ID> [--swap <part>=<ID>/<part>] [--colour <part>=#rrggbb]`: the props page's assets by family or tag, the proposals and their settling, a variant record written as the page's Save variant writes it.
- `look <view>...`: one labelled contact sheet of a scene or any page, in `<out>/shots/`; `--isolate` loads only each camera's place (`?node=`); also saves cameras (`--save`), prints the tree of places and cameras (`--tree`) and shows the shot queue. `page:<path>` takes a project page's name (`page:arena/`), a Studio page's folder (`page:props/`) or a path from the project's root.
- `look --asset <ID>`: where an asset stands in the scenes and the notes about it that wait in the inbox, then copies shot close and in their setting.
- `perf <view>... [--isolate] [--batch]`: per profile the bytes fetched and the time to a first picture, then the cost per step and per feature, in `<out>/shots/perf-<name>.json`; each feature's latest cost in `<out>/shots/costs.json`.
- `prop-shot <ID>... | --in <node path>`: a contact sheet of assets from the props page, with their sizes and warnings; `--seed <n>` and `--grid` shoot a seeded asset's seed and its 3 by 3 seed grid, `--view own` the asset's own view.
- `prop-pictures [<ID>... | --all]`: the props page's small pictures, into `<out>/pictures/`; the page's "Make missing pictures" button runs it.
- `picture <name> "<prompt>"`: the backup when Tripo refuses a picture: one picture through OpenRouter into the content's `gpt/<folder>/`, with references (`--ref`), its shape and its cost logged in `gpt/log.json`; a refusal prints the model's own words.
- `same a.png b.png`: compares two pictures; exit 1 when they differ.
- `bench <technique>/<model>... | --all | --table | --compare <model> | --why <technique>/<model>...`: a rig bench entry shot in five moves from three sides into the bench folder's `sheets/`, its measures into `results/`, and `RESULTS.md` rewritten. `--why` shoots nothing: it prints, for each move, which bones hold the stretched surface and what is under the floor.
- `inbox`: every note the user sent from the browser, with its picture, where it was taken, what its marks point at, its address and the `look` command that shoots the same view; `inbox done <id>...` removes the ones dealt with (a note about an asset moves to `<inbox>/done/`, which keeps its history); `inbox about <ID>` every comment about one asset, waiting and dealt with.
- `take-download <ID> --kind image|model`: takes a downloaded file out of Downloads for the intake.
- `intake <ID> <file>`: a Tripo model into the content's `assets/`, lightened and fitted to its box; main checkout only. `intake <ID> [--triangles <n>]` rebuilds the light model from `assets/source/`.
- `regions <ID>...`: cuts a shape-only model into parts and gives each a shared material, into the content's `regions/<ID>.json`, and draws `<out>/shots/regions-<ID>.png`; the same command corrects a cut (`--name`, `--merge`, `--split`, `--undo`, `--show`); `regions --batch <file> [--dry-run]` runs a file of these operations, one a line, for one or many models, stopping at the first that fails, and prints the command that draws the check sheets. The model is cut as its nodes place it; the print that ties a regions file to its model is taken from the meshes before that, so a file cut before node transforms were applied still matches (`--again` cuts it standing).
- `before-after <pass> --before <ID>...`, then `--after <ID> --note "<words>"`: each model shot before and after a round of work, into one page `<out>/shots/before-after-<pass>.html` the user judges in one go.
- `compose [<ID>...]`: builds props made from parts and writes their catalogue `model`.
- `plants [<ID>...]`, `pieces [<ID>...]`: grows plants, makes stone pieces, then runs the intake.
- `props-pass inventory | open <n> <ids...> | close <n> | status`: the review pass over every prop, in the content's `props-pass/`.
- `worktree-ready [ref] [--verify]`: brings any git worktree of the project (under `.claude/worktrees/` or a folder beside the checkout) up to a ref: fast-forwards it, fills and installs `studio/` when the Studio is a submodule, installs the project's own packages with pnpm when it has `pnpm-lock.yaml` and no `node_modules` (another lockfile only gets a line saying so), bakes when nothing is baked; run again after every merge.
- `merge-agent <branch>`: merges an agent's branch without committing, brings `studio/` to the version the merge names, and verifies.
- `shots serve`: the shot service; `--stop` stops it.

## What the code does not tell
- A Studio page reaches project files through `shared/project.js` (`projectUrl`, `outUrl`) or the `api/props/` routes (`file/` for the content, `baked/` for the bake), never by a path of its own: the dev server, the shot service and a game's own dev server all answer them.
- A project page is at `/<name>/` in `dev`, and at its real path from the project's root everywhere; `look` takes either (`page:<name>/` or `page:<folder>/`).
- The shot service and the dev server resolve `three` from the Studio for every page, so a page holds one copy; a game's own dev server that imports Studio code sets `resolve.dedupe: ['three']` instead.
- Likewise they load a game's exported copy of a Studio file (`export code`) as the Studio's own file while both still match the hash in `studio-export.json` (`oneStudioCopy`), so a Studio page that reads a project module (the terrain) holds one copy of each Studio module and shares its state (models' levels, catalogue, switches); a copy the game changed is loaded as the game's. When the Studio file changes (a three.js upgrade), the old copy runs as its own module on the new three.js until the game exports again.
- A scene with a `terrain` grid is drawn on the scene page by the project's terrain module (`loadDiorama(scene, { invalidate })` and `showMapLayers(diorama, address)`); its format is that module's.
- A scene file is `scene/2`, a tree of nodes with props as leaves, each node reached by its path (`yard/court`); the format is in `scene/README.md`. The scene page opens `showroom` when there is one, else the first scene by name.
- Plan (x, y, level) is three.js (x, level, y).
- Cameras live in the content's `views/<scene>.json`: `{ name, under, at: [x, y], z, yaw, pitch, note }`, `z` the eye's height, `under` the node path of the place it belongs to (`yard/court`), which must exist (`scene check`); a camera's path is under/name. A place with a box and no camera of its own gets an aerial stand-in camera. Every camera has a `note`, one plain line of what it shows.
- The third number of a look address is the feet level; the eye stands 1.7 m above it.
- Only the orchestrator starts the shot service: the first `look`, `perf` or `prop-shot` in the main checkout does. A worktree never starts it, except a private one on its own port (`SHOT_SERVICE_PORT`).
- The shot service serves the main checkout it was started from and its worktrees (`.claude/worktrees/<name>`), each with its own project config; a checkout outside it is refused.
- The shot service runs headless Chrome (`/usr/bin/google-chrome`) through playwright-core; pages say they are ready through `window.drawnFrames` (complete frames only) or `window.propsReady`, never a time budget.
- `SHOT_GL=card` runs the shot service on the graphics card; `SHOT_GL=software` draws in software (SwiftShader), slower but the same picture on every machine; `SHOT_VSYNC=off` draws as fast as it can.
- `perf` times compare only between runs on the same machine; counts hold anywhere.
- A shot depends only on its address, so `same --within 0` is the test for "unchanged". Shoot reference pictures before touching code.
- The shot service freezes the water, so a fault that needs a page redrawing every frame (water flowing, walking) shows only in a real browser.
- `picture` reads `OPENROUTER_API_KEY` from the environment and `--dry-run` prints the request; OpenAI's model costs about 0.13 $ a picture and gives 1280x720 at 16:9. Tripo's image tab refuses some prompts OpenAI accepts (maps of raised square tiles) and says nothing about why.
- `take-download` reads `--from`, else `DOWNLOADS`, else `~/Downloads`; under WSL with a Windows browser, set `DOWNLOADS` to the Windows user's downloads folder as WSL sees it.
- Heavy models are always written to the main checkout; light models and catalogue files are written where the intake runs.
- Vite rewrites `new URL('<literal>', import.meta.url)` as a bundled asset; a URL to a server route or a generated file is built from `const HERE = import.meta.url` so Vite leaves it alone. A template `new URL` with `${}` makes Vite request every file the pattern matches.
- Side panels hold only what is acted on (controls, lists, results), each retractable; explanations are tooltips.
- A command's flags are one table in its own file, passed to `tools/cli.mjs`: a new flag is one line there, and `--help` prints them.
- Loading work runs as generators: `drain` runs them at once in Node, `inSlices` hands back to the browser every 12 ms (`shared/slices.js`).
- Concept pictures are webp (Tripo's own format) or PNG; tools read either with `readPicture` (`tools/lighten.mjs`), which decodes webp in headless Chrome.
- A region file's model axes run 0 to 1 across the model: x left to right, y bottom to top, z back to front.
- Region `glass` is see-through; `flame` glows and casts no shadow; `wax` glows faintly.
- Gold leaf reads warm painted colours as gilt; an asset written `"gilt": false` is wood, fur or cloth and keeps its paint.
- People and animals (families `people`, `nature/animal`) keep their painted Tripo texture and have no region file.
- If an intake comes in sideways, set `model.turn` in the catalogue and run the intake again.
- Lamps and banners are made in code (`bake/made/`), never a catalogue model: their catalogue status is `made` with the `maker` that builds them, and the bake builds each one's default piece under the asset's id and every piece the scenes place (`<ID>~<variant>`).
- A maker and the prop source both build props in code: a maker runs at bake time in Node and writes a GLB with levels of detail, drawn like any model and merged into node GLBs a game loads; the prop source builds three.js objects at view time, never baked, seeded or moving. Take a maker for a fixed piece a game ships, the prop source for what varies by seed or moves.
- A page reads the project's effects, feature notes, profiles and `lod.json` through the `virtual:studio-` modules, so a game's own dev server that imports Studio render code adds `projectModules()` of `config.mjs`.
- `.gitattributes` keeps every text file LF on every platform; `board`, `card` and `wiki` write LF on Windows too.
- A composed prop keeps the `front` of the model it replaces. Composed kinds: block, lathe, fluted, sweep, tube, cushion, plate, drape, drawer, hinge, knob, stud, model, globe, stave, rope, row, canopy, valance; any part takes `around`, `scale`, `prints`; materials may carry `finish` (`satin`, `damask`, `velvet`, `leaf`, `weave`).
- The `fx/*.json` costs were measured in an earlier project, on its baked places; nothing here has re-measured them yet.
- A hub scene's places carry `spots: [{ id, at: [x, y], faces }]`, where people stand: plan metres, `faces` in degrees, 0 north, 90 east.
- A catalogue `"look": "painted"`, like people and animals, is drawn with its own texture: no region file, no surface effect.
- Under WSL the shot service draws in software whatever `SHOT_GL` says (a frame of a diorama takes 0.5 to 2 s there): its frame times mean nothing, only its counts; read frame time in a real browser with `?stats=1` and the window in front (a covered or locked window is throttled to one frame a second).
- `?stats=1` shows the time between frames, held at the screen's pace; the graphics card's own time per frame needs a WebGL timer query (`EXT_disjoint_timer_query_webgl2`) on the page's canvas.
- A shot service left running from an older checkout answers with old code: `shots serve --stop`, then any `look` starts a fresh one.
- An object that asks to be updated every frame (`userData.update(dt, time)`, a prop of the prop source) moves on the props and scene pages, and stands at time 0 under automation (`navigator.webdriver`) and `?shot`, so shots repeat.
- A page never disposes the geometry or materials of what the prop source built, which may share them between props.
