---
title: The stage's camera on a real take: lean, crouch, one figure, the lens, an honest fit, a true path
status: done
---
Must prove: on a real take the stage finds each shot's camera well enough to carry it into a fight, and never reports as measured what it did not measure. Found by an agent keying a published game's 9 s exchange for Placeholder's card 172: 7 keys, 2 truly measured, the lens never found.

The faults, each to fix or to answer with what it would take:
1. The fit wants the head exactly above the feet: a normal lean makes it not decided.
2. A crouched figure has no height of its own at a key: its standing height biases the distance (a 4.8 m gap where 3.35 m is right, 8 frames apart).
3. --standing B fails asking for A's pose key even when A has no point.
4. With one figure and the height free it prints pair terms that mean nothing instead of refusing.
5. Holding the camera height turns a loose fit into decided at 0.01 px: what was held and what was measured must be told apart, in the verb's answer and on the page.
6. An undecided key is left out of the path, but the stage still draws ghosts at its frame from the other keys: the picture looks like a check and is not one.
7. The path drifts between two equal keys.
8. The path mixes pair frames when a figure moves: the sampled path is not the camera's path.
9. The lens is never found: --find-lens did not decide on any frame of the take.
10. A shot with one figure, partly out of frame or in the air (a cut-in, a close-up, a leap) cannot be keyed at all, and the command line has no way to set a camera key by hand.

Outside: the pose tools, the timeline, the lift. Done: each fault fixed or answered, proved on a synthetic take with a known camera and on the real take's points, with the page and the command line agreeing.

## Log
- 2026-12-09: Fit rebuilt in cameraFit.js solve(): head lean and figure height are soft unknowns (lean a tenth of the height costs a 2 px click; height known to 3%, or to 5% for a stance set per key), keys tied by still camera / turn in place / still figures / ground points share one world, horizon points, one lens per shot. Proved on known cameras: leaning heads 7.40 m, 1.29 m, 145.5 deg against 7.41, 1.30, 145.5; a crouch at 0.78 marked 0.8 puts B at 3.59 m against 3.35 (unmarked: 5.86).
- 2026-12-09: Held told from measured: every key carries fit.status (measured, held, loose) and fit.how per number; held = decided only with the hold, checked by fitting again without it. Real take refit: f150 f204 measured, f292 f345 f386 f595 held, f300 not decided (place 8%, turn 5.4 deg). Tying f292 to f204 (pan, B still) measures its height at 1.28 m.
- 2026-12-09: Lens: upright figures under a level camera never decide it (depth stretch with the lens gives the same picture, any number of frames); a camera turning in place past two ground points finds it (truth 40: 39.9 and 39.7 to 0.8 deg on 6 frames; truth 25: within 4 deg), a posed figure's joints come close (4-5 deg). Real shots 1 and 2: not found.
- 2026-12-09: New verbs: study camera refit, study camera set (pair terms, kept on the key), camera fit --stance --still --camera-height free, horizon= and mark.<name>= points. Undecided keys draw no ghosts; paths are monotone (0 m drift between equal keys); the verb no longer counts proposed cuts as shots. Stage files from before: study camera refit once per take.
- 2026-12-09: Done, on main: leans, crouches (a stance per key), one figure refused with the reason, every number told as measured, held, set, carried or assumed, no ghosts at an undecided key, a still path between equal keys, keys tied in one world, camera set by hand and from a posed figure's joints, camera refit. The lens: under a level camera upright figures never decide it; a pan past two ground points does. On Placeholder's take: f150 and f204 measured, four keys held, f300 not decided. Not shot on the real take: the shot service serves the sample only.
