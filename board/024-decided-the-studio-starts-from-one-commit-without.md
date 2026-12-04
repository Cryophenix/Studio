---
title: Decided: the Studio starts from one commit, without Placeholder's history
status: decided
track: design
---
The plan asked for the history of the studio folder, filtered to the files that stay, with one fresh commit as the fallback if it could not be made clean. The fallback was taken, for two reasons. 1. The permission guard of this session refuses the git commands that rewrite history, and the orchestrator does not run for a builder what the builder was refused. 2. The scan of the filtered history found no credentials and no game pictures, but machine paths in 47 places and several hundred mentions of the game's pages in old versions of the README and start page; removing them means rewriting file contents across history. What was published: today's 280 files, with the machine paths and the one game name taken out of the tip and replaced by config keys (posing, bench). Reversible: the filtered history is kept on the user's machine, outside git; it can still be joined to the public repo with an ordinary merge if the user wants it.

## Log
