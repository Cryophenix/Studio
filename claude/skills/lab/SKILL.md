---
name: lab
description: Starts and briefs an isolated look lab (frost, light, stone, water, crystal, any look) where one agent works alone and hands back effects in the Studio's effects contract. Use when a look is to be explored apart from the game before it is ported.
argument-hint: <lab name> <what the look is>
---

The lab to run: $ARGUMENTS

A lab is a folder where one agent makes one look, alone, without learning the game. Its results come back as effects in the Studio's contract and are ported by a builder afterwards, as a card of their own.

## 1. Make the lab

1. `node studio/bin/studio.mjs lab new <name> --topic "<the look, in a few words>"`: the folder `<content>/labs/<name>/` with `BRIEF.md`, `CONTRACT.md`, an example effect, `sets/`, `reference/`.
2. Put the pictures to match in `reference/` (paintings, photos, renders painted over); a `scene.glb` there replaces the test scene when the look needs its own shapes (export it from the game with `studio export`).
3. Read `BRIEF.md` and add, under its first paragraph, what this lab must get right that the reference pictures do not show (distances it is seen from, the light, what it must not cost). Keep it short.

## 2. Brief the agent

Start one agent with exactly this, filled in, and nothing about the game:

> Your folder is `<content>/labs/<name>/`. Read `BRIEF.md` and `CONTRACT.md` there and follow them. Work only inside that folder; read nothing else on this computer. Your page is `/studio/lab/?lab=<name>` on the dev server that is already running; take pictures only with `node studio/bin/studio.mjs look "page:lab/?lab=<name>#effect=<id>&paused"`, never a browser of your own. Hand back what `BRIEF.md` asks: `effects/`, `NOTES.md`, and your last message with the picture paths and one honest line per effect on what still falls short.

- The agent works alone in its folder: no worktree, no card, no commit of its own; the orchestrator commits the folder when it is handed back.
- At most one lab agent uses the shot service at a time, as for builders.

## 3. Take the results

1. `node studio/bin/studio.mjs lab list`: the effects and the kept sets.
2. Open the page, compare each effect with A/B against the json's values and the kept sets, and with the user pick the values (Make default).
3. Porting is a builder card: copy `effects/<id>.js`, `<id>.json` and `<id>/` into `studio/scene/fx/` (or the game's own effects), keep `"trial": true` until the user chooses it, measure its cost there, never copy a project texture or name into the Studio.
