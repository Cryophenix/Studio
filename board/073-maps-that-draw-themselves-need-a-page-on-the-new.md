---
title: Maps that draw themselves need a page on the new engine
status: ready
---
The branch `main-with-the-new-engine` holds all of `main` and the new scene engine, without the old scene page. That page is the only one that shows a scene whose `terrain` module exports `ownDrawing`, with its state buttons, and the only one that draws a project's `effects`. A project that uses either breaks once it moves to this branch.

The user decides before `main` moves here: (a) a small page for such maps on `createStudio` (it still has `drawWith` and `walkOver`; `pages/scene/live.js` and `states.js` of bd77e4c show the rest), or (b) that project stays on its pin.

## Log
