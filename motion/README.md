# motion

What the Studio measures on clips. Clips are on the Studio skeleton (`rig/README.md`).

## marks

`studio marks <clips.glb> [--clip <name>] [--out <folder>] [--json]` (`node tools/marks.mjs`) plays each clip of the glb on the file's own skeleton in plain maths (each bone's transform down the tree, no browser) and writes `<clip>.marks.json` beside the glb, or in `--out`; `--json` prints them instead and writes nothing. Code in `marks/`: `clip.js` reads and plays, `body.js` finds the limbs, `measure.js` measures, `marks.js` writes the file.

### The marks file

A moment is `{ "frame": n, "at": s }`: the frame at 30 a second and its time in seconds of the clip (`frame / 30`). Readers take `at`; when correcting a file by hand, change both.

Every tool here plays a clip at 30 frames a second plus each key between two frames (the half-step keys of `rig clips`) and the clip's true end when it falls between two frames (`rig/README.md`), so its frame number there is fractional (`15.5`, `31.2`); speeds divide by the time between samples, while limits counted in frames count samples.

- `format`: `studio-marks/1`.
- `clip`, `fps` (30), `frames` (count), `seconds` (length).
- `marks`: the main blow's `contact` and `chain`, in seconds: the motion json's own `marks`, ready to copy into a span. A projectile clip calls its contact `release`: rename it by hand.
- `strikes`: every blow found, in time order, each with:
  - `main: true` on the fastest one, the one `marks` names;
  - `limb`: the striking end, `LeftHand`, `RightHand`, `LeftFoot` or `RightFoot`;
  - `timed_on`: the point the times are measured on: the limb itself, or the `socket_` node its hand holds (its tip);
  - `anticipation`: where the wind-up starts (the motion json's `windUp.from`);
  - `wind_up_top`: the end of the wind-up, the limb furthest back (`windUp.to`, where a hold on the strong pose goes);
  - `strike`: where the fast part of the blow starts;
  - `contact`: the blow lands (`marks.contact`);
  - `chain`: the follow-through has braked, the next blow may start (`marks.chain`);
  - `recovery`: `from` the chain `to` the frame where the pose is back to the clip's last pose (`follow.to`);
  - `speed_m_s`: the limb's top speed; `extension`: how straight the limb is at contact, 1 fully straight;
  - `note`: present only when the measure is weak, in plain words.
- `plants`: `{ foot, start, end }` per stretch a foot is planted (the field name of the pose track's plants).
- `hand_plants`: `{ hand, start, end }` per stretch a hand is planted on the floor.
- `travel`: how far the hips end from where they started over the floor (`distance` in metres, `forward` and `left` of the first frame's facing, `direction_deg` 0 forward and 90 left, null when it does not move), `farthest` they went, `turn_deg` the facing's turn by the end (positive to the left), `hips_height` (`start`, `lowest`, `highest`, `end`), and `in_place`.
- `loop`: true when the clip can loop as it is (the motion json's `loop`).
- `loop_span`: the best pair of frames to loop on (`from`, `to`) and how far apart their poses are (`gap`, in leg lengths).
- `holds`: `[at, seconds]` per stretch where the whole pose barely changes, in the motion json's shape; a measured hold is already in the clip, while a hold written in a motion json adds that time.
- `twos`: true when the pose changes only every second or third frame (the motion json's `twos`).
- `notes`: plain words on the clip's weak measures, by kind (`strike`, `loop`, `twos`, `plants`, `rate`); present only when one is weak.

### How each is measured

Lengths are counted in leg lengths (hip joint to ankle at rest), so a small and a tall character read the same; speeds in leg lengths a second.

- Limb ends: a hand is its middle finger's base (the wrist when it has no fingers), a foot its toe base; a hand holding a `socket_` node is timed on that socket's tip, one forearm length along the socket's +Y (the weapon's line, `rig/README.md`).
- Strokes: each end's speed is measured against the hips and turned with them, so a step or a turn of the whole body adds nothing; a stroke runs around each speed peak (from frame 4 on, at least 2 leg lengths a second) from where the speed was under 25 % of the peak to where it falls under 25 % again (a stop) or turns back past 90 degrees (a reversal).
- A stroke is a blow when all of these hold, every number relative to the leg length or to the clip's own usual speed (the median speed of all four ends over the clip):
  - it peaks at 3 times the usual speed or more;
  - it ends in a stop or a reversal before the clip's last frame, braking within 1.5 times the frames it took to speed up;
  - it travels out: the limb straightens by 12 % of its length or more, or the end gets 0.3 leg or more farther from the body's upright axis, over the 8 frames before the peak;
  - it was slower than 25 % of its peak somewhere before (a move already under way on the first frame counts only as a snap, 9 times the usual speed or more);
  - a foot rises to 70 % of a leg (lower is a step);
  - a hand is 0.25 leg or more in front of the hips at its peak or its end, does not rise (the up share of its direction is 0.5 or less), reaches out to 80 % of its length unless it is a snap, and is not planted on the floor afterwards (a hand plant, below, starting within 8 frames);
  - with the other hand peaking within 2 frames at 60 % of the speed or more: not mirrored left to right (a flex), and not moving in another direction (more than 60 degrees apart) while that hand rises or is planted (a cheer, a landing); a hand moving within 60 degrees of a hand that is a blow is the same two-handed blow.
- Blows peaking within 6 frames of each other are one blow; a foot names it when one is in it (arms swing to balance a kick), else the fastest end over the ground does; the blow's fastest frame is the end's fastest over the ground within the stroke.
- Contact: the fastest frame, moved later while the limb is still above 70 % of that speed and straightens by more than 4 % of its length; a foot keeps moving it to the end of its stroke (a kick slows between chamber and extension).
- A slow blow (under 10 leg lengths a second) that comes to rest extended (85 % of its length, in front, under 15 % of its speed for 4 frames or more, starting within 8 frames of contact) is a push: its wind-up runs from its furthest point back to the start of the rest, the contact is the middle of the rest, the chain is where the limb, after pulling back, moves less than 1.5 % of a leg a frame.
- Wind-up top: along the direction the limb moves at its fastest frame, the limb's furthest point back before the contact; the last frame within 8 % of a leg of that point.
- Anticipation: from the furthest point back, going back in time while the limb was further along the blow's direction and moving faster than 0.6 leg lengths a second (or 4 % of the blow's speed).
- Strike start: going back from the fastest frame while the limb is above 30 % of its top speed, never before the wind-up top.
- Chain: after contact, while the limb still moves along the blow and above 25 % of its top speed, then on while it keeps slowing down.
- Recovery end: the first frame after the chain from which every joint stays within 10 % of a leg of where it is on the last frame, measured from the hips and turned with them.
- Plants: the toe or the ankle within 6 % of a leg of its rest height, and sliding over the floor slower than 0.6 leg lengths a second, for 3 frames or more. When the feet slide back steadily while down (a run with its travel taken out), the slide is measured against that steady slide.
- Hand plants: the hand or a finger tip within 14 % of a leg above the floor and as still as a planted foot.
- Travel: the Hips joint over the floor, first frame to last; in place when it ends within 6 % of a leg of its start.
- Loop: every main joint, measured from the hips and turned with them, on the first and last frames within 5 % of a leg; a clip that holds a blow is not called a loop, its note says it could be.
- Loop span: in the first and last quarters, the pair of frames whose poses (and the poses one frame on) are closest.
- Holds: no joint moves more than 1.5 % of a leg a frame, nor in the frame before or after, for 5 frames or more; holds less than 5 frames apart are one.
- Twos: a frame where no joint moves at all; the clip is on twos when still and moving frames switch more often than 30 % of the frames.

### What the code does not tell

- The limits above are tuned on 21 hand-marked contacts (ten Mixamo clips on two bodies and one hand-keyed clip), on the gesture clips of the same set (a power-up, a win, a fall, a dodge, hits, blocks, a bow draw, idles, a run: no blow) and on the sample character's punches, kicks and sword slash; contact is at most 1.8 frames from the hand mark.
- A clip whose travel was taken out on export still steps back to its start: its recovery runs to that return, later than a hand cut; the hand cuts are not one rule (late on some clips, early on others), so it is left as measured.
- A ground punch or slam whose hand stays on the floor reads as a landing, not a blow; a raised fist or a hand thrown up reads as a gesture.
- The socket tip at one forearm stands in for an unknown weapon length.

## clips

`studio clips <list|distance|merge|teardown>` (`node tools/clips.mjs`). Code: `pose.js` (a character, a clip played on another character of the Studio skeleton, the gap between two poses, a pose at any time), `clips.js` (list, distance, merge), `teardown.js`.

- `list <clips.glb>...`: one line per clip from its marks: length, travel, turn, loop and loop gap, blows and the main contact, plants, holds, twos.
- `distance <clips.glb>... [--from a,b] [--to c,d]`: a table of how far the last pose of each row clip is from the first pose of each column clip, played on the first file's character. The gap is the one `marks` uses for loops: the joint that differs most, with both poses' hips put on each other and turned the same way, in hundredths of a leg; 5 or less (the loop limit) joins without a blend.
- `merge <clips.glb>... --on <character.glb> --out <file.glb> [--clip <name>]...`: the character, its own clips and the files' clips in one glb; every file must pass `rig check`, channels go to the bone of the same name, a clip name already taken is refused, a body or extra bone the clip does not key holds its rest, and the result is checked again.
- `teardown <clips.glb> --clip <name> [--ready <clip>] [--ready-in <clips.glb>]`: the timing figures of one clip, built on its marks.

### The teardown's figures

Frames are at 30 a second. Per blow of the marks:

- `phases`: `wind_up` (anticipation to the wind-up top), `top_hold` (the top to the strike's start), `strike` (to contact), `follow` (to chain), `recovery` (to the pose's return), each with `from`, `frames` and `seconds`.
- `speed`: `top_m_s` the limb's fastest from strike to contact; `at_half_strike` its speed halfway from the strike's start to that fastest frame, as a share of it (low: it speeds up into the hit); `frame_after_contact` the share kept on the frame after contact (low: it stops dead, high: it passes through); `slowest_at_top` the slowest share around the wind-up top (0: the wind-up stops).
- `hips`: heights in % of the standing hips (rest): highest from anticipation to contact, at contact, lowest from contact to chain and how many frames after contact.
- `twist_deg`: the shoulder line against the hip line seen from above, at the widest of the wind-up, at contact and at chain; `fastest_turn_frames_from_contact`: when the hips and the chest turn fastest, from 15 frames before the strike to 2 after contact.
- `travel_m`: the hips over the floor during wind-up (anticipation to strike start), strike and follow.
- `weight`: at the wind-up top and at contact: on one planted foot alone, in the air, or the hips' place between the two planted ankles as a share toward the front one (the one further along the facing).
- `hit_stop_frames`: a marks hold starting within a frame of contact; `next_contact_frames`: to the next blow.

Per clip: standing hips height, lowest and highest hips, the marks' travel, loop, holds and twos; with no blow, the fastest limb end against `slowest_stroke_m_s`, the least speed a stroke must reach (2 leg lengths a second, so in m/s for this body). With `--ready`: `start_gap` the first pose against the nearest pose of the ready clip, and `back` the first frame after the last blow's follow that comes within the larger of 10 % of a leg and 1.25 times the closest it ever gets.

`sockets`: per `socket_` node, its speed against the hips (the clip's travel over the floor taken out), on its tip when a hand holds it (as `marks` times it): `top_m_s` and `at`, and `peaks`, every frame faster than both neighbours and above half the top and the least stroke speed, `{ at, m_s }`.

## motion audit

`studio motion audit <sequence.json> [--json]`, or `studio motion audit <graph.json> --case <name>` for a case of a graph (below), played as the sequence `motion graph case` prints (`node tools/motionAudit.mjs`, code in `audit.js`) plays a sequence of clips on a character in plain maths and, at each change of clip, measures the hands (middle finger base), feet (toe base), hips, every `socket_` node and the sequence's own points. Exit 1 when a change fails.

### The sequence file

- `format`: `studio-sequence/1`.
- `character`: the character glb, from the sequence file's folder; its own clips can be named.
- `clips` (optional): more glbs on the Studio skeleton whose clips can be named; a clip name found in two files is refused. Their Hips moves are fitted to the character as `merge` does.
- `blend` (optional): `fade` (default: the two poses mixed, the weight going from the old clip to the new over `blend` seconds, both clips playing on) or `inertial` (the new clip plays at once and the gap to the old pose and its speed fade away; `blend` is the half-life).
- `limits` (optional): `speed` (m/s) and `g`: how much faster and how much harder pushed any point may be than in the two clips played alone; left out, only snaps fail.
- `points` (optional): `{ "<name>": { "on": "<node>", "offset": [x, y, z] } }`, a point fixed in a node's frame in metres (a blade tip on a weapon socket).
- `steps`: in order, each `{ "clip", "blend", "from", "seconds", "rate", "loop", "cut" }`: `blend` seconds into this clip (0: a hard cut; the first step takes none), `from` the clip time it starts at, `seconds` how long it plays before the next step (default to its end), `rate` its speed (1), `loop` wraps it when it runs past its end (else its last pose holds), `cut: true` a change wanted as a cut, printed and not judged.

### How it measures

- The sequence is sampled 60 times a second; the hips' travel over the floor is removed as on load (`rig/README.md`).
- At each change: `before` is the top speed in the 0.1 s before; `speed` and `push` (the change of speed, in g) run from the change to 0.1 s after its blend (three half-lives for `inertial`); `alone` is the same for the old clip playing on and the new one played from its `from`, with no change between them.
- Speeds are over 1/30 s, pushes over 1/15 s, so a clip's own keys at 30 a second do not read as pushes.
- A snap: a point moving more than 2 % of a leg between two samples is sampled 8 times finer; when one of those 1/480 s steps holds more than 60 % of the move, the move is a jump, not a swing.
- An inertial blend starts from the old pose's speed (turns capped at 12 radians a second, hips slides at 3 m/s) and closes as a critically damped spring, `2 ln 2 / blend` its stiffness.

### What the code does not tell

- A fade or inertial blend here is the plain textbook one; a game whose blend differs (masks, sync of feet, curves) is judged by the closest of the two.
- `alone` is the yardstick because a fast clip pushes hard by itself: the limits judge only what the change adds.

## motion graph

One character's states and the transitions between them, the generic part of a game's motion graph; what makes the game choose a transition (its rules, the exchange between two units, the camera) stays in the game, which reads this file or its cases.

- `graph.js`: the format's shape, the path of a case into steps and into a `studio-sequence/1`, and the layers a fade plays at a time; shared by the page and the tools. `graphCheck.mjs`: the check. `graph/`: the page and its desk.
- `studio motion graph check <graph.json> [--json]`: the shape, every state's clip in the character or the graph's `clips`, every state reachable from `start`, every transition played alone (the from state, then the to state through its blend) through the audit's pop test; exit 1 on a fault.
- `studio motion graph case <graph.json> <case> [--steps]`: the case as a `studio-sequence/1` (paths from the graph's folder), or one line per step.

### The graph file

Kept in the content's `graphs/<name>.json`.

- `format`: `studio-graph/1`.
- `character`, `clips`, `blend`, `limits`, `points`: as in the sequence file, from the graph file's folder; they go into every sequence made from it.
- `start` (optional): the state a path starts from (default the first).
- `signals` (optional): named signals; a transition's `when` equal to one is a signal, any other words are a condition in plain words.
- `states`: `{ "<name>": { "clip", "speed", "loop", "from", "at" } }`: `speed` the clip's rate (1), `loop` wraps the clip, `from` the clip time it starts at (0), `at` its place on the page's drawing, 0 to 1 across and down.
- `transitions`: `[{ "from", "to", "blend", "when" }]`: `blend` seconds, `when` a signal or words; left out, the state leaves when its clip ends. One transition per pair of states.
- `cases`: `{ "<name>": { "path": [...] } }`: a path is a list of states, each a name or `{ "state", "seconds" }`; every two following states need a transition.
- A step plays `seconds` before the next starts blending in; left out, it plays its clip once from `from` at its speed, less the next transition's blend, so the blend ends with the clip (a looping state hands over at the end of one cycle).

### The page

`/studio/motion/graph/?graph=<name>&case=<case>` (hash `paused&at=<s>`; `?node=<node path>` stands the character in that place, `?camera=` looks from one of its views, as on every page, `../scene/README.md`): the states as boxes and the transitions as arrows (dashed: a condition in words; plain: a signal or the end), dragged to place; shift and click adds a state to the path; the path plays on the character with its fades (an `inertial` graph is shown as a fade); the timeline shows each state's span, its blend in and its clip's marks (from `rig report`), and dragging a span's right end changes that state's speed (or the step's own `seconds`), dragging a blend changes the transition's length; a path is kept as a case. Its desk (`motion/graph/server.js`): `POST /api/motion-graph/save {name, graph}` writes `graphs/<name>.json` after the shape check, `POST /api/motion-graph/check {name, graph}` runs `motion graph check`.
