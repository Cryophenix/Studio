# Studio

An art pipeline and its viewers on three.js in the browser: a catalogue of props and their models, scenes walked on foot with named cameras, drawing features and effects, and tools that shoot, measure and take in models with no person at the screen.

A project holds it as a git submodule at `studio/` and points it at its content with `studio.config.mjs`. Run alone, the Studio works on its own `sample/`.

This is the Studio's one README: how to run it, the contracts a project's files meet, and what reading the code cannot tell. Verb usage is in each verb's `--help`. The shared Claude rules are in `claude/` ("The Claude layer", at the end).

## Install and run

- `pnpm install` in the Studio folder (`pnpm --dir studio install` from a project). The Studio has its own lockfile and its own three.js, and is never a member of the project's pnpm workspace.
- Every tool: `node studio/bin/studio.mjs <verb> [arguments]` from anywhere in the project (`node bin/studio.mjs` inside the Studio). No verb lists the verbs; `<verb> --help` prints its flags; `--dry-run` before the verb prints the command instead of running it.
- Use a verb before writing a script of your own.
- The project root is `STUDIO_PROJECT` when set, else the nearest folder above holding `studio.config.mjs`. Inside the Studio that is the Studio itself, working on `sample/`.
- A fresh checkout (a cloud session, a new worktree) has nothing baked: run `verify` before the first shot, or models draw as delivered, game shots stall and triangle counts read too high. In an agent worktree, `worktree-ready <ref>` does all of it; run it again after every merge.
- Materials need Python 3 with numpy, scipy and pillow (`STUDIO_PYTHON` names another Python). Sounds need ffmpeg, and numpy and scipy for `process`, `loop` and `synth`. `board`, `card` and `wiki` need only the standard library. Python is `python3`, `python` on Windows.
- Paid and keyed services read their keys from the environment only: `OPENROUTER_API_KEY`, `ELEVENLABS_API_KEY`, `FREESOUND_API_KEY`. `--dry-run` on those verbs prints the request with the key's name in place of the key.
- `take-download` reads `--from`, else `DOWNLOADS`, else `~/Downloads`. Under WSL with a Windows browser, set `DOWNLOADS` to the Windows downloads folder as WSL sees it.
- The board and wiki panels for VS Code: in `vscode/`, `pnpm dlx @vscode/vsce package --no-dependencies --allow-missing-repository --skip-license`, then `code --install-extension <the .vsix> --force`, then reload the window.
- The panels read `board` and `wiki` from `studio.config.mjs` once, when the window opens.
- The panels answer links: `vscode://local.studio-board-wiki/wiki?page=<page>` opens the wiki on a page (its path inside the wiki folder, `.md` or not, such as `places/the-ford-rift`), and `vscode://local.studio-board-wiki/board?card=<number>` opens the board on a card. The link goes to the VS Code window used last.

### Windows and WSL

- A Windows repo reached from WSL: run `verify` with Windows node, and `look`, `perf`, `prop-shot` with WSL node and the Linux Chrome.
- One `node_modules` serves both sides because the Studio's `pnpm-workspace.yaml` sets `supportedArchitectures`. A project's own workspace needs the same setting. Native addons built by install scripts are not cross-built: install those on each side.
- `.gitattributes` keeps every text file LF; `board`, `card` and `wiki` write LF on Windows too.
- Under WSL the graphics card is reached through Mesa d3d12, whose first adapter is the integrated one: set `shots.adapter`.
- A Windows Chrome run from WSL listens on the Windows 127.0.0.1 only, which WSL reaches in mirrored networking and not in NAT networking (the default). In NAT networking, run the tools from Windows.

## Project config: `studio.config.mjs`

At the project's root, read only by `config.mjs` (`projectPaths()` gives every absolute path; no other file builds a project path). Every key is optional; paths are from the project's root. `verify` refuses unknown keys and named folders that do not exist.

