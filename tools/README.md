# Tools

## The command line

- `../bin/studio.mjs` holds one table of verbs, each naming its tool, a one-line help and how its arguments are built: a new verb is one entry there.
- Tools run in the folder the command was typed in (`dev` in the Studio folder), with `STUDIO_PROJECT` set to the project root; Python is `python3`, `python` on Windows.
- `board`, `card` and `wiki` fill `--cards`, `--out`, `--later`, `--wiki` and `--root` from `studio.config.mjs`; the rest of the line is passed on.
- `claude sync` adds `--project <project root>` unless the line names one or it runs inside the Studio.
- `update.mjs` refuses uncommitted changes in `studio/` or in the project's Claude copies, and commits only `studio` and those copies.
- `exportCode.mjs`: Studio paths are from the Studio root, `--to` from the project root; `studio-export.json` keeps per file its Studio commit and a hash of its text with LF line ends, so a Windows checkout reads the same; `import.meta.glob` is followed when its pattern is a literal string or array of strings (options ignored), and a computed pattern cannot be followed: it is named and its files must be given by hand.
- `verify` checks the imports of the files git lists in the Studio and the project's page folders (tracked, and untracked ones not ignored), never under `.claude/`, `node_modules` or the out folder.
- Exported files are copied unchanged: their JSON imports carry no `with { type: 'json' }`, which bundlers accept and plain Node refuses.

## Bake and export

Node only, no browser, except `bake prop` decoding a WebP texture (below); code in `export/` (rules and the builder interface in `export/README.md`).

- `node studio/bin/studio.mjs export ue <model.glb | builder.mjs>... --out <folder> [--flat <m>] [--json] [-- <words for the builder>]`: one GLB per input that Unreal imports cleanly, with `<name>.json` beside it, and one line per mesh: triangles, flat ones dropped, triangles per material, size, bytes; exit 1 when an input fails.
- `node studio/bin/studio.mjs bake prop <model.glb> <out.glb> [--triangles <n>] [--error <share>] [--texture <px>] [--quality <q>] [--maps all|base|none] [--matte]`: a generated model welded and cut by `cut.mjs` to about `<n>` triangles or as far as `--error` allows (default 0.03 of its size), its textures written by `lighten.mjs`, its maps kept, reduced to the colour (`base`) or dropped (`none`, keeping the UVs), metal set to 0 (`--matte`), textures shrunk to `<px>` (default 1024, JPEG at quality 75 when opaque) and the geometry packed like the bake's; one line: triangles before and after, textures, bytes. Node has no WebP decoder, so a model holding a WebP texture needs Chrome (in a worktree, the shot service) with `--maps all` or `base`; `--maps none` never opens a picture and needs nothing.
- `cut.mjs` (welds, then cuts within an error bound) and `lighten.mjs` (textures shrunk; with `opaqueAsJpeg` every texture rewritten, opaque ones as JPEG) are the one cut and the one texture pass of `intake` and `bake prop`; `export/glb.mjs` holds the one GLB reader and writer and the meshopt packer the bake uses.
- Required extensions read by the bake, `bake prop`, `export ue` and `regions`: `EXT_meshopt_compression` (decoded on reading), `KHR_mesh_quantization`, `EXT_texture_webp`, `KHR_texture_transform` and `KHR_materials_*` (both passed through untouched); any other is refused with its name and why (Draco: no decoder; KTX2 textures; GPU instancing; material variants).
- `node studio/bin/studio.mjs probe floating <model.glb | node path>... [--tolerance <m>] [--ground <y>] [--most <n>] [--json]`: one line per part that no chain of touching parts links to the ground, with its triangles, size, centre and height; a node path takes the still props of the node and the places under it, placed, on the ground at the node's level; exit 1 when any floats (probes in `probe/README.md`).
- `node studio/bin/studio.mjs probe clash <node path>... [--tolerance <m>] [--meshes] [--most <n>] [--json]` (`probe/clash.mjs`): every pair of the node's props (and the places' under it) whose boxes, footprint from the record's size and height from the level up, run into each other deeper than the tolerance (default 0.02 m) on every axis; `--meshes` then tests the placed models of each such pair and keeps it only when their surfaces cross that deep (the depth is where the crossing triangles of both overlap), so a chair under a table passes; a prop whose model does not read is judged by its box; exit 1 on a clash.
- `node studio/bin/studio.mjs probe reach <node path>... [--cell <m>] [--most <n>] [--json]` (`probe/reach.mjs`): on a grid at the node's level, a person of the body's radius walks from every camera standing at eye height under the node (from the edge of its box when none does) around the footprints of the props taller than a step; lists the cameras standing inside a prop, the places under the node no one reaches and the props no one can walk up to; exit 1 when any.
- `node studio/bin/studio.mjs bake <node path>...` (`bake/nodes.mjs`): after the bake, per place with props one GLB of its own props merged by material and the tree file, into `<out>/nodes/` (format in `scene/README.md`).

