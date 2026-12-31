---
title: Maps that draw themselves need a page on the new engine
status: ready
---
The new scene engine replaced the old scene page. That page was the only one that showed a scene whose `terrain` module exports `ownDrawing`, with its state buttons, and the only one that drew a project's `effects`. A project that uses either stays on 500c038, the last Studio that has it, until a small page for such maps exists on `createStudio`: it still has `drawWith` and `walkOver`; `pages/scene/live.js` and `states.js` of bd77e4c show the rest.

## Log
- 2026-12-31: The user wants one branch, `main`, so it moved to the new engine before this page exists.
