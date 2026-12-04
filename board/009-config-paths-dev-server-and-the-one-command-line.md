---
title: Config, paths, dev server and the one command line (studio <verb>)
status: done
track: step-1
needs: [8]
---
Plan step 1.3 and section 8. Every content path comes from the project config. Output goes to the project's .studio/ folder. The dev server serves Studio pages and project pages. Verbs: dev, look, prop-shot, bake, verify, board, wiki, inbox, card, merge-agent, update, stats, perf, probe, same, intake, regions, take-download, claude sync, export code. Own lockfile and own three.js.

## Log
- 2026-12-04: merged (branch paths, 7 commits, then merge 49cf0cc) and pushed. Every project path comes from projectPaths() in config.mjs; generated files go to the project's .studio/ folder; the Studio has its own lockfile and workspace; the dev server is vite.mjs (Studio pages under /studio/ in a project); every tool runs through bin/studio.mjs and the per-tool package scripts are gone. Proof: a fresh clone, pnpm install, 'studio verify' passes on the sample (checked by the builder and again by the orchestrator); in Placeholder all checks pass and the 27 pictures equal the ones before. Open, passed on to later cards: worktree-ready in a fresh project worktree with an empty studio/ is untested; some effect notes still name an earlier project.
