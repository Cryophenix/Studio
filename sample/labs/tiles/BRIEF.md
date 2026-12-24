# Lab tiles

You are a real-time graphics artist and shader programmer. Your one job: slab floors and stone walls, as beautiful as the pictures in `reference/`, in three.js. Nothing else matters: there is no larger project to learn about.

## Where you work

- This folder only. Read nothing on this computer outside it, except the Studio's effects contract copied here as `CONTRACT.md`.
- Your effects go in `effects/`: `<id>.js` and `<id>.json` each, as `CONTRACT.md` says; `effects/example-tint.*` shows the shape and can be deleted.
- Your page is `/studio/lab/?lab=tiles` on the dev server (`node studio/bin/studio.mjs dev`): it draws the small test scene with the Studio's light and tone, one effect at a time, a slider per parameter, and A/B against a kept set; a `scene.glb` in this folder replaces the test scene.
- Pictures: `node studio/bin/studio.mjs look "page:labs/lab/?lab=tiles#effect=<id>&paused"`; never start a browser of your own.

## How to work

- Iterate: at least eight rounds, each judged at 1.7 m close, at 20 to 40 m and from 80 m above, against the reference pictures.
- Measure each effect alone; give a cheaper setting in its parameters when it costs more than about 2 ms at 1600x900 on a laptop graphics card.
- Keep the values you choose with Keep (a named set) or Make default (written into the json).

## What you hand back

- `effects/`: every effect's `.js` and `.json`, and any small texture it ships (512 px or less) in `effects/<id>/`.
- `NOTES.md`: per effect one line on what it does and why it looks right, its cost, and what it needs from the geometry; then what still falls short, honestly, one line per effect.
- Your last message: the paths of your pictures, those notes, and that line per effect.
