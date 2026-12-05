---
name: orchestrate
description: Runs the cards the user names, one builder each, then merges, checks and reports. Only when the user types it with card numbers.
disable-model-invocation: true
argument-hint: <card numbers>
---

The user named these cards: $ARGUMENTS

Run exactly these; no numbers given, ask and stop.

1. Each card must be `ready` and name its files, proving views and done condition; leave out a vague one and say why. Cards sharing a file run in turn.
2. Commit the main checkout. One `builder` per card, at most 3 at once; brief: card, start commit, files, views, done condition. Set each card `doing`.
3. Answer builders from the card or `CLAUDE.md`; pass other questions to the user word for word.
4. For each finished builder: shoot the before sheet, `merge-agent <branch>`, shoot the after sheet and `same`, set the card's status with a log line, run `board`, commit it all as one commit naming the card, remove the worktree and branch.
5. Report one line per card, and the sheets for the user's eyes.
