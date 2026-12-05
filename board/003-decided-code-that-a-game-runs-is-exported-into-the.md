---
title: Decided: code that a game runs is exported into the game as source files
status: decided
track: design
---
The plan says a game reads only what the Studio exports and never imports Studio code. Placeholder's game runs about 5,000 lines that live in studio/ today (model loading, render pacing, scene stage, crystals). Choice: a verb 'studio export code' copies the named Studio files into the game, with a small list of what was copied and from which Studio version. The game owns its copy and updates it when it wants. Why: the game runs with studio/ empty, and the Studio can change without breaking a game. Other way considered: a shared runtime library, which the plan rejects (one three.js forced on every game).

## Log
- 2026-12-05: known limits after the first real use: 'export code' does not follow import.meta.glob (such files are named on the command line), and exported code that asks the dev server for a listing needs the game to answer that address.
