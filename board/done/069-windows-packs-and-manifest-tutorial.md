---
title: Packs work on Windows, and a short tutorial for the manifest
status: done
track: tooling
---
On Windows every pack fails ("Received protocol 'c:'"): the thread pool gives import() a plain file path. Done when the two changes below are in and `verify` packs places on Windows. Both were tried from the Frost Hold on 2026-12-24.

(a) In `tools/threads.mjs`, import `isAbsolute` from `node:path` and `pathToFileURL` from `node:url`, and in `run` replace `file: String(file)` with:

```js
file: isAbsolute(String(file)) ? pathToFileURL(String(file)).href : String(file)
```

(b) In `README.md`, put this text just above "## Install and run":

````md
## Set up a project

1. In your project's folder: `git submodule add https://github.com/Cryophenix/Studio.git studio`, then `pnpm --dir studio install`. Add `.studio/` to `.gitignore`.
2. Make the manifest, `studio.config.mjs`. It tells the Studio where your files are:

   ```js
   export default {
     content: 'content',
   };
   ```

3. Describe a first prop in `content/catalogue/CRATE.json`. The size is in metres; it is a grey box until it has a model:

   ```json
   { "label": "Wooden crate", "family": "storage/crate", "size": [1, 1, 1] }
   ```

4. Put it in a place, `content/scenes/yard.json`:

   ```json
   { "format": "scene/2", "nodes": [
     { "id": "yard", "name": "Yard", "kind": "scene", "box": [0, 0, 10, 10], "note": "A small yard" },
     { "id": "crate-1", "kind": "prop", "parent": "yard", "asset": "CRATE", "at": [5, 5] }
   ] }
   ```

5. `git add .`, then `node studio/bin/studio.mjs verify`: the last line must be `verify: ok`. `node studio/bin/studio.mjs dev` starts the pages.

Add a line to the manifest only when you need it:

| You want | Add |
| --- | --- |
| A page of your own | `pages: { map: { folder: 'pages/map', title: 'Map' } }` |
| Props made by code | `makers: 'makers'` |
| Walls and floors made by code | `places: 'places.js'` |
| Your own sun and sky | `daylight: 'daylight.json'`, a full copy of `studio/engine/world/daylight.json` to change |
| A command run before `verify` | `prepare: ['node bake.mjs']` |
| Your own checks in `verify` | `verify: ['node checks.mjs']` |

`sample/` is a full example. Every key is under "Project config" below.
````

(c) The README says `daylight` is laid over the default file, but `pipeline/world/daylight.mjs` reads it alone: a file with only some of the keys stops the pack. Lay it over there too, then shorten that row of the tutorial.

## Log
- 2026-12-24: 2026-12-24: Found from the Frost Hold: a tiny project and all 14 places fail to pack on Windows, and pass with (a) patched in memory; the tutorial was followed step by step and every key of its table tried.
- 2026-12-24: Done in tools/threads.mjs, pipeline/world/daylight.mjs and README.md: verify packs the sample and a project made from the tutorial on Windows, with a daylight file of two values.
