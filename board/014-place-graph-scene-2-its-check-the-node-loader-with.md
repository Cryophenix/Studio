---
title: Place graph: scene/2, its check, the node loader with isolation, node paths in every tool and page, bake per node
status: doing
track: step-2
needs: [9]
---
Plan section 7b. Placeholder's 5 scenes converted. perf measured with and without isolation on Placeholder's largest scene.

## Log
- 2026-12-05: first phase done on a branch, not merged yet (its pages wait for the browser): the scene/2 format written down, 'studio scene convert|check|load', the check inside verify, one node loader, node paths in look, perf, probe, bake and prop-shot, per-node bake, the sample yard in scene/2 with a place that sees another and a sub-file. Proof so far: five real scenes converted with every prop, area and camera kept (360 props, 27 areas, 22 cameras) and no problem reported by the check; on the sample, loading one place asks for 3 assets against 8 for the whole yard; the per-node GLBs load in three.js. Second phase: the pages, pictures and perf with and without isolation.
- 2026-12-05: merged and pushed (b0716f8, merge b5cb10d). On the sample in a browser: the scene page loads a place by ?node= (whole yard 12 props and 8 assets; the court, which sees the store, 8 props; the store, a sub-file, 3 props) and a camera by ?camera=, reloading with the camera's place when it is not loaded; the camera mode walks the tree up and down; the props page lists only a place's assets; a note taken in an isolated place reopens the same isolated view. look, prop-shot, probe, perf and bake take node paths. The whole yard in scene/2 equals its scene/1 picture pixel for pixel. perf on one view: 65 draws and 37 thousand triangles whole, 61 and 27 isolated, 45 draws isolated and batched. A 21-line script with plain three.js loads one place from the per-node GLBs and the tree file. Still open on this card: the first project's five scenes converted, and perf with and without isolation on its largest scene.