## Shots and perf

Every picture and measure goes through the shot service (`service.mjs`); Chrome is started only by `chrome.mjs` (`chromePlan` decides the binary, flags and environment, `planLines` prints them, `startChrome` runs them); a project page goes to its checkout's page server (`pageServer.mjs`); a page job (`pageJob.mjs`) opens it, waits for its ready signal (`signals.mjs`), plays steps (`steps.mjs`), shoots or measures with `pageMeasure.js` injected before the page's own code.

- `studio look page:<name> [--view <name>]... [--query <q>] [--ready <signal>] [--size WxH] [--plain] [--out <folder>] [--steps <file.json>] [--frames <n> --every <ms> [--video <file>]] [--at <git ref>] [--gpu] [--headed] [--keep-going] [--dry-run]`: each named view (all by default) at its address, base query first, then the view's, then `--query` (a later word replaces an earlier one with the same key); one sheet, or with `--plain` one unlabelled full-size picture per view or shoot step into `--out`; prints the card that drew and each view's load time.
- `--at <ref>`: shoots the same views now and at that commit, in a worktree made under the main checkout's `.claude/worktrees/studio-at-<sha>` (submodule filled, packages installed from the store only, the baked models copied then baked again), removed after; prints how many pixels differ. Works for scene views too.
- `--frames <n> --every <ms>`: pictures `00000.png` on into `--out`; with the page's `hooks.frame`, each frame is stepped in page time instead of waited for; `--video` joins them with `ffmpeg` when it is on the machine (no encoder package), else says where the frames are.
- A steps file is a JSON list; each step names one action: `{ "press": "KeyW", "times"?: n }`, `{ "hold": ["KeyW", "KeyA"], "ms": 800 }`, `{ "click": [x, y], "button"?: "left" }`, `{ "wait": 500 }` or `{ "wait": "<signal>", "ms"?: most }`, `{ "eval": "<expression>" }`, `{ "time": 21.5 }` (through `hooks.time`, else `window.studioTime`), `{ "shoot": "<name>" }`, `{ "frames": n, "every": ms, "name"?: "<prefix>" }`; key names are Playwright's; it must take at least one picture.
- `studio perf page:<name> [--view]... [--query] [--ready] [--no-query] [--forget <storage key>]... [--read <selector>]... [--each key=a,b] [--size WxH] [--frames <n>] [--warm <s>] [--move <name>] [--cpu-profile] [--snapshot <file>] [--replay <file>] [--ab <ref> [--rounds <n>]] [--budget <file>] [--gpu] [--headed] [--json] [--dry-run]`: a fresh page per view and per `--each` value; its load time and what it fetched (bytes and files per kind, the largest); `--warm` seconds, then `--frames` frame intervals standing still and again along `--move`: mean, p50, p95, p99, worst, and per frame GL calls, draws, triangles, GPU time by timer query when the browser has one, the textures, buffers and programs alive and those made while measuring; the bench hook called once then three times, the median per pass; the spend hook; `--cpu-profile` adds Chrome's GPU-process busy share from a trace and the page's CPU own time by function and file; written to `<out>/shots/perf-<name>.json`.
- A measure that cannot be taken (no timer query, no hook, no trace) is a warning, never a failure; page errors are printed, not fatal.
- `--ab <ref>`: this tree and the commit in turn, A B then B A for `--rounds` rounds, each run a fresh page; prints per view the medians and the difference of each pair (median, least, most).
- `--budget <file>`: `{ "<measure>": most }` or `{ "<view>/<measure>": most }`; page measures: `load.ms`, `load.mb`, `still.mean|p50|p95|p99|worst|gpu|calls|draws|triangles`, the same under `moving.`, `allocations.textures|buffers|programs|framebuffers`, `bench.<pass>`, `spend.<effect>.<figure>`; scene measures: `<set>.frame.moving|still`, `<set>.step.<step>.ms|draws|triangles`; exit 1 over any.
- `--snapshot <file>` writes `{ page, query, size, view, state }` from the state hook; `--replay <file>` opens the same page, query and size, restores the state, then measures.
- With `--gpu`, `nvidia-smi` is read meanwhile (watts, temperature, load, clock) and the shot service is stopped past 80 C or 120 W (`cardWatch.mjs`).
- The Studio's own pages: `render/pace.js` gives `window.studioUncap`, `render/frame.js` gives `window.studioSpend` (the frame's steps: ms, draws, triangles).
- `studio shots gpu [--gpu] [--dry-run]`: the machine, the Chrome command and environment, then the renderer and vendor strings the browser reports and whether it has a timer query.

