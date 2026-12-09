---
title: The Models page reworked: find a model, play a clip, read the rig check, without scrolling
status: done
---
Must prove: a person finds a model, plays and scrubs its clips, reads its rig check and compares two things on the Models page without hunting. The user finds the page impractical and confirmed these observations (2026-12-09):
1. Finding a model: one flat list of every file in alphabetical order, nine rows, characters, props and lab files mixed.
2. The panel is one long column (Model, Parts, Rig check, switches, Clips, Second clip, Part on a socket): playing a clip means scrolling past the rest.
3. The rig check floods the panel, one line a fault; its table and the command to copy are cut off at the right.
4. The clip controls are split: pause, speed and loop in the top bar, the clip list at the bottom of the panel; no bar to scrub a clip.
5. The top bar's three menus have no labels.
6. Nothing is remembered from one visit to the next.
7. A file outside the project (a lab's result elsewhere on the machine) cannot be opened.
8. Comparing two models, or one move on two bodies, is not practical.

Outside: what the rig check checks, the rig tools, the other pages. Done: the page laid out for a person with every address word and key it has today still working, a command-line twin for what an agent needs of it, and pictures of each of the eight.

## Log
- 2026-12-09: Models page laid out in three columns: the file list (foldable, by folder, rigged first, filter, search, opened last), the picture with everything about time under it, an inspector of folded sections (rig check, counts, parts, part on a socket).
- 2026-12-09: Rig check faults grouped by kind (pages/models/faults.js, shared with rig report); the family table drops the refused column when all zero so it fits 320 px; the intake command wraps whole with a Copy button.
- 2026-12-09: New words with=<path>, withclip=<name>, same: a second model beside on one clock; keys Left/Right step a frame, Up/Down change clip, / opens the list. Display words and folds kept in local storage, never read in a driven browser.
- 2026-12-09: rig report --clip <name> prints one clip's marks in seconds and frames and its pose gaps; --list prints the page's file list with kinds. A dropped .glb/.vrm/.fbx opens in the page; its rig check reads a temporary copy, deleted after.
- 2026-12-09: The shot service on 5191 answers 404 to /@vite/client, so a CSS file imported from JavaScript breaks the page there: the Models page now links bench.css and panel.css in its HTML and folds its own inspector.
- 2026-12-09: Done, on main: a grouped file list with kinds, search and the files opened last; time under the picture (clip chooser, frame steps, a scrub bar with the marks, the Compare row); the rig check as one verdict with grouped faults and a whole command to copy; labels; choices kept between visits; a dropped file opens; a second model beside on one clock; rig report prints the grouped faults, a clip's marks and the file list. Tried with a real mouse: the list, pause, steps, scrub, the Compare row, the reload. Not tried: dropping a file, Copy, FBX and VRM. Seen: the transport's buttons shift when the clip's name changes length.