- `content` (default `content`): the content folder: `catalogue/`, `assets/`, `regions/`, `scenes/`, `views/`, `materials/`, `composed/`, `plants/`, `kit/`, `graphs/`, `labs/`, `sound/`, and `lod.json`, `geometry.json`, `slots.json`.
- `out` (default `.studio`): every generated file (`baked/`, `nodes/`, `shots/`, `pictures/`). Never committed.
- `board` (a folder, or `{ cards, out, later }`; default `board` and `BOARD.md`), `wiki`, `inbox`: the board, the wiki, and the notes sent from the browser (written in the main checkout).
- `pages`: the project's own pages (below).
- `desks`: dev-server pieces, each a module whose default export makes a Vite plugin. `dev` and the shot service load them.
- `terrain`: the module that draws a scene's `terrain` grid, imported as `virtual:studio-terrain`: `loadDiorama(place, { invalidate })` and `showMapLayers(diorama, address)`. The grid's format is the module's own.
- `props`, `places`, `makers`: the prop source, the places module and the makers folder (contracts below).
- `effects`, `features`, `profiles`: folders of the project's own effects, feature notes and profiles, joined to the Studio's in one registry (contract below).
- `verify`: shell commands `verify` runs at the project's root, each a string (runs on any change) or `{ run, inputs: [paths] }` (under `--changed`, runs only when its inputs changed).
- `shots`: `{ gpu, chrome, adapter }`: draw on the graphics card by default; which Chrome (`'windows'` for the Windows Chrome seen from WSL, or a path; `CHROME_PATH` wins); the card Mesa picks under WSL (`MESA_D3D12_DEFAULT_ADAPTER_NAME`, such as `NVIDIA`).
- `never`: page files no tool opens.
- `forbid`: extended regular expressions (`git grep -E`) that must never match a tracked file or one git would add; `verify` fails on a match. The Studio's own config forbids machine paths.
- `tripo`: `{ pbr, maxCredits, floor }`, the limits the `tripo-operator` agent obeys.
- `bench`: `{ entry, springed, folder, clips }`: the entries the rig bench, the Study page's figures and the motion bench open by default, the rig bench folder (`entries/`, `rigged/`, `results/`, `video/`, `models.json`), and globs of extra clips for the motion bench.
- `vfx`: `{ effects, caster, target, clips, stance, picture }`: the folder of the project's VFX; the stage's two figures (GLBs on the Studio skeleton; without them the points stand still); the clip files or folders (default: the caster's own clips); the clip both stand in; `picture: { tone: 'aces' | 'neutral' | 'none', exposure, bloom: { strength, radius, threshold }, soft }`, the game's own tone and bloom; `soft: false` when the game has no depth pass for particles to fade against.
- `study`: `{ folder, sam, python, lock, threads, tools }`: the studies folder of the Study page and the `study` verb; SAM 3D Body's folder, its Python and the heavy lock file, for a pose key lifted from a frame; the motion tools folder, for `study pose save`. A study is `<folder>/<name>/`: `study.json` (title, note, `figures`: `[{ id, entry, height?, anchor? }]`, A and B on the bench's default entry when left out), its videos in `takes/`, and what the tools write: `tracks.json`, `timeline/<take>.json`, `proposals/<take>.json`, `stage/<take>.json` (camera and pose keys, the figures' measured heights), `lifts/`, `frames/`, `motion/<figure>/`.

### Project pages (`pages`)

- `name: '<folder>'`, or `name: { folder, group?, title?, note?, lab?, icon?, interface?, notes?, mounted?, ready?, failed?, query?, views?, size?, hooks? }`, or `name: { link, group, title, note }` for a sidebar entry that opens an address. A page with a title is listed in the Studio's sidebar, under its `group`: `Library` or `Motion` puts it first in the Studio's own group of that name (the project's motion studio is `group: 'Motion'`), `lab: true` lists it under Labs, `icon` names one of `ICONS` in `pages/shell/frame.js`.
- The sidebar's Labs group lists only the isolated labs and the pages marked `lab: true`, and is not drawn when it has none. A Studio page is one any 3D project could use; a lab answers one question and is then deleted.
- A lab is a throwaway experiment that answers one question: a folder of `<content>/labs/` with its own files, deleted once the answer is kept. A folder holding `lab.json` (`{ title, note?, start }`) is an isolated lab: `dev` starts it as its own process when its sidebar entry is opened (on a free port given as `PORT`, in the lab's folder), shows it in the frame once its first page answers, and stops it from the sidebar, after 15 minutes unseen, or when `dev` ends; the frame says Starting with a clock until then, and shows the reason and the end of `<out>/labs/<name>.log` when it does not start or stops by itself. `start` is the lab's own command, or `"studio"` for `lab serve`: a server of its own with the Studio code, the project's modules and desks, and the lab's `server.js`.
- A project page is at `/<name>/` in `dev` and at its real path everywhere; `look page:<name>/` and `page:<folder>/` both work.
- `interface`: a selector, or a list, hidden in `look` pictures; `true` keeps the whole interface, as `look --interface` does for one picture. A page with no entry has the Studio's panels hidden; an entry without `interface` hides nothing.
- `notes: false` keeps the note tool off a page whose keyboard is taken. `mounted: true`: the folder reaches its code through the desks, so verify's import check skips it.
- A folder of plain html files is one entry: `look page:<folder>/<file>.html` takes that entry's settings, its sheet named after the file.
- `ready`: a signal, or a list that must all hold (default `window.drawnFrames || window.propsReady`). A bare word is `window.<word>`, `body.<class>` a class on the body, `gone <selector>` nothing shown by that selector, anything else an expression of the page.
- A page job is stalled when the page draws no frame and fetches nothing for the stall time. There is never a time budget.
- `failed`: a signal, or `{ when, why }` with `why` a selector whose text says why the shot stopped.
- `query`: the base query before every view's. `views`: `{ <name>: '<query>' }`. `size`: `'<width>x<height>'`.
- `hooks`, each an expression of the page in place of a default: `bench` (`window.studioBench`, `{ <pass>: ms }`), `state` (`window.studioState`, `{ save(), restore(saved) }`), `spend` (`window.studioSpend`, `{ <effect>: { ms?, draws?, triangles? } }`).
- More hooks: `time` (`window.studioTime(hour)`), `frame` (steps page time before each `--frames` picture; no default), `uncap` (`window.studioUncap`, lifts the frame cap for `perf`), `moves` (`{ <name>: { keys } | { call } }`, else `window.studioMoves[<name>](seconds)`).

## Layout

- `bin/studio.mjs`: the one table of verbs; a new verb is one entry there. A tool's flags are one table in its own file, read by `tools/cli.mjs`, and `--help` prints them.
- `config.mjs`: the project root, its config and paths, the `virtual:studio-` modules pages import, the Vite plugins that serve the project. `vite.mjs`: the dev server (`dev`, for people; tools never use it).
- `tools/`: everything run from the terminal. `tools/service.mjs` is the shot service; `tools/chrome.mjs` alone starts Chrome.
- Five folders group the code by role: `engine/` (what every page and tool draws and loads with), `made/` (props made in code), `pipeline/` (what transforms or checks content), `pages/` (the standard pages), `labs/` (temporary pages, each with an interface of its own).
- `engine/scene/`: the drawing engine every page shares. `nodes.js` is the one reader of scene files, `places.js` of the places module, `loader.js` builds a place on a page, `fx/` holds the Studio's effects.
- `engine/render/`: the feature notes (`features/`), profiles (`profiles/`), drawing switches (`switches.js`), the registry (`features.js`, `registry.js`), the frame as timed steps (`frame.js`), every page's frame loop (`pace.js`), the frame and memory guard (`guard.js`).
- `engine/vfx/`: VFX. `host.js` plays them on a clock it is given, `base/` is the code they share (third-party, see `ATTRIBUTION.md`), `stage/` the neutral stage of `pages/vfx/`, `timeline.js` freezes, shakes, flashes and dims, `settings.js` settings by path.
- `engine/timeline/`: a timeline any page can show, DOM and canvas only: a ruler in seconds and frames, tracks in groups, spans and marks drawn, moved and undone, rows the page draws itself. `timeline(element, { length, fps, tracks, items, rows, readOnly, onSeek, onSelect, onChange })`. An item's own `colour` wins over its track's. `step(frames)` moves the playhead by frames, keeps it in view and calls `onSeek`. A mark's label is cut where the next mark of its track starts. Read-only hides what changes a track.
- `engine/figure/`: a rigged figure on a plain stage, as the Study page's stage, `why` and the rig and motion benches share it: the bench entries loaded (`load.js`), the stage (`stage.js`), the Studio skeleton's clips followed (`follow.js`), stood and posed (`stand.js`, `sway.js`), measured (`measure.js`). Pure maths, usable from node: a pose as data (`pose.js`), a figure posed by handles (`handles.js`), the camera from key points (`cameraFit.js`).
- `engine/models/`: a catalogue model loaded, dressed in its look and drawn at its level of detail. `kit.js`: a fighter assembled from the content's `kit/` parts; a head is modelled in place on its body, a hand-held part (the recipe's `weapon.right`, `weapon.left`) in the frame of the bone that holds it, so one file serves every body.
- `engine/catalogue/`: the one reader of records (`asset.js`) and of the prop source. `made/composed/`, `made/plants/`, `made/pieces/`, `made/crystals/`, `made/banners/`: props made in code.
- `pipeline/bake/`: levels of detail, compressed textures and node GLBs. `pipeline/bake/made/`: the Studio's makers (lamps, banners).
- `pipeline/export/`: the one GLB reader and writer (`glb.mjs`), three.js objects read (`object.mjs`), the Unreal export (`ue/`).
- `pipeline/probe/`: geometric checks, one module each, listed in `PROBES` of `tools/probe.mjs`.
- `pipeline/rig/`: the Studio skeleton, the maps of outside rigs, the rig tools' code. `pipeline/motion/`: marks, clips, the audit and the motion graph's format and check.
- `pipeline/intake/`: the model intake, materials (`pbr/`), sounds (`audio/`), the paid services (`services.mjs`).
- `engine/shared/`: what every page and tool uses: cameras, shot helpers, the side panel, `project.js` (project addresses), `gltf.js` (a body's skeleton by name).
- `pages/`: `start/` (the overview), `catalogue/` (every record by family), `props/` (the viewer of one prop), `scenes/` (the tree of places, with a picture of each place and camera), `scene/` (the scene page), `models/` (any GLB: its view, checks and counts, and for a rigged one its rig check and clips; `counts.js` and `faults.js` are what `rig report` prints too, `--clip` the time bar's marks, `--list` the file list; `clips.js` groups the clips by their names and picks the standing one; `pictures.mjs` is what `model-pictures` runs too), `study/` (a recorded take watched frame by frame with its timeline, and its stage: `stage.js` the 3D stage, its camera and pose tools; `keys.js` what camera and pose keys mean; `store.mjs`, `detect.mjs`, `media.mjs` and `motion.mjs` are what the `study` verb runs too). `pages/feedback/`: the note tool every page loads, and the inbox.
- `pages/shell/`: the page `dev` opens: the sidebar and a frame that holds one page, so a sidebar click changes only the frame; its address is `pages/shell/#<the framed page's address>` or `#lab:<name>`. Also the one stylesheet (colours, fonts, and the frame every page takes: `#tree`, the list alone in the left column; `.top`, the bar over the page that holds its name and every control; floating cards) and `shell.js`, which every Studio page loads: a page opened on its own moves into the frame, except with `?alone` or when a tool opened it.
- `labs/`: `lab/` (the look lab and the kit that scaffolds one), `rig-bench/`, `motion-bench/`, `motion-graph/` (listed under Motion when the project has `graphs/`). None is in the sidebar; the verbs that drive them (`lab`, `bench`, `motion graph`) reach them by address. Only their desks are imported from outside `labs/`, and the `lab` verb imports the look lab's own scaffold.
- `claude/`: the Claude layer. `vscode/`: the board and wiki panels. `sample/`: the sample content. `board/` and `BOARD.md`: the Studio's own board. `GLOSSARY.md`: the agreed words. `ATTRIBUTION.md`: the third-party code in the Studio and its licences.

## Page addresses

- Every Studio page reads `?node=<node path>` (that place loaded alone) and `?camera=<path>` (one of its views). Character pages stand the character on the place's `stand` point, else on a clear spot near the box's centre (`standPoint` in `engine/scene/address.js`).- `pages/scene/?node=<path>`: the scene page (the `showroom` scene by default, else the first by name). Hash `#x,y,level,heading,pitch` is where you stand; `?batch` merges an asset placed more than once into one mesh per material (no levels of detail); `?shot` hides the interface.
- `pages/catalogue/?family=<path>&review=<state>&q=<words>`: the records as cards; a card opens the viewer.
- `pages/scenes/?place=<node path>`: the places as a tree; a place's picture looks inside it, Open and a camera's card open the scene page there. `scene-pictures` (or the page's button) makes the pictures in `<out>/pictures/places/`.
- `pages/props/?id=<ID>&view=front`, with `seed=`, `grid=1`, `tag=`, `proposal=0`, `view=own`.
- `labs/lab/?lab=<name>`, hash `fx=<id>`, `b=<id or set>`, `split`, `paused`.
- `labs/rig-bench/?entry=<technique>/<model>`, hash `move=<move>&side=front|side|back|three&at=<s>`. `labs/rig-bench/live/` shows every entry of a model: shoot it with `paused&at=`, since a playing page never settles.
- `labs/motion-bench/?key=<path>&try=<path>`: a clip inside a glb is `<path>%23<clip>`; `study/` paths read the folder linked at `<out>/shots/motion-study`.
- `pages/models/?file=<path>`, hash `clip`, `second`, `mode=after|side`, `blend`, `with=<path>` (another model beside, on the same clock: it plays its clip named as `clip`, else `withclip=<name>`; `same` makes it play this model's clip), `part`, `on=<socket>`, `paused&at=<s>`, `speed=<n>`, `loop=off`, `draw=wire|normals|base|normal|roughness|metalness|occlusion|emissive`, `light=room|flat`, `bg=dark|light`, `grid`, `axes`, `turn`, `hide=<n>.<n>`, `pick=<n>` (`n` counts the Parts list from 0), `skeleton=off`, `names`, `mesh=off`, `travel=on`. Keys: Space, F frames, T turntable, G grid, Left and Right one frame, Up and Down the clip before or after, / the file list, ? the keys.
- A model whose address names no clip opens on a standing clip (`Idle` first) when it has one. Clips are grouped (Stand, Move, Blows, Other) by the words in their names and, for blows, by their marks; fewer than 8 clips, one group, or more than half in Other gives a flat list.
- `model-pictures` (or the file list's button) makes the list's pictures in `<out>/pictures/models/`; the page asked with `?shot=1&picture=1#open=<path>` draws one file alone, a character standing, and is what the tool shoots. A folder's props are a grid once one of them has a picture, plain names before.
- The Models page's time bar is `drawLanes` of `engine/shared/timeline.js`: a named row for blows, each foot, each hand and holds, kept for every clip of a model so the bar does not jump. The motion graph lab keeps the compact `drawTimeline`.
- The Models page keeps its display words, the folded panels, the list's folders in the browser's local storage; a word in the address wins, and a shot (a driven browser) reads none of it. A dropped `.glb`, `.vrm` (read as plain glTF) or `.fbx` (counted from its scene, no rig check) opens in the page only; its rig check reads it from a temporary folder, deleted after.
- A texture channel draws a material's factor where it has no texture; roughness, metalness and occlusion are the green, blue and red of their texture, drawn as stored.
- `pages/vfx/?effect=<id>&view=battle|close&ground=dark|bright&t=<s>&seed=<n>&set=<path>=<value>`, with `paused`, `speed=<n>`, `loop=off`, `bloom=off`, `soft=off`, `numbers`, and `bare` (the picture alone, as `vfx` shoots it). The address follows what is on screen. `window.studioVfx` (`show(t)`, `set(path, value)`, `sheet()`, `trace()`) is what `vfx` drives.
- Its keys: Space plays or pauses, Left and Right step one frame, Home goes to the start, 1 and 2 the cameras, G the ground, L loop, B bloom, S soft particles, N the numbers. Dragging the picture turns the camera, the wheel zooms, a double click puts it back.
- `pages/study/?study=<name>&take=<file>`, hash `f=<frame>&sel=<id,...>&zoom=<pixels a second>&x=<seconds at the left>&inspector=off&picture=<zoom>,<x>,<y>&stage=on&handle=<name>&second=on&above=off`; without `?study=` the list of studies. Its keys are behind its "?" button.
- `labs/motion-graph/?graph=<name>&case=<case>`, hash `paused&at=<s>`.
- The shot service serves no desk: the Models page reads the report `rig report --save` wrote in `<out>/models/`, the Study page is read only (the Study page's filmstrip is what `study shot` or `study detect` made), and saving from the lab and motion graph pages needs `dev`.

## The contracts of a project's files

### Catalogue records

`<content>/catalogue/<ID>.json`; the file name is the id. `engine/catalogue/asset.js` is the one reader: a field that does not read is ignored and listed in the asset's problems.

- `status`: `stand-in` (default: a grey box of `size`), `wanted`, `model` (drawn from `assets/<ID>.glb`; needs `model.size`), `made` (built at bake time by the maker named in `maker`; needs `size`), `code` (built by the prop source; the record adds only `label`, `family`, `notes`, `review`, `view`).
- `size`: `[length, depth, height]` in metres, the box the asset fills. `family`: a lower-case path (`furniture/table`).
- `label`, `notes`, `view` (`{ yaw, pitch, distance?, target? }`), `review` (set by `props-pass`), `ground: "water"`, `scaleTo: "size"` (scaled evenly to the height of `size` when loaded).
- `look`: one word for every part, or `{ "<material or node name>": word, "*": word }`. The words are the looks of `engine/models/looks.js`, or `painted`: drawn with its own textures, no region file, no surface effect.
- Families `people/...` and `nature/animal/...` are painted.
- `gilt: false`: its warm colours are wood, fur or cloth, not gold leaf.
- `variant`: `{ of, swap: { <part>: "<ID>/<part>" }, colour: { <part>: "#rrggbb" } }`, drawn as the model of `of`; written by `props variant`.
- `request` (`prompt`, `reference`, `triangles`: the intake's budget) and `concept` (`{ image, crop }`).
- `model` is written by `intake` (`size`, `front`, `scale`, `triangles`, `tripo`), except `fit: { height }` (fit to this height instead of `size`), `turn` (degrees before fitting), `tops` (for the project; the Studio draws nothing from it) and `crystals` (recipes in `made/crystals/recipes.json`).
- An id's other files: `assets/source/<ID>.glb` (the heavy model, main checkout only), `composed/<ID>.json` (built from parts by `compose`), `regions/<ID>.json` (written by `regions`), `proposals/<ID>.glb` (settled by `props accept` or `props drop`).

### Scene files and cameras

`<content>/scenes/<scene>.json` is `{ "format": "scene/2", "nodes": [...] }`, read and checked by `engine/scene/nodes.js` (`scene check`; `verify` runs it).

- A tree of nodes with props as leaves. Plan metres, x east, y south. Plan (x, y, level) is three.js (x, level, y).
- A node's path is the ids from the root joined by `/` (`yard/court/table-1`); `parent` is the parent's path. Pages take it as `?node=`, tools as a word.
- A place has `id`, `name`, `kind` (any word but `prop`), `box` (`[x0, y0, x1, y1]`), `level` (its floor's height), `sees` (places loaded with it), `open` (metres of ground around it drawn when it is alone), `stand`, `file` (its subtree in a file of its own), `note`.
- On places too: `paths` (`[{ line, width?, level?, area? }]`, walked lanes or beds), `glows`, `spots` (`[{ id, at, faces }]`, degrees, 0 north, 90 east). `terrain` and `light` go on the root only.
- A prop has `kind: "prop"`, `asset` (`<ID>~<variant>` places a piece of a `made` asset), `at` (`[x, y]`), `turn` (degrees), `scale` (one number, or three along the asset's `size` order, before the turn), `seed`.
- A prop takes the level of its nearest place that sets one. Other prop fields go to the terrain module as they are.
- A sub-file reads like a scene file whose top node has no parent. The pointing node keeps `kind` and `box`, so a map knows the place without reading the file.
- Isolating a node loads it, everything under it, and the nodes it `sees` with everything under them. The root's isolation is the whole scene.
- Cameras: `<content>/views/<scene>.json`, `{ name, under, at: [x, y], z, yaw, pitch, note }`. `z` is the eye's height, `under` the node path of its place, and its path is `under/name`. Every camera has a one-line `note`. A place with a box and no camera gets an aerial stand-in camera.
- The third number of a `look` address is the feet's level; the eye stands 1.7 m above it.

### Place geometry: the `places` module

A place may have meshes of its own beside its props (floor, walls, glass). The module is imported by pages as `virtual:studio-place-geometry` and loaded in Node, so it touches no DOM and no Node module at its top.

- `placeGeometry(node, { path, level, read })` returns `null` or meshes `{ name, layer, material?, look?, solid?, drawn?, feature?, positions, indices, normals?, uvs?, colours?, attributes? }`. `read(file, { start, length }?)` gives a project file's bytes.
- Positions are in world placement (plan x, height, plan y as x, y, z), triangles counter-clockwise from outside. `colours` are linear r, g, b per point.
- `name`: the material name; a slot part `*/<name>` in `slots.json` matches it. `layer`: the word effects find it by (`floor`, `walls`, `glass`). `material`: `{ colour, roughness, metalness }`.
- `look`: one of `engine/scene/placemesh.js` (`ground`, `floor`, `solid`, `glass`, `clear`, `windows`, `panes`, `water`, `crowd`). `solid: false`: walked through, nothing stands on it. `drawn: false`: only the probes read it. `feature`: built only while that feature is drawn.
- `attributes`: `{ <name>: { values, width } }`, extra numbers per point, given to surface effects as the fact `<name>: true`.
- Optional exports: `placeData(node, ctx)` (data the project's bake wrote, read by effects), `placeBox(node, ctx)` (lets checks test the box without the triangles), `reach` (metres the geometry may pass its box without a warning).
- The loader asks for a whole place. Nothing streams, nothing loaded is freed, and every loaded place is drawn whatever room the camera is in.

### The prop source: the `props` module

Props built in code at view time. The module imports `three` and nothing of the Studio, and loads in Node too.

- `kinds()`: `[{ kind, id, label?, family?, seeded?, tags?, ground?, stage? }]`. Each kind is an asset under `id` with no record needed. `stage: { fx?, profile? }` is the scene setting it needs to be seen.
- `build(kind, { seed, params })`: a three.js object, foot at the origin, metres, Y up. Its root's `userData` may carry `facts`, `view` and `update(dt, time)`, called every frame.
- Optional: `proposals()` (`[{ kind, file, error, build }]`) and `sourceFile(kind)`.
- It is never baked: no levels of detail, not in node GLBs, no regions. A page never disposes what it built, since it may share geometry between props.
- A maker is for a fixed piece a game ships; the prop source is for what varies by seed or moves.

### Makers: the `makers` folder

A maker builds a `made` asset at bake time, in Node, into a GLB with levels of detail. It may import Studio and project code. The Studio's are in `pipeline/bake/made/`; one name in both folders is refused.

- `defaultPiece(id, size)`: the piece drawn for the asset's id, `<ID>~<variant>`.
- `pieceLevels(piece)`: `{ levels: [{ position, normal, index, groups: [{ material, start, count }], grain?, occlusion? }], errors, regions, ownLight? }`, the finest level first.
- A project's banners: `export const { defaultPiece, pieceLevels, designs, isBanner, bannerBox, bannerFace } = bannerMaker({ assets, designs })` from `pipeline/bake/made/banners.js`, designs shaped like `made/banners/designs/`.

### Effects, features, profiles, slots

- The effects contract is `labs/lab/contract.md`, the one for `engine/scene/fx/`, a project's `effects` folder and every lab. Feature notes are shaped like `engine/render/features/<id>.json`, profiles like `engine/render/profiles/<name>.json`. `fx list` lists all of them and their problems.
- A project effect, feature or profile with the id of a Studio one is refused unless its json says `"override": true`. An overriding effect with no `.js` of its own runs the Studio's code with its json.
- `<content>/geometry.json`: `{ "<effect id>": { assets?, families?, places? } }`, globs saying where the bake runs each geometry effect. An item of `places` may be `{ glob, props }`.
- `<content>/lod.json`: `{ "overrides": [{ ids?, families?, onScreen?, make? }] }`, applied after `pipeline/bake/lod.json`.
- `<content>/slots.json`: `{ "<slot>": { "parts": ["<ID or *>/<material or node name, or *>"], "set"? } }`. A set is `<content>/materials/<set>.json` and `.png`, drawn world-tiled. Read by `engine/render/slots.js`.
- A swap is a feature note with `"live": false` and `swap: { "<slot>": { to, tile?, map?, shuffle?, cut?, colour? } }`. Of several drawn, the last by `order` wins.
- A project's own drawing gives its materials slots with `dressSlots(object, '*')` of `engine/models/slots.js`.
- A material: `<name>.png` (colour, sRGB), `<name>_normal.png` (OpenGL, green up), `<name>_orm.png` (red occlusion, green roughness, blue 0), `<name>.json` (`tile` in metres, `normal`, `orm`, `metal`, `source`: how to make the maps again; optional `relief`: a height map in the red channel).

### Collections

- A collection is a named list of items of one kind: `scenes`, `models`, `vfx`, `motions` or `ui`. An item may be in several collections or in none.
- `<content>/collections/<kind>.json`: `{ "<id>": { title, note?, items?, match? } }`. `items` are item names; `match` is patterns (`*` is any run of characters) of items that belong without being listed.
- An item is what its page lists: a scene or place path on Scenes, a prop id on the Catalogue, a file path on Models (a file also belongs by its name without `.glb`, so a prop id covers its model), an effect id on the VFX page. `motions` and `ui` are for a project's own motion page and interface cases.
- Every page with a list has a collection select and a "+" on each item that opens its collections; `engine/shared/collections.js` (`collectionsOf(kind)`) is that select and menu, for a project page too. The pick is kept in the browser and read from `?collection=<id>`.
- `studio collection list|set|add|remove|drop` is the same on the command line. Pages change collections through `api/props/collections`, which the shot service serves read only.

### VFX

- The contract is the last section of `labs/lab/contract.md`. `vfx list` lists a project's; `verify` plays each twice without a picture and fails when the two runs differ.
- `vfx strip <effect>` shoots it over time with the numbers of each picture; `--sweep <path>=<from>..<to> --at <s>` steps one setting; `--twice` is the replay proof; `--video <file>` needs ffmpeg; `--gpu --repeat <n>` gives frame times that mean something; `--soft off` draws without the depth pass.
- `vfx check [<effect>]` opens the page as a person has it and uses its controls (play, pause, the time bar, a frame step, a slider, camera, ground, numbers); any page error fails it. It is not part of `verify`.
- `vfx budget` keeps each effect's peaks in `<effects folder>/budget.json` (`--write`) and fails on any rise: draw calls, triangles, live particles, pool use, anything a second run still allocates, the cues.
- A picture at a time is made by playing from zero in steps of 1/120 s with the same seed, so it is the same on every run; going back replays from zero.

### Characters and clips

- One humanoid skeleton. `pipeline/rig/skeleton.json` is the contract: Mixamo's names without the prefix, metres, Y up, facing +Z with its left hand on +X, a T-pose at rest, clips at 30 samples a second.
- `Hips` is the top bone: no root bone, and root motion is the Hips translation. `rig check` is the contract's test, and `verify` runs it on every character of the content.
- An outside rig is converted once, at intake: `rig intake` for the character, `rig clips` for its clips, through a family map of `pipeline/rig/maps/`. A map's fields and the order bones are decided in are in `pipeline/rig/contract.js`. `rig report` says which map fits; there is no `rig intake --dry-run`.
- An extra bone (cloth, hair, tail) has any name the body lacks. A socket is a weightless node `socket_<name>`, its +Y running along what it holds, grip to tip. A rigid part names its bone or socket under `bone` in its root node's glTF extras.
- A kit part (a head piece, a boot) is a mesh skinned to the skeleton and under half its height: it is judged by the skeleton's height and not set on the ground.
- Formats, each defined in one file: marks `studio-marks/1` (`pipeline/motion/marks/marks.js`), sequence `studio-sequence/1` (`pipeline/motion/audit.js`), motion graph `studio-graph/1` (`pipeline/motion/graph.js`, kept in `<content>/graphs/`).
- Also: the chains spec (`pipeline/rig/chains/chains.js`) and the fighter kit's motion json (`clips.motion_json` in `pipeline/rig/skeleton.json`).

### Sounds

- In `<content>/sound/`; `candidates/` is for listening and is not committed. Formats are read in `pipeline/intake/audio/` (`queries.json`, `music.json`, `voice.json`, `cues.json`, `synth.json`, `candidates/index.json`).
- `manifest.json` is what a game reads: `{ "<id>": { files, made, loop?: { start, end }, from? } }`. A looped file ends at `loop.end` and plays on from `loop.start`.
- `sources/`: recordings the recipes use; a Freesound one keeps its id in its file name, which credits it.
- Every output is Ogg Opus at 128 kbit/s and 48 kHz, peaks at -1 dB.

### What a game reads

A game imports no Studio code; it reads files, or owns copies.

- `bake <node path>` writes `<out>/nodes/<path>.glb` per place (its own props merged by material, then its place geometry, in world placement) and `<out>/nodes/<scene>.tree.json` (`scene/2`, sub-files read in, each place naming its `glb` from the tree file's folder).
- Load a node's GLB and those of the places under it and of the places it `sees`; a game that ignores the tree loads every GLB of the folder.
- Skinned props are not in the GLBs: a game places characters from the prop nodes itself. The GLBs carry the asset files' materials: no region looks, no surface effects.
- GLBs from the bake and `bake prop` need the meshopt decoder in the game's loader (`GLTFLoader.setMeshoptDecoder`).
- `export code <paths> --to <folder>` copies Studio code and what it imports into the game, which then owns it. Virtual modules become plain modules in `<folder>/studio-virtual/`, so the copies build with plain Vite.
- A computed `import.meta.glob` pattern cannot be followed: give its files by hand.
- `export unit`: a skinned character and chosen clips packed for a game. Morph targets are refused.
- `export ue`: GLBs Unreal imports cleanly: metres and Y up (Unreal converts), one node and one mesh with no transform, one primitive per material, stable names.
- Also for Unreal: 32-bit floats and indices with no compression extension (its importer reads neither), normals always written, at most 4 UV sets, normal maps OpenGL (Unreal flips green).
- An `export ue` builder module: `export default async function build({ out, args })` returns a three.js `Object3D`. The root's `name` names the GLB and its `userData` goes into `<name>.json`. Skinned meshes are refused.

### Board and wiki

- The board's cards, statuses and `layout.json` are in `claude/board.md`. A cards folder without a `layout.json` gets `claude/board.layout.json` on the first `board` or `card` run.
- The open count of the VS Code status bar and panel is the cards on the board: not finished, and not filed as later by the layout's `later`.
- The wiki's optional `<wiki>/wiki.json` keys are read at the end of `tools/wiki.py` (`command`, `catalogue`, `icons`, `people`, `tiers`, `index`, `make`, `decisions`, `directionQuestions`). `panel` is read by the VS Code panel only (`vscode/media/wiki.js`).
- A decision record in the wiki's `decisions` folder is `<four digits>-<slug>.md` with `by` (`user` or `claude`), `date` and optional `supersedes`. A record is never edited: a new one supersedes it.

## What the code cannot tell

### Shots and the shot service

- Only the orchestrator starts the shot service: the first `look`, `perf` or `prop-shot` in the main checkout does. A worktree never starts it, except a private one on its own port (`SHOT_SERVICE_PORT`).
- The service serves the main checkout, every worktree `git worktree list` names, and any other checkout holding a `studio.config.mjs`, each with its own config. Project pages, and worktrees outside the main checkout, get a page server of their own, stopped after 15 idle minutes.
- A worktree inside the main checkout is served by the main checkout's `config.mjs`: a branch that adds a `virtual:studio-` module or a config key cannot shoot the page that needs it until it is merged. Prove it from a copy of the branch's Studio as `studio/` in a git folder outside the checkout, with `STUDIO_PROJECT`.
- The service restarts by itself when the Studio's tool code changed and it is idle. One started from another Studio checkout is not restarted: `shots serve --stop`, then any `look`.
- A shot depends only on its address: `look` and `prop-shot` drive the page's clock (`tools/clock.mjs`), so `same --within 0` is the test for "unchanged". Shoot reference pictures before touching code.
- Under the driven clock timers stay real and workers keep their own clock. A page that counts frames or adds up `dt` since it opened still varies with how long it took to load. `perf` keeps the real clock.
- An object with `userData.update(dt, time)` moves with the page's clock, so its shots repeat.
- The driven clock plays every `<video>` as if it started with the page; a `<video data-own-time>` is left to its page, which seeks it from its address (the Study page).
- Chrome draws in software (SwiftShader) by default, and pictures depend on Chrome's flags to the pixel: a flag changed in `tools/chrome.mjs` moves every reference shot.
- In software a frame of a large place takes 0.5 to 2 s: frame times mean nothing there, only counts. For times use `--gpu` (check with `shots gpu --gpu` that the renderer names the card), or a real browser with `?stats=1` and the window in front (a covered window is throttled).
- `perf` times compare only between runs on the same machine; counts hold anywhere. Compare A and B in one run (`perf --ab`), never against a number from earlier.
- With `--gpu`, the service reads `nvidia-smi` and stops past 80 C or 120 W.
- `look --at <ref>` shoots in a worktree it makes under `.claude/worktrees/studio-at-<sha>` and removes after.

### Pages and the dev server

- A Studio page reaches project files only through `engine/shared/project.js` (`projectUrl`, `outUrl`) or the `api/props/` routes. The dev server, the shot service and a game's own dev server all answer them.
- One three.js per page: Studio pages resolve `three` from the Studio. A project page that imports no Studio code keeps the project's own three; one that imports Studio code gets the Studio's.
- A game's own dev server that imports Studio code sets `resolve.dedupe: ['three']` and adds `projectModules()` of `config.mjs`, which serve the project's effects, features, profiles and `lod.json`.
- In the dev server a list of a project's files is one module: `virtual:studio-urls` holds plain addresses and `virtual:studio-files` holds its json records inline, so a page pays one request and not one a file. The Models page asks `api/models/kinds` once for the kind of every model and fetches only the model it shows.
- A game's exported copy of a Studio file whose hash still matches `studio-export.json` loads as the Studio's own module, so the two share state. A copy the game changed loads as the game's.
- Vite rewrites `new URL('<literal>', import.meta.url)` as a bundled asset. For a server route or a generated file, build the URL from `const HERE = import.meta.url`. A template `new URL` with `${}` makes Vite request every file the pattern matches.
- No page imports the note tool (N): the dev server adds it to every page it serves, so a game's build never sees it. The shot service does not add it.
- A page with a scene offers the note tool `window.studioNote = { page, snapshot, seen, letGo }`; without it the note takes the largest canvas.
- Side panels hold only what is acted on; explanations are tooltips.
- Loading work runs as generators: `drain` in Node, `inSlices` in the browser (`engine/shared/slices.js`).

### Drawing

- `fx` words apply in order on the defaults: `glow` adds, `-water` removes, `none` keeps only what is never optional, `all` leaves out debug effects. A group's name stands for its effects.
- A switch resolves from its default, then the profile, then the query, then the hash. A feature with `"live": false` is fixed when the page opens and rides in the query; the others ride in the hash and change without a reload.
- Stand-ins for every model: `fx=-props`. Models as delivered: `-levels`. Textures as JPEG and PNG: `-compressed-textures`.
- A feature that is off is not fetched. A feature asked for without what it `needs` is refused; a default feature that loses what it needs is quietly not drawn.
- `"trial": true`: wired, not yet chosen. Off by default and left out of `all`, groups and profiles unless named. `"page": true`: a page's own light, never on by default.
- A page names its profile in `<meta name="profile">`; `?profile=` overrides it.
- Every patch of a three.js shader goes through `patched` (`engine/render/kit.js`), which throws when the text it replaces is gone, so a three.js upgrade cannot drop a patch silently. `shader-patches` runs them all in Node.
- Every renderer uses `reversedDepthBuffer: true`: depth 0 is far. Test the sky with `fx_isSky` or `USE_REVERSED_DEPTH_BUFFER`, never against 1.0. CSS2DRenderer does not flip, so `engine/scene/stage.js` places tags with a forward-depth copy of the camera.
- A surface effect's `key` must hold every parameter compiled in and every fact its code reads, or a switch will not recompile what changed.
- Take `dFdx` and `fwidth` outside any branch, or shots stop repeating. Round a value carried from the vertices before hashing it: the card does not keep it bit for bit across a triangle.
- The costs in `engine/scene/fx/*.json` were measured in an earlier project and have not been measured again.
- A model's parts keep `matrixAutoUpdate` off and always recompute their world matrix when asked: since r185 three.js skips that when only the parent moved.
- After a jump to a view, `jumped()` must run so walking history (levels, the sun's shadow box) is forgotten.
- Shaders get at most 5 s to compile (`compiledWithin` in `engine/render/frame.js`), then the page draws and warns.
- The ground's edge and the sun's shadow box follow the whole scene's box even when one node is isolated, so an isolated view shows the same horizon and shadows.
- Water redraws only while a water mesh was in the last frame; its `speed` and `flow` are read when the material is made.
- `grade` draws the identity colour table made in code unless the project's effects folder holds `grade/table.png` and a `grade.json` with `"override": true`.

### Bake and models

- A baked model is remade only when what shapes it changes: its source, its rules, looks, regions and composition, its maker and what it imports, and the bake's own code listed in `BAKING_CODE` of `pipeline/bake/levels.mjs`. A new file the bake's output depends on goes in that list.
- The bake hashes a model source, a composed prop's part model or a place input again only when its size or modified time moved.
- `bake --jobs <n>` gives byte for byte the results of `--jobs 1`.
- `--jobs` defaults to the cores less one, at most 8; a worker thread starts only for each 8 models or 2 places to remake, so a warm bake starts none.
- A place geometry effect that makes nothing is kept in `places.json` as an entry with no `file`: it is not run again until its key moves, and nothing is fetched or drawn for it.
- Textures are compressed to KTX2 the first time (minutes), then kept. A WebP texture stays WebP, since Node has no WebP decoder. `bake prop` on a model with WebP textures needs Chrome unless `--maps none`.
- GLB extensions read: `EXT_meshopt_compression`, `KHR_mesh_quantization`, `EXT_texture_webp`, `KHR_texture_transform`, `KHR_materials_*`. Any other is refused by name (Draco, KTX2 textures, GPU instancing, material variants).
- `bake prop` writes opaque textures as JPEG (quality 75) and the rest as PNG.
- Heavy models are always written to the main checkout; light models and records where the intake runs. A worktree reads models the main checkout has; `worktree-ready` leaves `<content>/assets/` as LFS pointers.
- Lamps and banners are makers, never catalogue models.
- A composed prop keeps the `front` of the model it replaces. Its kinds and finishes are in `composed/`.
- A model's level of detail is the coarsest whose measured error stays under `errorPixels` of `pipeline/bake/lod.json` on screen. Place geometry and `?batch` meshes have one level only.
- Concept pictures are webp (Tripo's format) or PNG; tools read either with `readPicture` (`tools/lighten.mjs`).
- A region file's model axes run 0 to 1 across the model: x left to right, y bottom to top, z back to front. Region `glass` is see-through, `flame` glows and casts no shadow, `wax` glows faintly.
- Never cut a painted model into regions.
- If an intake comes in sideways, set `model.turn` in the record and run the intake again.
- Tripo's image tab refuses some prompts without saying why. `picture` (paid, OpenRouter) is the backup.
- A project's plant recipes are `<content>/plants/species.json`, shaped like `made/plants/species.js`.

### Rig and motion

- Tripo delivers every model about 1 m tall: give the true `--height` at intake, never guess it.
- On load, a clip's hips keep their height and lose their travel across the floor.
- A clip whose length is not a whole number of samples ends on one more key at its true end. A track with over a third of its keys between samples was keyed 60 times a second: its clip is named as a warning and passes.
- `rig clips` grounds lying, kneeling and hand-down poses unless `--no-ground`; frames where a foot is lowest never change.
- The marks' limits were tuned on a small set of hand-marked clips; contact is within about 2 frames of the hand mark. A ground punch reads as a landing, a raised fist as a gesture, and a socket's tip is one forearm along it, for an unknown weapon length.
- `motion audit` blends are the plain textbook fade and inertial blend; a game whose blend differs is judged by the closer one. Its limits judge only what a change adds over the two clips played alone.
- pnpm refuses a package release younger than a week.

### Studies

- The Study page and `study` need ffmpeg 5.1 or newer on PATH; ffprobe is not used. A take's frame rate is ffmpeg's rounded figure snapped to the nearest usual rate.
- Frame n is the n-th picture ffmpeg decodes. The page shows the middle of frame n, the same picture only for a take that starts at 0 with a steady frame rate: a variable-rate capture may be a frame off.
- `study detect`'s limits were tuned on the synthetic sample study only (`sample/studies/synthetic`, its truth in its `study.json`), not yet on a real game's take.
- A span's `to` is the time its last frame ends; the page and `study show` print its last frame.
- The stage's frame is the pair's: figure A stands at the origin, B on the +x line from it unless something else fixes the turn. A camera key alone is solved in its own pair frame; keys tied to the key before (camera still, camera turning in place plus a figure, figures or ground points still: two things at least) share one world. The path runs in that world between tied keys, else in pair terms (`study camera --step` says which).
- Upright figures under a level camera never decide the lens: the scene stretched in depth with a matching lens gives the same picture, on any number of frames. A camera turning in place past two fixed ground points, or a figure's joints from its pose key, can. Else a shot's lens is set by hand, carried from the nearest shot that has one, or assumed 35 degrees.
- One standing figure alone leaves the camera's height open: hold it, click the horizon (two points where flat ground meets the sky far away), or use joints. A hillside or a tree line is not a horizon.
- Each number of a camera key says how it was got: measured, held, set by hand, carried or assumed. "Measured" means the points decide it given what was set; "held" means the fit agrees only because something was held.
- The fit lets a standing figure's head lean a tenth of its height for the cost of a 2 px click, and takes a standing figure's height as known to 3%; a crouch is said per key as a share of the standing height (`--stance`, the page's height field), known to 5%. Clicks are taken as 2 px off per 1080 rows of the take.
- A stage file from before card 53 holds fits the reader no longer trusts: run `study camera refit <name> --take <take>` once per take (the page refits a take's keys at the first camera change).
- Pose keys, their handles and the joints a not-standing figure pins are on the content's `kit/motions/body-female.glb` skeleton scaled to the figure's height; the ghost drawn is the bench entry following that skeleton, so a handle may sit a few centimetres off its mesh.
- The picture assumes square pixels and its centre on the lens axis: a cropped or reframed recording puts every camera off.
- A project's old moves (`move.json`, `marks.json`, `lifts/`) are not read: convert each once into a study.

## The sample

`sample/` is a small content set laid out like a project's content folder; the Studio's own `studio.config.mjs` names it, so every page and tool runs without a game.

- Every model in `sample/assets/` is by Quaternius, CC0 1.0, from Poly Pizza, kept byte for byte, except the character, converted with `rig intake --keep-clips` (map `pipeline/rig/maps/quaternius.json`).
- Sources: `CHARACTER_ADVENTURER` https://poly.pizza/m/ZwF0K7WBmu (pack Ultimate Modular Women), `TABLE_PEDESTAL` https://poly.pizza/m/yYEEJzKxb4, `CHAIR_BENTWOOD` https://poly.pizza/m/kLViSk9EhX, `CRATE_WOOD` https://poly.pizza/m/NlXe0ZJGUd.
- `LAMP_STREET` https://poly.pizza/m/Bq1Qj4DAre, `TREE_PINE` https://poly.pizza/m/gX8WmgkeEm, `WALL_STONE` https://poly.pizza/m/CkF171SeTV, `BUCKET_WOOD` https://poly.pizza/m/83obI9bNun.
- Everything else in `sample/` was written for this repo, CC0.
- Sizes are the box of every vertex in the rest pose, written x, z, y in metres. The crate, bucket, wall and tree have no real front: `+Z` is the axis they face in the file.
- The character is the Studio's end-to-end proof of `rig intake`: it must pass `rig check`.
- `sample/vfx/example.js` is the sample VFX: a ring under the target and dots off the blade, with a freeze, a shake, a flash, a dim and the target's reaction at its one beat.

## The Claude layer

What every game project shares, in `claude/`. A project's own `CLAUDE.md` is the higher home and wins over it.

- `rules.md`: the shared rules, pulled into a project's `CLAUDE.md` by the line `@studio/claude/rules.md`. `board.md`: the board's rules. `board.layout.json`: the default board layout.
- `agents/`: `builder` (one card in a worktree), `reviewer` (read-only check of one change), `tripo-operator` (one asset through Tripo in the user's Chrome).
- `skills/`: `orchestrate` (runs the cards the user names; typed by the user only), `concept` (concept pictures), `lab` (an isolated look lab).
- `hooks/`: `no-comments.mjs` (after each write, flags comments in code), `studio-read-only.mjs` (blocks writes under a project's `studio/` outside a Studio session), `fill-studio.mjs` (at session start, fills an empty `studio/`).
- `claude sync` copies `agents/`, `skills/` and `fill-studio.mjs` into the project's `.claude/`; `--check`, run by `verify`, fails on a difference. It never deletes a copy the Studio no longer has.
- `fill-studio.mjs` runs from the project's copy, because in a new worktree `studio/` is still empty when it starts.
- No plugin: Windows-side Claude has no plugins and cloud sessions skip project plugins.

To adopt it in a project:

1. Put `@studio/claude/rules.md` at the top of the project's `CLAUDE.md`, and delete from it every rule that file already holds.
2. Copy the `hooks` block of `claude/settings.example.json` into `.claude/settings.json`.
3. Run `node studio/bin/studio.mjs claude sync` and commit `.claude/agents`, `.claude/skills` and `.claude/hooks/fill-studio.mjs`.
4. Set `tripo` in `studio.config.mjs`, and restart Claude so it loads the agents.