## Checks

- `studio verify --changed <ref>` (`changed.mjs`): the files changed since that commit (committed, staged, unstaged, new; inside the Studio submodule, those since the commit the ref pins); each check runs only when one of its inputs changed: config (`studio.config.mjs`, `config.mjs`), Claude copies (`.claude/`, the Studio's `claude/`), imports (any `.js`, `.mjs`, `.html`), scenes (the content's `scenes/`, `views/`, `catalogue/`, the Studio's `scene/`), bake (the content's model folders, the Studio's `bake/` and `export/`), the project's checks (a string on any change, `{ run, inputs }` on its inputs).

## Scenes

- `studio scene convert <scene file>... [--views <folder>] [--dry-run]` (`scene.mjs`, code in `scene/convert.mjs`): each `scene/1` file rewritten as `scene/2` in place and its cameras' `under` made node paths; areas become nodes under the root (ids from their names), each prop goes under the smallest area holding its point, else under the root (ids from its asset, numbered), glows and spots likewise, `terrain`, `light` and `paths` stay on the root; a camera under no area makes a `group` node; prints the counts before and after, refuses a file already `scene/2`, then checks the result.
- `studio scene check [--quiet]`: every scene file, its sub-files and the cameras of `views/`: every parent exists, no parents in a circle, ids unique among siblings, every `sees` names a node, every camera's `under` names a place of its scene, every prop's asset has a record, scene-wide fields on the root only; a box or a prop's footprint outside its parent's box is a warning; exit 1 on a problem. `verify` runs the same check.
- `studio scene load <path>... [--props]`: what the node loader reads and builds for a node path without a page: the scene files read, the places and their props, the assets and their bytes.

## Motion

- `studio marks <clips.glb> [--clip <name>] [--out <folder>] [--json]` (`marks.mjs`): each clip's marks file `<clip>.marks.json` beside the glb, or in `--out`; `--json` prints them and writes nothing (format in `motion/README.md`).
- `studio clips list <clips.glb>...` (`clips.mjs`): every clip of the files, one line each from its marks.
- `studio clips distance <clips.glb>... [--from a,b] [--to c,d]`: the gap from the last pose of each clip to the first pose of each other, as a table: which clip can follow which without a pop.
- `studio clips merge <clips.glb>... --on <character.glb> --out <file.glb> [--clip <name>]...`: the character with its own clips and the files' clips, then `rig check`.
- `studio clips teardown <clips.glb> --clip <name> [--ready <clip>] [--ready-in <clips.glb>]`: the timing figures of one clip, blow by blow, and each socket's speed and peaks (figures in `motion/README.md`).
- `studio motion audit <sequence.json | graph.json --case <name>>` (`motionAudit.mjs`): plays a sequence of clips, or a case of a graph, through its blends and prints, at each change, the speed and push of the hands, feet, hips and sockets; exit 1 on a snap or past the sequence's limits (format in `motion/README.md`).
- `studio motion graph check <graph.json>` and `studio motion graph case <graph.json> <case> [--steps]` (`motionGraph.mjs`): a `studio-graph/1` file checked (clips, reach, every transition's blend through the pop test), and one of its cases printed as a sequence (format in `motion/README.md`).

## Materials

Python 3 with numpy, scipy and pillow (`pip install numpy scipy pillow`); `STUDIO_PYTHON` names another Python, such as a virtual environment's. Files are in `<content>/materials/` (`content` in `studio.config.mjs`).

- `studio pbr build <name> [--joints courses|darker|flat] [--strength <k>] [--rough <r>] [--size <px>] [--tile <m>]`: `<name>_normal.png` and `<name>_orm.png` derived from `<name>.png`, and both named in `<name>.json`.
- `studio pbr set <name> <downloaded folder> [--contrast <k>] [--saturation <k>] [--level x,y] [--relief <k>] [--flip] [--size <px>] [--tile <m>]`: a Poly Haven (`*_diff`, `*_nor_gl`, `*_arm`) or ambientCG (`*_Color`, `*_NormalGL`, `*_Roughness`, `*_AmbientOcclusion`) set made into the material, tinted to the mean colour of the `<name>.png` already there, the set kept in `source/<name>/`.
- `studio pbr tint <name> (--colour <#rrggbb> | --like <picture>) [--from <picture>] [--contrast <k>] [--saturation <k>]`: the colour picture moved to another mean colour, its pattern kept.
- `studio pbr audit [--most <px>] [--json]`: maps missing or not named, sizes, files no json names, painted light; exit 1 on a problem.
- A material is `<name>.png` (colour, sRGB), `<name>_normal.png` (OpenGL: green up), `<name>_orm.png` (red occlusion, green roughness, blue 0) and `<name>.json` (`tile` in metres, `normal`, `orm`, `metal: true` for metals, `source`: how the maps were made, enough to make them again).

## Sounds

ffmpeg on the PATH; `process`, `loop` and `synth` also need Python 3 with numpy and scipy (as above). Files are in `<content>/sound/`; `candidates/` is for listening and is not committed.

- `studio audio search [<row>...] [--per-query <n>] [--per-row <n>] [--dry-run]`: CC0 previews from Freesound for the rows of `queries.json` into `candidates/<row>/`.
- `studio audio music <brief> [--takes <n>] [--dry-run]`: takes of a brief of `music.json` through OpenRouter (paid), into `candidates/music/`, the cost into `log.json`.
- `studio audio voice [<row>...] [--dry-run]`: every take of `voice.json`'s lines through ElevenLabs text to speech (paid), into `candidates/<row>/`, the credits into `log.json`.
- `studio audio effects [<id>...] [--list] [--again] [--credits] [--budget <credits>] [--dry-run]`: the cues of `cues.json` (`[{ id, prompt, seconds, influence? }]`) with no `<id>.mp3` yet through ElevenLabs sound effects (paid), into the sound folder, the credits into `log.json`; about 40 credits a second.
- `studio audio add <row> <file>... [--note "<author, licence>"]`: files of your own made candidates of a row.
- `studio audio edit <code> "<what changed>" [--cut <a,b>] [--semitones <n>] [--tempo <k>] [--fade <s>]`: a new candidate of the row from one.
- `studio audio keep <code>...`: every other candidate of those rows moved to `candidates/archive/`.
- `studio audio process <row>... [--loudness <dB>] [--highpass <Hz>] [--lowpass <Hz>] [--reverb <wet>] [--widen <s>] [--echo <s:gain,...>] [--echo-lowpass <Hz>]`: each candidate left in the row trimmed, levelled and written `<row>-<n>.ogg`, set in `manifest.json`; the steps run in the order highpass, widen, echo, reverb, lowpass.
- `--widen <s>`: the right side delayed by that many seconds, so a mono voice spreads across both ears (0.0006 is a little, 0.0013 wide).
- `--echo <s:gain,...>`: echo taps, each a delay in seconds and its loudness, made duller by `--echo-lowpass` (default 3500 Hz); the sound grows by the longest delay so the last echo is not cut.
- `studio audio loop <code> <id> [--start <a,b>] [--end <a,b>] [--context <s>]`: a music candidate cut where its end matches an earlier moment, cross-faded, written `<id>-1.ogg`, its loop in `manifest.json`.
- `studio audio synth [<id>...]`: the recipes of `synth.json` written `<id>-<n>.ogg`, set in `manifest.json`.
- `studio audio check`: every file of `manifest.json` (and `cues.json`) is there and every sound file of the folder is listed; exit 1 otherwise.
- `--dry-run` on `search`, `music`, `voice` and `effects` prints each request with the key's name in place of the key and sends nothing; the keys come only from the environment: `FREESOUND_API_KEY`, `OPENROUTER_API_KEY`, `ELEVENLABS_API_KEY`.
- `manifest.json` (what a game reads): `{ "<id>": { "files": ["<id>-1.ogg"], "made": "synth|process|loop", "loop"?: { "start": s, "end": s }, "from"?: [{ "code", "url"?, "author"?, "license"?, "model"?, "note"?, "file"? }] } }`; a looped file ends at `loop.end` and plays on from `loop.start`.
- `candidates/index.json`: `{ "<row>": [{ "code": "<row>.<n>", "file", "duration", ... }], "archive": { "<row>": [...] } }`; a code is never given twice in a row.
- `queries.json`: `{ "<row>": { "queries": ["short physical words"], "duration": [min s, max s] } }`.
- `music.json`: `{ "<brief>": { "model": "<OpenRouter model that makes audio>", "prompt": "<words>" } }`.
- `voice.json`: `{ "voice": { "id": "<ElevenLabs voice id>", "model": "<ElevenLabs model id>", "name"? }, "lines": { "<row>": { "use": "<when it plays>", "takes": [{ "text", "stability"?, "count"?, "name"? }] } } }`.
- `synth.json`: `{ "<id>": { "variants"?: n, "vary"?: share of pitch change per variant, "seed"?, "width"?: s, "echo"?: { "taps", "lowpass" }, "reverb"?: { "wet", "length", "decay", "damp" }, "layers": [layer] } }`; a layer has `kind` (`tone` with `wave` sine|saw|square|pulse, `duty`, `from`, `to`, `glide`; `horn`; `noise` with `colour` white|pink|brown; `chime` with `notes` and `gap`; `crackle` with `density`; `sample` with `file` in `sources/`, `start`, `rate`, `stretch`, `reverse`) and `at`, `gain`, `attack`, `decay`, `length`, `highpass`, `lowpass`, `sweep`, `pan`, `tremolo`, `fade`, in seconds and Hz; the steps after the mix run in the order width, echo, reverb.
- `wave: "pulse"` with `duty` (default 0.5): a square wave high for that share of each cycle; 0.5 is `square`, smaller is thinner and more nasal.
- `kind: "horn"`: a brass voice: two `wave` voices (default saw; pulse or square too) `detune` semitones apart (default 0.09), pitch from `from` to `to` over `glide` with a short scoop up at the start, `vibrato` (share of pitch, default 0.003) growing in over the second after the attack, through a low-pass that opens from `cutoff` (default 180 Hz) by `bright` (default 1200 Hz) as it gets loud; `attack` defaults to 0.12 s.
- `sweep`: `{ "points": [[s, Hz], ...], "q"?: 0.8, "filter"?: "lowpass"|"bandpass" }`: a resonant filter whose cutoff goes through each point (seconds from the layer's start), evenly in pitch between two, held before the first and after the last; one way is two points, back and forth is more (`[[0, 300], [0.25, 2400], [0.5, 300]]`); any layer kind.
- `stretch` (sample layers): the recording made that many times longer at the same pitch (applied after `rate`), by a phase vocoder (2048-sample frames, a quarter frame apart): sustained sounds come out clean, sharp attacks smear over about 40 ms and a big stretch sounds a little metallic.
- `file` (sample layers): one recording, or a list of them for one recipe whose variants differ: variant n takes the nth, starting again at the first when there are more variants than files.
- `pan`: a number from -1 (left) to 1 (right), or two numbers `[from, to]` for a pan that moves evenly over the layer; on a `sample` layer too.
- `fade`: `[in, out]`, each a share of the layer's length from 0 to 1 (together at most 1): its loudness rises evenly from silence over the first share and falls evenly to silence over the last (`[0, 0.33]` fades a cut recording's last third so it does not click); any layer kind, applied after `tremolo`, before `gain`.
- `tremolo`: `{ "rate": Hz, "depth": 0 to 1, "shape"?: "sine"|"triangle"|"square" }`: the layer's loudness shaken `rate` times a second between full and `1 - depth` of it, starting at full (default depth 0.5, shape sine; square has softened edges so it does not click); any layer kind.
- `from` of a synth sound in `manifest.json`: `synth` adds `{ "file": "sources/<file>" }` for each recording its recipe names that has no entry of that file yet, and keeps every entry already there (written by hand or another verb), even one of a recording the recipe no longer names.
- `echo`: `{ "taps": [[s, gain], ...], "lowpass"?: Hz }`: echo taps on the whole mix, each a delay and its loudness, made duller by `lowpass` (default 3500 Hz).
- `sources/`: recordings the recipes use; a Freesound one carries its id in its file name, which credits it.
- Every output is Ogg Opus at 128 kbit/s and 48 kHz, peaks at -1 dB.

## Board and wiki

Python 3, standard library only. Run from the project root; every path is from there.

- `python3 studio/tools/board.py --cards <board folder> --out <BOARD.md> [--later <LATER.md>] [--json]`: builds the board page from the cards and the `layout.json` of the cards folder (format in `claude/board.md`; a folder without one gets `claude/board.layout.json`), prints the next free number, the answered cards and every problem (exit 1); `--later` receives the cards of the layout's `later` block; `--json` prints the board for the VS Code panel instead of writing.
- `python3 studio/tools/card.py --cards <board folder> new "<title>" --status <status> [--field key=value]... [--needs 3,4] [--body "<text>"] [--log "<text>"]` makes a card with the next free number and prints its path; `card.py --cards <board folder> log <number> "<text>"` adds a dated log line; `card.py --cards <board folder> status <number> <status> [--log "<text>"]` changes its status. Values are checked against `layout.json`.
- `python3 studio/tools/wiki.py --wiki <wiki folder> [--root <project root>]`: writes the wiki's `open.md`, `to-make.md` and each folder's `## Pages` list, prints every problem (exit 1). Optional `<wiki folder>/wiki.json`: `command` (the command named in the gathered pages), `catalogue` (asset records folder, for wanted props), `icons` (svg folder for the `icons` key), `people` (wiki folder of people pages), `tiers` (key to label, in order), `panel` (read by the VS Code panel only, see `vscode/README.md`).

## Stats

- `stats.mjs`: hours, tokens and kinds of work from Claude Code transcripts (`node tools/stats.mjs --help`); a project is the last folder of the session's working folder, without any `.claude/worktrees/...` part and compared without case, so the WSL copy, the Windows copy and worktrees count as one (`--alias name=other` merges the rest, `--project` takes the merged name); in each 15-minute stretch every folder, tool, command and agent brief goes to the first rule of `stats.kinds.json` it matches, the stretch takes the kind with the most matches, and the words of the prompt decide only when nothing matched.
- Its figures: wall-clock hours (the union of the main sessions' active stretches), active hours (the same stretches summed, so sessions side by side count twice), subagent hours, sessions, subagents, prompts, turns (answers of the model, each message counted once across files), tokens by kind (input, output, cache read, cache write) per project and per day, messages and output tokens by model, tool calls by tool; `--project` narrows every figure to that project.

## Rig

Node only, no Blender, no browser (code and formats in `rig/README.md`).

- `studio rig check <file.glb>... [--json]` (`rigCheck.mjs`): passes only when each file is on the Studio skeleton (names, tree, required bones, T-pose directions and rolls, metres, facing, feet on the ground, no transform above Hips, extras, sockets, clips; helper nodes are counted, not faulted); one line per fault, exit 1; a clips file without a mesh is checked the same way, without the ground.
- `studio rig intake <file.glb> --out <file.glb> [--family <name>] [--height <metres>] [--keep-clips] [--no-parts]`: any rig of a known family to a character on the Studio skeleton (mesh rebound to the T-pose); prints the family, the bones mapped, folded, dropped and kept as extras, the helper nodes kept, the mesh nodes renamed, what was inserted or turned, the height, the rigid parts and the bone each hangs on, then runs `rig check` on the result; `--height` (sole to the top of the mesh) is required for Tripo; another rig in the file (a weapon with its own bones) is written as `<out>.<name>.glb` with its share of the source's clips and named in the report, unless `--no-parts`.
- `studio rig clips <file with clips.glb> --on <character.glb> --out <file.glb> [--family <name>] [--ground]`: the clips of a source rig, once, into clips on the Studio skeleton made for that character (its rest, its leg length), written on its skeleton without the mesh, with the source's sockets the character lacks; they play on any Studio character with plain glTF playback; `--ground` keeps lying, kneeling and hand-down poses on the floor.
- `studio rig report <file.glb>... [--json] [--save]` (`rigReport.mjs`, code in `model-lab/report.mjs`): the model lab page's report, the same code: `rig check`; on the skeleton, each clip's marks and the `clips distance` table; off it, every family map tried on the names (found, body bones, required bones, refused, faults) and the `rig intake` command that converts it, or none for a model that is not a humanoid rig; `--save` writes it to `<out>/model-lab/<file>.json` for the page without the dev server; exit 1 when a file is off the skeleton. There is no `rig intake --dry-run`: this is its equivalent.
- `studio rig chains <character.glb> --spec <chains.json> --out <file.glb>`: tail, hair, coat and sleeve chains added to a character on the Studio skeleton from a short JSON (format in `rig/README.md`); the recipes stay in the game.

## Labs

- `studio fx list [--json]` (`fx.mjs`): every feature, effect and profile with whose it is (Studio or project) and its file, then the problems of their notes; exit 1 on a problem.
- `studio lab new <name> [--topic "<words>"]` (`lab.mjs`, code in `lab/scaffold.mjs`): an isolated look lab in `<content>/labs/<name>/`: `BRIEF.md` with the topic, `CONTRACT.md` (the contract section of `lab/README.md`), `effects/example-tint`, `sets/`, `reference/`, the page's address; refuses a lab already there.
- `studio lab list [--json]`: every lab with its brief's first line, its effects (id, family, label) and its kept sets, and whether it handed back `NOTES.md`.
