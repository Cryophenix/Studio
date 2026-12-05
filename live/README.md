# The scene page

A scene of the content's `scenes/` on foot (`/studio/live/?node=<node path>`, the showroom by default, else the first scene by name): the isolation of that node built by `../scene/loader.js` (the whole scene for a scene's id), its props drawn at their levels of detail, walked in first person at eye height.

- `live.js`, `index.html`: the page. `#x,y,level,heading,pitch` (plan metres, degrees) keeps where you stand.
- `terrain.js`, `body.js`, `walker.js`: the ground as a grid, the walker's body and rules, moving it (F flies through anything, F again lands); `onfoot.js`: the keys, mouse look and the address of where you stand, shared with the props page.
- `cameramode.js`, `cameramap.js`: the named cameras and their panel.
- `fxpanel.js`: the Effects panel (profile, features, effects, params). `notes.js`: offers the note tool the drawn view, the camera and the props under each mark (`window.studioNote`, see `../feedback/README.md`).
- `guard.js`: watches frame times and graphics memory.
- `inspector.js`: I, then a click: what the object is (asset, node path, copy number, level of detail in use, triangles, materials and their textures, the look), with links to its prop page and record, its box outlined; the notes' marks name the same. Its command-line twin is `studio scene at` (a point, or a camera's pixel); the level of detail and textures in use are the page's alone.
- `meters.js`: the Meters at the top of the Effects panel (M or the button): frame time, graphics card time by a WebGL timer query where the browser has one, draws, triangles and WebGL calls of the last frame; Draw every frame keeps the page drawing so the times mean something.
- Copy look copies the `look` command of where you stand; the address always holds it (`#x,y,level,heading,pitch`).
- `perf.js`: what `studio perf` measures, loaded only with `?perf`.

## What the code does not tell

- C or the Cameras button: left and right go through every camera on the current level of the tree, up (or Enter) into the first place below, down back to the parent; `[` and `]` change the profile. L opens or hides the camera panel: a map of the place holding the camera's place, its places drawn from their boxes, with the camera and its field of view, then one line per camera, 1 to 9 and 0 jump to one, PgUp and PgDn move the numbers. `?camera=<path>` keeps the camera through a reload; walking or turning leaves the mode.
- `guard.js` reloads the page one profile lower (full, play, plain, shapes) when frames stay long or graphics memory passes the limit in `../render/guard.json`, and says why; after `steadyMinutes` near the frame cap it lowers the cap to `steadyFps`; off under automation, `?shot` and `?perf`.
- `?camera=<path>` without `?node=` loads the camera's whole scene; a camera whose place the page did not load (by the camera mode, its panel or `?camera=`) reopens the page with that place as `?node=`. C starts at the loaded place's camera. `?batch` merges each place's props by material (`../scene/README.md`).
- The ground's edge and the sun's shadow box follow the whole scene's box even when one node is isolated, so an isolated view shows the same horizon and shadows as the whole scene (a map's ground from a terrain module follows the loaded place).
- `window.place` names what the page loaded: the node path, its nodes, props, assets, the scene files read and `geometry`, its places' own geometry (`{ places, meshes, triangles, layers }`).
- `?shot` hides the interface. While `perf` measures, the page's own frame loop stands still and `window.shotProgress` moves, so the shot service sees it working.
- A page reloads when the dev server finishes a bake.
