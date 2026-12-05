# The board

One card per piece of work, one file per card, in `board/` (or `board` in `studio.config.mjs`). `node studio/bin/studio.mjs board` builds `BOARD.md`; never edit it by hand.

## A card

`<number>-<slug>.md`, made with `card new` (never by hand); `card log` adds a log line, `card status` changes the status.

```
---
title: A plain title the user understands
status: ready
track: tooling
needs: [12]
---
What it must deliver and what "done" means.

## Log
- 2026-12-04: what happened.
```

- Card text and log lines are one short line each.
- Optional fields: `needs`, `track`, `node` (the place it is about), `images` (shown by the VS Code panel), any field the layout lists.
- `answered: yes` is set when the user replies in the VS Code panel; the reply is a log line. Deal with it, then remove the line.
- A question: `## Question: <question>`, then two to four `- <answer>: <what it leads to>`, one marked `(recommended)` only with a reason. Remove it once answered.

## Statuses

- `eyes`: only the user can judge it. `decided`: done without the user, who may overturn it.
- `doing`: a session is on it; back to `ready` if the session ends first. `ready`: nothing stops it.
- `done`: the last log line says where the result is.

## Layout

`layout.json` in the cards folder (the first run writes `studio/claude/board.layout.json` there) sets the fields, sections and `folders`; `tools/board.py` reads it. `folders` files done and later cards in subfolders: read only the top folder.

## The ritual

Deal first with answered cards. At the end every card touched has a log line and a true status, and the rebuilt board lands with the work.
