---
title: A page that plays timed effects, and one format for them across games: Challenge's, made uniform
status: done
track: studio
---
Delivers one format for timed effects across games, a player page with its command-line twin, and the shared base effects draw with.
The format is Challenge's, made uniform: an effect is started with inputs, stepped by a time step and cleared, and its simulation is seeded.
Done when the page plays two of Challenge's effects (its fireball and its slash) and the lab's three (fireball, slash, heal), the lab's through a small wrapper that adds up the steps.
Source 1, Challenge: `src/fx/` (22 effects, about 15,900 lines), `src/vendor/` (particles, decals, bursts, ribbons, noise, pools) and `docs/fx-harness.md`.
Source 2, the lab in `~/Work/Labs/vfx`: `CONTRACT.md`, `stage/`, `tools/strip.mjs`, and `REPORT.md` under "What the stage and the contract lacked".
One entry shape for every effect: the same calls to start, step and clear, in place of a name per effect wired by hand.
An effect receives the scene, the renderer and the frame's values; it imports nothing of a game.
Its inputs are named points with a position, a direction and a speed (a blade's tip, a hand, a target), or a place, a heading and a radius.
Settings stay plain values as in Challenge, each with an optional label and range, so the page draws sliders and a tool sweeps one value across a strip; beats are settings too.
The shared base (particles, decals, bursts, ribbons, noise, pools, shader warm-up) lives in the Studio; a game takes a copy and never imports the Studio at run time.
The page scrubs by replaying from zero with a fixed step and the same seed, so the picture at a given time is the same on every run.
From Challenge's harness: the locked seeded start, numbers per frame (draw calls, triangles, live particles, pools), the budget file and its diff that fails on a rise.
From the lab's player: play, pause, slow, scrub, two cameras, two grounds, a fighter playing a clip in front of a target, freezes and shakes.
What the lab's player lacked: a target that reacts to a hit, a flash and a dimming of the scene, depth for soft particles.
The twin for agents: a strip of frames over time, a repeat for steady timings, a crop, and a short video at real speed.
To find out first: how much Challenge's two effects lean on its game code, and its three.js version against the Studio's.
The page stays lean for the user.
Outside: bringing effects into a game, new effects, colours tuned again per game, and Challenge's player of another game's particle files (`src/fx/endfield/`).

## Log
- 2026-12-06: Decided by the user on 2026-12-06: one format, Challenge's, not two; the lab's time-only effects come in through a wrapper.
- 2026-12-06: Found 2026-12-06: Challenge runs three.js 0.166, the Studio 0.187; its fireball and slash lean on its game code only through `core/stage.js` (scene, camera) and `core/cues.js`.
- 2026-12-06: Found 2026-12-06: Challenge's `src/vendor/` is third-party code under MIT (named in its ATTRIBUTION.md), so its notice comes along; the Studio is public and Challenge private, so the page plays a project's effects in place and copies none.
- 2026-12-06: Step 1 built on card/46-timed-effects (a2a1dee..a5b780e, not merged): contract section, base in engine/timed/base, host, neutral stage, page without panels, verb timed, a sample effect, a verify step.
- 2026-12-06: Entry shape is Challenge's (create once; start, step, clear); the lab's time-only effects fit through a small wrapper; the five play from throwaway copies and replay pixel for pixel.
- 2026-12-06: three.js 0.187 broke one thing, the no-depth stand-in under reversed depth, fixed in the host; a worktree cannot shoot the timed page before merge.
- 2026-12-06: Left for step 2: panels, a target that reacts, scene dimming, a depth pass for soft particles.
- 2026-12-06: Step 2 built (e1e815a, not merged): pages/timed is a page for a person in the shell: transport with beats, cameras, grounds, orbit, bloom, soft, numbers, picker, settings from the sheet.
- 2026-12-06: Added: stage.react (the target plays a hit clip), settings.flashes and settings.dims applied by the host, a packed depth pass for soft particles, timed check (headless, not in verify).
- 2026-12-06: Left: no reaction on Challenge's two, battle camera fixed at 14 m, drag orbit and keys not driven by the check, GPU time not seen on a real card; waiting for the user's eye before merge.
- 2026-12-06: Merged on main after the user looked at the page on 2026-12-06: engine/timed, pages/timed, the timed verb, the contract's last section in labs/lab/contract.md.
