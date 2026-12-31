---
title: "One port per project: dev stops when its port is taken"
status: decided
track: tooling
---
Two projects open at once (one in WSL, one on Windows) shared port 5173; the second moved to 5174 without a word, and every link of the Studio opened the other project, whose loading screen then never ended. Now a project names its `port`, and `dev` checks it before the bake and stops with the reason when it is taken.

## Log
- 2026-12-31: Found on the user's machine: the Hold's Hall opened on 5173 stood on "Code" for the whole minute it was watched, in the game's Studio.
