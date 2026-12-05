# Rendering

One registry of everything the pages draw, the drawing switches that pick from it, and named profiles of switches.

- `features/<id>.json`: the features drawn by default (sun, sky, fog, shadows, textures, relief, glass, panes, water, props, levels, compressed-textures, looks, crystals, smoothing, tone, grass).
- `../scene/fx/<id>.json` and `.js`: the effects, off by default; adding one is dropping its two files there.
- `features.js`: the one reader of the feature notes and profiles, the Studio's and the project's (`effects`, `features`, `profiles` in `studio.config.mjs`, `lab/README.md`), for the browser, the bake and the tools; `NOTE_PROBLEMS` is what `verify` and `studio fx list` report.
- `registry.js`: the features at work on a page; `adoptEffect` adds a lab's effect at run time as a feature on trial (the lab page, `lab/README.md`); `kit.js`: the helpers every effect shares.
- `gpumemory.js`: counts the graphics memory the page holds (textures, buffers, render buffers, the window), naming the code that made each; `perf` prints it and the scene page's guard reads it.
- `glass-probes` captures one cube face a frame, only after the scene's meshes have stayed the same for `quiet` seconds; a dome's glass uses its capture once all six faces are drawn.
- `pace.js`, `pace.json`: every page's frame loop: at most `fps` frames a second (60; Effects, Frames a second, kept in the browser for every page), a frame drawn only when something changed, slower rates through `slowly(name, now)` (`water`, `idle`), `pacedFrame()` to wait for the next tick under the cap; it counts how long the page has drawn near its cap without a pause.
- `frame.js`: the frame as a list of steps (shadows, scene, sky, picture, map), each timed and counted; a feature adds to a step only through `plug`, and only to the steps its note's `plugs` names.
- `switches.js`: every drawing switch, its words and its default, and the one reader of them in the address; `switchGiven(name)` is false when the switch kept its default, `carriedSwitches()` the profile and switches of this address for a link to another page.
- `profiles/<name>.json`: named sets of switches (`plain`, `shapes`, `stone`, `frost`, `light`, `play`, `full`), picked with `profile=<name>`; adding one is dropping a file.

## What the code does not tell

