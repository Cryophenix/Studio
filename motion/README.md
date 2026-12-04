# motion

What the Studio measures on clips. Clips are on the Studio skeleton (`rig/README.md`).

## marks

`node tools/marks.mjs <clips.glb> [--clip <name>] [--out <folder>] [--json]` plays each clip of the glb on the file's own skeleton in plain maths (each bone's transform down the tree, no browser) and writes `<clip>.marks.json` beside the glb, or in `--out`; `--json` prints them instead and writes nothing. Code in `marks/`: `clip.js` reads and plays, `body.js` finds the limbs, `measure.js` measures, `marks.js` writes the file.

### The marks file

A moment is `{ "frame": n, "at": s }`: the frame at 30 a second and its time in seconds of the clip (`frame / 30`). Readers take `at`; when correcting a file by hand, change both.

- `format`: `studio-marks/1`.
- `clip`, `fps` (30), `frames` (count), `seconds` (length).
- `marks`: the main blow's `contact` and `chain`, in seconds: the motion json's own `marks`, ready to copy into a span. A projectile clip calls its contact `release`: rename it by hand.
- `strikes`: every blow found, in time order, each with:
  - `main: true` on the fastest one, the one `marks` names;
  - `limb`: the striking end, `LeftHand`, `RightHand`, `LeftFoot`, `RightFoot` or a `socket_` node under a hand;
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

- Limb ends: a hand is its middle finger's base (the wrist when it has no fingers), a foot its toe base; a `socket_` node under a hand counts as its own end.
- Strike: the frames where an end is fastest (over 7 leg lengths a second and over 55 % of the clip's fastest end) and at least 15 % of a leg in front of the hips within the next 3 frames; a foot must also be above 70 % of a leg length. Ends fastest within 6 frames of each other are one blow, the fastest of them names it. Frames 0 to 3 are not read, since a blow there has no wind-up.
- Contact: the fastest frame, moved later while the limb is still above 70 % of that speed and straightens by more than 4 % of its length.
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

- The limits above are tuned on 21 hand-marked contacts (ten Mixamo clips on two bodies and one hand-keyed clip); on those, contact is median 0.7 frames from the hand mark.
- A blow that arrives slowly and rests extended (a spear push, a cast) is read at its fastest frame; the hand marks put it later, inside the rest, which the note gives.
- A clip whose travel was taken out on export still steps back to its start: its recovery runs to that return, later than a hand cut.
- Fast flails (a fall, a roll, a fist raised in a win) can read as blows; their note says slow or bent when they are.
