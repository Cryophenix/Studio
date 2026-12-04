---
title: Place graph: scene/2, its check, the node loader with isolation, node paths in every tool and page, bake per node
status: doing
track: step-2
needs: [9]
---
Plan section 7b. Placeholder's 5 scenes converted. perf measured with and without isolation on Placeholder's largest scene.

## Log
- 2026-12-05: first phase done on a branch, not merged yet (its pages wait for the browser): the scene/2 format written down, 'studio scene convert|check|load', the check inside verify, one node loader, node paths in look, perf, probe, bake and prop-shot, per-node bake, the sample yard in scene/2 with a place that sees another and a sub-file. Proof so far: five real scenes converted with every prop, area and camera kept (360 props, 27 areas, 22 cameras) and no problem reported by the check; on the sample, loading one place asks for 3 assets against 8 for the whole yard; the per-node GLBs load in three.js. Second phase: the pages, pictures and perf with and without isolation.
