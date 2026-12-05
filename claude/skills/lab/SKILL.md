---
name: lab
description: Starts and briefs an isolated look lab where one agent works alone and hands back effects in the Studio's effects contract. Use when a look is explored apart from the game before it is ported.
argument-hint: <lab name> <what the look is>
---

The lab to run: $ARGUMENTS

1. `node studio/bin/studio.mjs lab new <name> --topic "<the look>"`; put reference pictures in its `reference/`; add to `BRIEF.md` what they do not show.
2. Start one agent with only: "Your folder is `<content>/labs/<name>/`. Read `BRIEF.md` and `CONTRACT.md` there and follow them. Work only inside that folder." It has no worktree, card or commit; you commit the folder.
3. Pick the values with the user on the lab page. Porting is a builder card; keep `"trial": true` until the user chooses, and copy no project texture or name into the Studio.
