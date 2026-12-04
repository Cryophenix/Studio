# The board

Where work lives between sessions: one card per piece of work, one file per card, so agents working at the same time never edit the same file. `BOARD.md` is the board as one page, built from the cards by `tools/board.py`; never edit it by hand.

## A card

`<number>-<slug>.md`, the number being the next free one. Make cards with `tools/card.py`, never by hand, so numbers never clash.

```
---
title: A plain title the user understands
status: ready
track: tooling
needs: [12]
---
What it is, in a few lines. What "done" means.

## Log
- 2026-12-04: what happened, newest last.
```

- `title`: plain words. A decision is titled "Decide: ...".
- `status`: one of the values listed under `fields.status` in `layout.json`.
- `needs`: cards that must be finished first (`finished` in `layout.json`). Optional.
- `track`: what it belongs to, shown as a tag. Optional; `tags` in `layout.json` names the fields shown.
- `images`: pictures shown by the VS Code panel, paths from the project root. Optional.
- `answered: yes`: set by the VS Code panel when the user replies on a card; the reply is a log line. A session deals with it, then removes the line.
- A question for the user is a section `## Question: <question>` (or `## Question (several): ...`) with two to four answers `- <answer> (recommended): <what it leads to>`, the recommended one first. The panel shows them as buttons. Once answered, the section goes.

## Statuses on this board

- `eyes`: only the user can judge it (what to play before a branch is merged, a look to check).
- `decided`: a decision taken without the user; the card says what and why, the user reads it and may overturn it.
- `doing`: a session is on it. Left in `doing` at the end of a session, it goes back to `ready` with a log line.
- `ready`: nothing stops it. With an unfinished `needs`, it shows under Blocked.
- `done`: finished; the last log line says where the result is.

## The layout

`layout.json` defines the page: `title`, `intro`, the allowed values of each field (`fields`, `required`), the statuses that count as finished for `needs`, the `tags`, and the `sections` in order. A section picks cards by `match` (field to allowed values), `exclude`, `needs` (`met` or `open`), then `order` (`newest` first, or by number), `limit`, `heading` (`{title}` and `{count}`), `empty` (the line shown when no card fits) and `folded` (closed in the panel). Two other kinds: `count` (one line of text with `{count}`), and `table` (one row per value of the `rows` field, one column per value of the `columns` field, a cell marked `finished` or `open`). A `later` block moves the cards it matches into the file given by `--later`, under its `heading`, keeping what is written above it.

## The ritual

- Start of a session: read `BOARD.md`, run `tools/board.py` and deal first with the cards the user answered.
- During: new work becomes a card, a question for the user becomes an `eyes` card.
- End: every card touched gets a log line, statuses are true, the board is rebuilt and committed with the work.
