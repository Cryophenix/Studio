---
title: Folders grouped by role, and one sidebar and look on every Studio page
status: done
track: tooling
---
The code sits in engine/, made/, pipeline/, pages/ and labs/; every page loads pages/shell (dark look, sidebar, floating panels); the props catalogue is its own page. Done when the user has judged the pages in dev and Placeholder's paths follow the move.

## Log
- 2026-12-05: 2026-12-05: moved and restyled on the branch reorganize; verify passes on the sample; Placeholder still names the old folders (about 130 places).
- 2026-12-05: 2026-12-05: Placeholder runs on it in its worktree .claude/worktrees/studio-folders (branch preview/studio-folders, uncommitted): paths rewritten, game copy re-exported, verify and typecheck pass.
- 2026-12-05: The sidebar moves to one shell page with a frame: a click changes only the framed page. A scenes page browses the tree of places with a picture of each place and camera (scene-pictures). The motion graph page becomes a lab. Isolated labs: a folder with lab.json runs as its own process, started and stopped by dev from the sidebar (lab serve). Clicked through in a browser on the sample; posing is still to check with a real take.
- 2026-12-05: Posing: the dev server sent the take video whole, so the browser could not seek and every mark or scrub fell back to frame 0; it is now served in ranges. The redesign had also stacked the bar's buttons. Checked in a browser on Placeholder's try-cast-fire: marks, scrub and frame step move the video.
- 2026-12-05: Labs say what they are doing: the frame shows Starting with a clock until the lab's first page answers and the browser reaches it, and the reason with the end of its log when it fails or dies; a missing page says so. A project page with group Motion or Library is listed first in the Studio's own group: the project's motion studio is a first-tier page, not a lab. Stopping dev (Ctrl+C, a closed terminal) was checked to stop every lab.
