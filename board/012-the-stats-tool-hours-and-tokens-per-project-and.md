---
title: The stats tool: hours and tokens per project and kind of work
status: done
track: step-2
---
Plan section 4, item 10.

## Log
- 2026-12-04: built and merged (commit 92c0cd7). Hours, subagents, tokens, hours of the day and days match the hand-made figures of the plan. The kind-of-work split is a set of generic rules and differs from the hand-made one (it cannot tell a character file from a prop file, and counts running a project's own tools as tool building): tune it per project with --kinds.
- 2026-12-05: 'studio stats' now also prints tokens by kind and per day, sessions, turns, tool calls by tool, messages by model and wall-clock hours beside active hours; totals of hours and output tokens are the same as before on a frozen copy of the logs.
