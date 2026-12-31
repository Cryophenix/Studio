---
title: Decided: a project changes the Studio on a branch named after the fix
status: done
---
The user changed the rule that `studio/` is read-only from a project. A fix is now made in `studio/`, on a branch of its own named after it, and that branch is always pushed. `main` stays closed: the hook refuses edits there, and on no branch at all.

## Log
- 2026-12-31: Done in claude/rules.md, claude/hooks/studio-read-only.mjs and tools/update.mjs; the hook tried on a branch (lets through) and on none (refuses).
