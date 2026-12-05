---
title: Prop page and scene inspector fold-ins
status: doing
track: step-2
needs: [9]
---
Rows 'Prop page' and 'Scene inspector' of section 8: variations by seed, current against proposal, comments with camera, part swap and recolour, prop sources; inspector, perf display, GPU timer, camera links.

## Log
- 2026-12-05: started, with the browser: the prop source for props built in code, the prop page fold-ins (seed variations, current against proposal, comments with the camera, the prop's own camera, tag chips, part swap and recolour) and the scene inspector fold-ins (click to inspect, one meter panel, camera links).
- 2026-12-05: merged and pushed (76148ac). Prop source: a config key names a project module that lists kinds and builds a three.js object from a kind and a seed; the catalogue lists its kinds as assets; the props page, prop-shot, prop-pictures and the scene loader build them in the page, bake and regions skip them with one line. Proof: the sample has two code-built props (one seeded with a proposal, one that turns) placed in the yard; a real project's module, read-only, lists its 517 kinds and five of them build in the Studio page. Prop page: seed field, reroll and a 3x3 grid ('prop-shot --seed --grid'); current against proposal side by side ('props proposals|accept|drop'); comments as notes with the seed and camera, reopened exactly ('inbox about <id>'); the prop's own view ('prop-shot --view own'); tag chips ('props list --tag'); part swap and recolour saved as a variant record ('props variant'). Scene page: an inspector (key I), meters with GPU time in the effects panel (key M), the camera always in the address and a button that copies the look command. All shown in a browser on the sample. Not covered: water under a code prop that floats; prop-shot on a project that lives in a worktree of another repository (the shot service's limit, lifted by the shots work).
- 2026-12-05: merged (61f0cc3): an asset or code-built prop that says ground: water stands on a sheet of the Studio's water on the props page and in prop-shot; shown alone, a place keeps the whole scene's horizon and sun shadow box. Both still to be seen in a browser.
- 2026-12-05: merged (40e677d): the inspector's command-line twin is 'scene at': on the sample, a pixel of one camera answers the lamp prop with its asset, part and material; a point on the court wall answers the place mesh with its slot and the stone set a swap gives it. Every page now reads ?node= through one shared function (resolved in node on the sample; to be seen in a browser).
