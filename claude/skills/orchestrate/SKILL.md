---
name: orchestrate
description: Runs the cards the user names, one builder each, then merges, checks and reports. Only when the user types it with card numbers.
disable-model-invocation: true
argument-hint: <card numbers>
---

The user named these cards: $ARGUMENTS

You run exactly these cards and nothing else. You never pick a card, never add one to the run, and stop when these are
done. New work found on the way becomes a card for later, not part of this run. If no card numbers were given, ask for
them and stop.

## 1. Check the cards

Read each card in `board/`. Each must be `ready`. From each card, write down: the files or folders it owns, the named
views that prove it (`node studio/bin/studio.mjs look --tree` lists them), and when it is done. If a card is too
vague to fill those three, say so and leave it out of the run. Two cards that own the same file or folder run one
after the other, never together: say which. Then give the user the plan in a few lines and go on.

## 2. Commit and push main

`git status`; commit what belongs to the board or the user's deliveries; `git push`. Builder worktrees start from the
pushed commit. Note its hash.

## 3. Spawn the builders

One `builder` subagent per card, at most 3 at once; more cards wait for a free place. At most one agent at a time uses
the browser. Set the card to `doing`. The brief, filled from the card:

```
Card <number>: <title>. Read the card: board/<file>.
Start from commit <hash>.
You own: <files and folders>.
Prove it with these named views: <views>, before and after.
Done when: <exit condition from the card>.
If your hand-back does not reach me, send your report by SendMessage to main.
```

Add nothing the builder definition already says.

## 4. Wait

Answer a builder's question when the card or `CLAUDE.md` answers it. Bring every other question to the user, word for
word, and keep the other builders going. Never wait with `sleep`: you are told when a builder ends.

If the usage limit comes near, tell each builder to stop on a "WIP handover:" commit, write one card listing each
branch, its worktree, what is left and how to restart it, set the cards back to `ready`, rebuild the board, push.

## 5. Merge each finished builder

One builder at a time, as each ends:
1. Shoot the whole scene's named views in the main checkout as the before sheet (the builder saw only its part).
2. Commit the main checkout, then `node studio/bin/studio.mjs merge-agent <branch>`. If it refuses or stops on a
   conflict, stop this merge and say why.
3. Check the merge commit has two parents: `git rev-list --parents -n 1 HEAD` prints three hashes.
4. `node studio/bin/studio.mjs verify`, then shoot the same views as the after sheet and compare with `same`. Anything
   changed outside the card's part is a finding.
5. Only then remove the worktree and delete the branch with `git branch -d`, never `-D`.
6. Log the result on the card and set its status (`card status <number> <status> --log "..."`), add the builder's README lines (where the project's `CLAUDE.md` keeps such facts), run
   `node studio/bin/studio.mjs board`, commit.

## 6. Report

One line per card: done, or what is left and where. Then the cards that need the user's eyes, each with the sheet to
look at. Push. Stop.
