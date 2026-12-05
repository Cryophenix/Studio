---
title: The Claude layer: shared rules, three agents, two skills, three hooks, the sync tool
status: done
track: step-1
---
Plan section 8, Claude layer. Everything under claude/ plus tools/claudeSync.mjs.

## Log
- 2026-12-04: 2026-12-04: built and merged (commit 4824296). Hooks and sync run by hand. Not yet tried: filling a real empty studio/ folder; checked when Placeholder switches to the submodule (card 8).
- 2026-12-05: three frictions reported by a project, fixed (34b51cb): the builder agent reads the project's CLAUDE.md first and READMEs only where they exist, and a rule a project states as an exception wins; the board how-to lives in the Studio (claude/board.md) and every path the rules, agents and skills name exists in the Studio or is created by a tool; 'worktree-ready' accepts any worktree of the repository and installs the project's packages from its pnpm lockfile (proved in a scratch project with a worktree in a sibling folder).
