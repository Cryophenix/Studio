---
title: Opening a camera's address never loads the page again
status: eyes
track: tooling
---
A camera whose place was not open loaded the page again at that place. The test looked only for an open place above the camera, while the page opens the places above and below it: a camera that hangs on a whole district was never found, and the page loaded for ever. Now both sides are looked at, and an address being opened never loads the page: only a click on a camera of another place does, once.

To judge: open a place, press C, pick cameras of the same place and of another one; open a camera from the Scenes page.

## Log
- 2026-12-31: The Hold's Embassies with a camera in the address were born again at 57, 71, 78 and 92 s with nobody touching them; now once, all loaded at 11.3 s. The 142 cameras that hang on that island were endless from its own page; the cameras inside a place, such as the Hall's, never were. The fault came with c64273f.
- 2026-12-31: The Scenes page asked for the whole scene with each camera, an endless address too; now it asks for the camera's own place.
- 2026-12-31: Gone: the search of a free stand point, whose result nothing used, 0.9 to 2.9 s at each opening (16 ms now, 356 ms for the Hall) and most of 40 s for the whole Hold.
