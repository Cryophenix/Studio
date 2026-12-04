---
title: Decided: the project config is studio.config.mjs at the project root
status: decided
track: design
---
One file per project, shaped like the example in plan section 8. 'board' is a folder name or {cards, out, later}. The session-start hook that fills an empty studio/ folder is copied into the project's .claude/hooks/, because it cannot run from the folder it has to fill.

## Log