- `fx` words apply in order on top of what is drawn by default: `glow` adds, `-water` removes, `none` keeps only what is never optional, `all` leaves out debug effects.
- Stand-ins for every model are `fx=-props`, models as delivered `-levels`, their textures as JPEG and PNG `-compressed-textures`; `look`'s `--stand-ins` and `--lod off` add those words.
- A switch resolves from its default, then the profile, then the query, then the hash after `&`, each winning; `set` merges per param.
- A feature marked `"live": false` is fixed when the page opens: `look` puts it in the query and a change on the live page reloads it; the other switches ride in the hash, so a kept page changes them without reloading.
- A feature asked for by name without what it `needs` is refused (a profile errors, a tool refuses, the live page warns); a default feature that loses what it needs is quietly not drawn.
- Off, a default feature still leaves a readable picture: flat colours, a flat blue sheet of water, stand-in boxes for the props.
- To see what each default feature brings: `look <view> --fx-missing`; each effect alone: `--fx-alone`.
- The sky and the shadows are timed as their own steps but drawn inside the scene's draw: the sky after the opaque things and before the see-through ones, so glass, halos and crystals lie over it.
- Step times come from the graphics card's own timers when the browser has them, else from the CPU; `perf`'s first line says which, and which card drew. Chrome here draws on the integrated Intel card: compare times only between runs on the same machine.
- A profile may carry `budgetMs`; `perf` says when the moving frame is over it. `--profile a,b` measures each profile on a page of its own, with its bytes fetched and its time to a first picture.
- `play`'s effects and its 16.7 ms are a stand-in until the game's frame budget is decided: the effects noted at about 1 ms or less on the Intel card.
- A feature that is off is not fetched: an effect's code and data load when it is first switched on, and models and crystals only when drawn at load.
- A group's name in `fx` stands for its effects (`frost`, `-stone`); a profile naming a `group` is that group's profile.
- Without `--profile`, `look` and `perf` take the profile of the one group whose effects `--fx` adds, keeping only the effects asked; anything else keeps `plain`.
- `perf` keeps each feature's latest measured cost in `<out>/shots/costs.json`, which the Effects panel shows; a feature never measured shows none.
- A feature's gain in `perf` is the frame with it, measured just before and just after, minus the frame with it alone off; features fixed when the page opens are not switched off there.
- Proof of a pipeline change: `same` at 0 pixels on a few saved cameras with no effects and with `--fx all`, baked files by hash, `verify`.
- The steps `copy` and `see-through` sit inside the scene's draw: one copy of the picture drawn so far is taken before the first see-through thing that reads it (the grown crystals), never a second drawing of the scene. In the plain picture the copy is the screen itself and is turned back into light in the crystal's shader, so highlights brighter than the screen are clipped there.
- Crystal pools lie on the floor height the bake gives each crystal (`floor`) and multiply the floor's light by the crystal's colour; a crystal without a floor gets no pool.
- A page names its own profile in `<meta name="profile">`; `?profile=` overrides it (props: `studio`). A feature noted `"page": true` is a page's own light: never on by default, left out of `all` and of group words.
- Surface slots (`slots.js`): `<content>/slots.json`, `{ "<slot>": { "parts": ["<ASSET_ID or *>/<material or node name, or *>"], "set"?: "<material set>" } }`, names parts of models as slots and gives each its default material set (`<content>/materials/<set>.json` and `.png`, as region looks read them); a part with a set is drawn with it, world-tiled.
- A swap is a feature note with `swap: { "<slot>": { "to": "<set>", "tile"?, "map"?, "shuffle"?, "cut"?, "colour"? } }` and `"live": false`: drawn (by default, a profile or `fx`), it draws its slots with its set; of several drawn, the last by `order` wins. `verify` and `scene check` check the slots, the sets and the swaps.
  - `tile`: the metres one picture covers (default the set's `tile`).
  - `map: "uv"`: the picture follows the mesh's own texture coordinates divided by `tile`, not world tiling.
  - `shuffle: true`: each band of the picture one `tile` high is shifted along by a random share and mirrored at random (walls of courses that must not repeat).
  - `cut: { rows, columns, stagger?, margin? }`: the picture is `rows` by `columns` stones, odd rows shifted by `stagger` of a stone, and each slab shows one whole stone, turned by quarters, kept `margin` of a stone from its joints; a slab is the points sharing a `slabSeed` (its stone chosen from the seed, its outline taken in plan, so floors), else a stone-sized block of a world grid. With `shuffle` too, the courses are shifted first, then cut.
  - `colour`: absent, the set's own colour (the mesh's colours left out); `"mesh"`, the picture tinted to the mesh's colour (material colour times vertex colours, over the picture's mean); `"own"`, the set's own colour times the mesh's vertex colours over their mean.
- A material set's json may name `relief: "<file>.png"` beside it: a height map, its height in the red channel (0 the deepest, 255 the face), laid like the set's picture; the other channels are free for an effect's own use.
- A slot drawn with `map`, `shuffle`, `cut` or a set with a relief samples one plane (the face's main axis, a picture's top up on walls, or the texture coordinates) instead of blending three, and gives surface effects, after the host's colour: `fxSlotUv` (the picture coordinates being drawn), `fxSlotUvDx`, `fxSlotUvDy` (their slopes on screen, unbroken across joints), `fxSlotTile`, `fxSlotColour` (the picture), `fxSlotSample(picture, uv)` (a read with those slopes), and with a relief the fact `relief` and `fxSlotRelief`. An effect that moves `fxSlotUv` in `color_fragment` moves the slot's normal and roughness reads with it (`relief-depth` does).
- A project's own drawing (a terrain module) gives its materials slots with `dressSlots(object, '*')` of `models/slots.js`; a surface effect acts on slots alone with `slots` in its note.
- A feature noted `"trial": true` is wired but not yet chosen: off by default, left out of `all`, group words, profiles and `--fx-alone` unless named, listed under "On trial" in the Effects panel.
- Snow caps, icicles and drifts are seeded from each ledge's own position, so a change in one court moves none elsewhere.
- `guard.js`, `guard.json`: the shared watch on frames timed by the graphics card, graphics memory and the 10-minute rule; the game imports it and `pace.js` (with `.d.ts` beside them); `live/guard.js` is only the scene page's profile step-down and banner. The arena, both portrait labs and the perf page's measuring draws go through the pace.
