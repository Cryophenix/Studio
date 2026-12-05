# rig

The Studio's one humanoid skeleton, and the maps that convert every outside rig to it once, at intake. Games only ever see this skeleton.

## Files

- `skeleton.json`: the contract: names, parent tree, rest pose, axes, extras, sockets, clip rules.
- `maps/mixamo.json`: Mixamo names, from mixamo.com and from any tool that writes them (Blender exports, Make-It-Animatable).
- `maps/tripo.json`: Tripo's humanoid auto-rig (Mixamo names, Tripo's own traps).
- `maps/bip001.json`: 3ds Max Biped names (`Bip001 ...`, `Bip01 ...`).
- `maps/unreal.json`: the Unreal mannequin names (`pelvis`, `spine_01`, `upperarm_l`).
- `maps/rigify.json`: Blender Rigify deform bones (`DEF-...`).
- `maps/quaternius.json`: Quaternius' own Blender rig (`Root`, `Body`, `UpperArm.L`, pole targets `PT.L`), the sample character's.
- `gltf.js` (a read glb as a model of nodes, meshes, skins and clips, and that model written; the file itself is read and written by `export/glb.mjs`), `contract.js` (the skeleton, the maps, deciding each bone), `source.js` (a source rig in metres, Y up, facing +Z), `build.js` (pose to T, bone frames), `intake.js`, `apart.js` (a file's other rigs as parts, rigid parts' bones), `clips.js`, `check.js`, `fit.js` (every family map tried on a file's names, for `rig report`), `chains/chains.js`: the code of the tools (commands in `tools/README.md`).

## The skeleton

- Names are Mixamo's without the `mixamorig:` prefix: 65 bones, 20 of them required.
- Metres, Y up, the character faces +Z, its left hand is on +X.
- The Hips joint sits at x = 0, z = 0; the lowest point of the skinned mesh at rest is at y = 0 (`placement`, 1 cm tolerance).
- A part of a kit (a head piece, a boot, a tail: a mesh skinned to the whole skeleton) is told from a character by its mesh being under half the skeleton's height (the head top's rest height, `isPart` in `check.js`): `rig check` then judges its height by the skeleton and does not ask its lowest point to be on the ground, and `rig intake` sizes it by the skeleton and keeps it where its skeleton puts it (no lift to the floor).
- A part file without a `Hips` of its own (one skin whose joints name Studio body bones, `partShaped` in `check.js`) is judged as a part by `rig check`: indices, every joint a body or extra bone by name (a source name gets its intake name), no name twice, every weight on a joint the skin has and each vertex's weights adding up to 1, no full skeleton asked; a file whose skin holds every required bone but `Hips` is a character that lost its Hips, and fails as one.
- A face bone a family carries (eyes, eyebrows, eyelids, jaw, tongue, teeth, lips, cheeks, nose, ears) is an extra bone kept as it is (`mixamorig:LeftEye` reads `mixamorigLeftEye`).
- Every node above Hips has an identity transform, and no node of the skeleton carries a scale.
- Hips is the top bone: there is no root bone; root motion is the Hips translation.
- Rest pose is a T-pose: each bone points from its joint towards its `aim` child along `dir`, within `tolerance_deg`.
- A bone with `aim: null` (head top, toe end, finger tips) continues its parent's line.
- When a bone's `aim` child is absent (a hand without fingers), the bone continues its parent's line.
- Bone frames (`frame`): local +Y runs from the joint to its aim child; local +Z is `roll` made perpendicular to +Y; local +X is Y cross Z.
- `roll` is the same world direction on both sides (arms and fingers: down; spine, neck, head, legs: forward; foot and toes: up), within `roll_tolerance_deg`.
- Fixed by the contract: names, parents, required or optional, aim child, direction, roll.
- Varies per character: joint positions, bone lengths, height, how far the thumb and fingers spread within their tolerance.
- Required: Hips, Spine, Spine1, Spine2, Neck, Head, and on each side Shoulder, Arm, ForeArm, Hand, UpLeg, Leg, Foot.
- Optional: HeadTop_End, ToeBase, Toe_End, and the fingers (Thumb, Index, Middle, Ring, Pinky, segments 1 to 4).
- An optional bone needs its parent: a finger may stop after segment 1 or 2; segment 4 is the weightless tip.
- An extra bone (cloth, hair, tail, horns) has any name the body lacks, matches `extras.name`, and hangs on a body bone or another extra bone.
- An extra bone's name is its source name made safe by one rule shared by intake, clips, chains and check: normalised as below, accents dropped, every other run of characters outside `A-Z a-z 0-9 _ -` replaced by `_` with the first 6 hex digits of the original name's FNV-1a hash added (`GENERATED_wep_M_拖我改武器旋转中心` reads `GENERATED_wep_M_f95351`), `x` put before a name that does not start with a letter, `_2`, `_3` added to repeats in file order.
- An extra bone never takes a body bone's name: a renamed body bone is refused.
- A socket is a weightless node named `socket_<name>` on a body or extra bone; `sockets.standard` lists the four the maps produce.
- A socket's local +Y runs along what it holds, grip to tip (Biped's `wep_` nodes do); clips key its rotation, and its translation in every clip of the file when the source moves it more than `socket_move_m` (5 mm) off its rest place on the Studio bone it hangs on in any clip (measured in that bone's frame, scaled with the character like its rest offset).
- A helper node (an effect mount, a hit box, a look-at point) is any other node that is not a joint of the skin and not named `socket_`: it keeps its rest place on its bone, socket, helper or the scene, carries no weight and no keys, and `rig check` lists it without fault (it is told from a socket by its name, from an extra bone by not being a joint).
- A rigid part (head, weapon) hangs on the bone or socket named under `bone` in its root node's glTF extras, or on its slot's bone (`rigid_parts.slots`, named under `slot` in the extras); the name may be the Studio name or the source name; intake keeps the part's place and writes the Studio name back under `bone`, and `rig check` fails when no skeleton node has that name or the part hangs elsewhere.
- Clips are glTF animations on this skeleton at 30 samples a second, times in seconds; a clip whose length is not a whole number of samples ends on one more key at its true end, so its length and its last pose are the source's.
- Where the pose halfway between two samples misses the source's by more than `half_key_miss_m` (1 cm) at a body joint or socket, the source's pose there is added as a half-step key (a fast spin of a source keyed 60 times a second). `rig check` takes a half-step key only between two keys on the grid, and refuses a clip where over a third of the keys of one track are half-step keys: that is a clip keyed 60 times a second (half its keys), not a few fast moments.
- A clip keys rotation on every bone, translation on Hips, on the extra bones its source moves (Biped correctives, face joints) and on the sockets it moves (above), and no scale.
- On load the Hips translation keeps its height and every key's x and z are set to the first key's: the hips' travel across the floor is removed.
- Which span of which clip plays each state, and its marks, are in the motion json (`clips.motion_json`), the shape of the fighter kit's `motions/<body>.json`.
- A span has `clip`, `from`, `to` (seconds of the clip), `loop`, `rate`, `marks`, `holds`, `twos`.
- `marks`: `contact` (the blow lands), `release` (the projectile leaves), `chain` (the next blow may start here).
- `holds`: a list of `[at, seconds]`: the pose at clip time `at` is held that long.
- `twos: true`: the clip is stepped at 12 poses a second.
- A state may be given per weapon family as `<state>.<family>` (`windUp.axe`), which wins over the plain state.

## A map file

- `format`: `studio-rig-map/1`. `family`: the file's name.
- `detect.generator`: a pattern the glTF `asset.generator` must match, or null.
- `detect.bones`: names that must all be present (after the prefix is removed) for the family to be recognised.
- `prefix`: a pattern removed from a name before it is looked up in `bones`, or null.
- `parents` (optional): source bone to the source bone it hangs on for the Studio, for a body bone the source places elsewhere (an IK foot under the root).
- `bones`: source name (normalised, prefix removed) to Studio bone; several source names may lead to one Studio bone (variants of one family), but a file may hold only one of them.
- `fold`: patterns; a folded bone's skin weights go to its nearest kept body ancestor and the bone is removed.
- `drop`: patterns; a dropped bone must carry no skin weight.
- `sockets`: source name to socket name; the node keeps its rest place relative to its parent.
- `extras`: patterns of the names kept as extra bones, with their own name.
- `rest.pose`: `T`, `A` or `varies`; `arm_down_deg_seen` and `leg_out_deg_seen` are the angles measured on real files (arm below horizontal, thigh out from vertical); the converter measures each file anyway.
- `rest.fingers`: how the fingers rest in that family's files: `straight`, `curled` or `varies`.
- `height_m_seen`: the head-top joint heights measured on real files of the family.
- `fingers`: fingers per hand, segments per finger, and how tips come (`joint`, plain `node`, `none`, `varies`).
- `traps`: codes from the list below.
- Every pattern is a JavaScript regular expression tested on the whole normalised name (prefix kept); it may match a part of it.
- A name is normalised by removing `.`, `:`, `/`, `[` and `]` and turning each run of spaces into `_` (as three.js does): `mixamorig:Hips` reads as `mixamorigHips`, `DEF-upper_arm.L.001` as `DEF-upper_armL001`, `Bip001 L Thigh` as `Bip001_L_Thigh`.
- Families are tried in the order tripo, mixamo, bip001, unreal, rigify, quaternius; the first whose `detect` passes wins; none passing means the file is refused.

## Order in which a bone is decided

1. Named in `sockets`: a socket.
2. Found in `bones`: a body bone.
3. Matches `fold`: folded.
4. Matches `drop`: dropped.
5. A plain node (not a skin joint): the end of an extra chain when it is a leaf whose parent is an extra, otherwise a helper node.
6. Matches `extras`: an extra bone.
7. Anything else is refused, by name.
- After that, an optional body bone whose Studio parent is absent is dropped (a Biped finger tip on a one-segment finger).
- Nodes outside the bones that neither hold the Hips nor a mesh (effect mounts under the source's root) are helper nodes too, on the scene; those under another rig's joints go with that rig.
- Joints that do not hang under the source's Hips belong to another rig in the same file (a weapon's own skeleton) and are split off: `rig intake` writes each, with the meshes skinned mostly to it, as `<out>.<top joint>.glb` (`--no-parts` skips it), with the source's clips, under the same names and lengths as the body's, keyed in the frame of the socket it hangs on (or of the scene when it hangs on none), translation and rotation on every joint, half-step keys by the same rule as the body.
- Such a part hangs on the socket named under `bone` in its top joint's extras, else on the socket that holds it in the most clips (its top joint within 3 % of a leg of one place in that socket's frame through the clip, sampled 10 times a second), placed as in the first such clip; with neither, it stays where the source puts it at rest.
- Some Biped sockets rest at the floor and reach the hand only in the clips (seen on one file): intake keeps their rest place, so a part hung there rests at the floor too.

## Traps

- `prefix_digit`: Mixamo writes `mixamorig1:`, `mixamorig2:` when several characters were rigged; the prefix pattern takes the digit.
- `node_scale`: a node above the bones scales them (0.01 for centimetres, or 100): bake it.
- `axes_off`: some tools that write Mixamo names deliver the model lying down or tilted (Make-It-Animatable: head along +Z, tilted back about 15 degrees).
- `height_normalised`: Tripo delivers every model about 1 m tall (seen 0.94 to 0.99 m at the head top): the true height is given at intake, never guessed.
- `rest_from_input`: Tripo keeps the pose of the model it was given: a T-pose, a drooped T (11 to 14 degrees) or nearly an I-pose (69 degrees).
- `unweighted_body_nodes`: Tripo leaves unweighted body bones (finger segments, HeadTop_End, Toe_End, finger tips) as plain nodes outside the skin: they become joints.
- `many_skins`: one skin per mesh (12 in one Biped file): merge them into one skin.
- `separate_rigs`: a weapon or shield with its own skeleton beside the body's: split it off as its own part.
- `helper_nodes`: hit boxes, colliders, look-at helpers and effect mounts as plain nodes under body bones or the root: kept as helper nodes by rule 5.
- `clip_rate_60`: Biped source clips seen at 60 samples a second: resample to 30, with half-step keys where a fast move needs them (a 2000 degrees a second spin put a knee 5 cm lower between two samples).
- `correctives`: Biped knee, elbow and wrist correctives (`_t[xyz]_plus|minus`, `corrective_`) are moved by the clips (up to 12 cm): kept as extra bones with their translation; folded, the knee lost its shape (6 cm); Unreal's correctives (`knee_`, `thigh_bck_` and the like) are extras by the same rule.
- `not_humanoid`: Biped also rigs animals (a dog with one-segment fingers passed the map): intake asks before taking a four-legged Biped.
- `root_bone`: a `root` joint above the hips: dropped, its motion goes into Hips.
- `z_up_inside`: the bones are Z-up inside, turned by a node (a -90 degree turn about X): bake it.
- `faces_minus_z`: the character faces -Z (its left on -X): turn it 180 degrees about Y.
- `rest_not_node_pose`: the node transforms hold a posed frame, not the rest: read the rest from the inverse bind matrices.
- `ik_feet`: the feet hang on the root and the clips move them as IK targets, sometimes without moving the legs: the converted leg is bent to reach the foot (`parents` in the map).

## What each map is based on

- mixamo: 65 names of a mixamo.com download, two Blender-exported bodies, a Make-It-Animatable output and a Tripo rig re-exported from Blender with 47 chain bones.
- tripo: three Tripo humanoid rigs (Mixamo preset), one T-pose, one drooped T, one near I-pose.
- bip001: fifteen Biped units of one game (six player characters, nine enemies): 14 pass, a flying enemy has no Biped and no family.
- unreal: two CC0 animation libraries and a fitted character in UE naming (UE4 shape with `_04_leaf` tips); the UE5 names (`spine_04`, `spine_05`, `neck_02`, metacarpals, twist `_02`, correctives, `ik_`, `center_of_mass`, `interaction`) are from Epic's published mannequin, not checked on a file.
- rigify: one game-rig export (`DEF-hips`, `DEF-neck`, `DEF-head`, no twist segments); the standard generated names (`DEF-spine` to `DEF-spine.006`, `.001` segments, palms, `DEF-pelvis`) are from Rigify's human metarig, not checked on a file.
- quaternius: the sample character (Ultimate Modular Women): `Body` is the Studio Hips (the legs hang on it), its `Hips` is folded into it, the first finger segment (the palm bone) is folded into the hand, `Foot.L_end` (the toe tip) is the toe bone.

## What the converter must do, in order

1. Read the glTF; take the rest pose from the inverse bind matrices, not from node transforms; merge skins that share the body's joints.
2. Normalise names and find the family (or take it given); decide every bone in the order above; refuse with names on any refusal, a weighted dropped bone, two sources for one Studio bone, or a missing required bone.
3. Split off joints that are not under the source Hips as their own rigs.
4. Bake every transform above Hips (scale, Z-up turn, root bone) into bones and meshes; convert to metres.
5. Turn the character to face +Z with its left on +X (measure it on the arms and toes, do not trust the map).
6. Fold: add each folded bone's weights to its nearest kept body ancestor, remove it, re-parent its children keeping their world rest.
7. Rename body bones and sockets; drop optional bones whose Studio parent is absent; make plain body nodes into skin joints with no weight.
8. Pose to T: turn each body bone, parents first, so it points along `dir` (exactly for Arm, ForeArm and Hand; the others only when outside `tolerance_deg`), skin the mesh in that pose and take it as the new rest.
9. Set every bone's frame by the rule (Y to aim child, Z from roll, X = Y cross Z) and rewrite local transforms and inverse bind matrices; the mesh does not move.
10. Scale to the height given at intake when the family is `height_normalised`; place Hips at x = z = 0 and the lowest rest vertex at y = 0 (a part: scaled by its skeleton's height and left at its source height).
11. Clips: each Studio bone keeps the world turn of its source bone (Studio world = source world x inverse source rest world x inverse T-pose turn x Studio rest world); where folded bones sit between two body bones in a chain, the upper body bone takes the turn of the last folded bone of that run.
12. Clips: Hips translation in metres (scaled by the hips-height ratio when the clip goes to another body), resampled to 30 a second with the true end and half-step keys, tracks of folded and dropped bones removed, extras' and moving sockets' tracks re-expressed in their new frames.
13. Write one glb (one skin, Studio names, extra bones, sockets and helper nodes kept, the glTF `extras` of the scene, of kept nodes, meshes and primitives kept, the extras of the nodes above the Hips merged onto Hips), then run `rig check` on it.

## How the converter does it

- Node with three.js maths, not Blender: the rebind is plain linear skinning in the T-pose (what Blender's "apply pose as rest" does), so node gives the same mesh, runs headless on WSL and Windows without an install, gives byte-identical output for the same input, and shares its reading of the skeleton with `rig check`.
- Skins are merged into the reference skin (the one holding Hips) through a joint they share, else through the node tree.
- Facing is measured on the hips, feet and head; within 10 degrees of an axis turn that whole axis turn is applied, so a model standing a few degrees off its axes keeps that small angle (nothing moves against the source); further off, the measured turn is applied (a tilted model).
- A mesh node whose name a skeleton node already takes is renamed by the repeat rule (`Head` becomes `Head_2`), and intake prints it; helper nodes are named by the extra-bone rule.
- A source whose head stands more than 20 units above its feet is read as centimetres.
- Arm, ForeArm, Hand, UpLeg and Leg are turned exactly to their direction; any other bone outside its tolerance is turned to 95 % of its tolerance, the least change to the mesh; fingers inside their tolerance keep their curl.
- A missing Spine, Spine1, Spine2 or Neck is inserted with no weight, evenly spaced on the line between its neighbours, and reported.
- Skin weights under 10 % on a dropped bone or a bone above the hips are removed and the vertex renormalised (an Unreal `root` on the feet); more is refused. A vertex keeps its four largest weights.
- A primitive weighted mostly to another rig's joints is left out and named in the report.
- A mesh that is not skinned and hangs under a bone is kept on the nearest kept bone, its place unchanged.
- Clip names lose Blender's `<armature>|` prefix.
- Hips translation in a clip: the target's rest place plus the source's move scaled by the leg length ratio (hip joint to ankle; 1 within one character); a body bone the source does not have holds its rest.
- A foot moved through `parents` is reached with a two-bone bend of the leg in every sample (the knee bends in its own plane, then the leg swings to the target).
- `rig clips` writes the character's skeleton (no mesh, no helper nodes) with the clips; an extra bone of the character the source lacks holds its rest (springs move it at run time).
- `rig clips` adds each socket of the source the character lacks, on the same bone (or its nearest kept ancestor), its offset turned into that bone's frame and scaled by the leg length ratio.
- `rig clips` grounds by default (`--no-ground` keeps the source's heights): where the source's lowest body joint is not a foot or toe and is lower than a quarter of the source's leg (lying, kneeling, a hand down), the hips move up or down so the character's lowest body vertex is at height 0, or its lowest joint at the source's height above the floor when it has no mesh; the move fades out over 0.2 s on each side; frames where a foot is lowest never change, so standing clips stay as they are.
- A body vertex is one weighted at least half to body bones (at most 3000 per primitive, evenly picked): cloth and hair chains, rigid parts and split-off rigs never count.
- Grounding only corrects a frame where the source's own lowest body vertex is within 2 cm of the source's floor or below it (its lowest rest vertex), and never lowers a frame where the source body is higher than that, so a body thrown into the air stays in the air; a source with no mesh is judged by its joints alone.
- Measured, grounding never changes a frame where a foot is the lowest joint, so standing clips come out byte-identical with or without it; on the sample character only Death and Roll change (lifted up to 18 and 9 cm out of the floor) and `motion audit` reads every case of its graph the same.

## Chains (`rig chains`)

Extra bones for loose parts of a character already on the Studio skeleton, from a short JSON (the recipe lives in the game):

- `segments` (optional): a glb beside the JSON whose meshes are named parts (Tripo's Segment of the same model), lined up on the character by their boxes (turned 90 degrees if the widths say so, scaled on the height); each face takes the part of the nearest segment face. Left out, the parts are the character's own mesh names (a model made in parts).
- `tail`: `{ parts, bones }`: a chain `tail_1..n` under `Hips` through the middle of slices along the tail, measured over its surface from the point nearest the hips; the tail follows the chain alone.
- `hair`: `{ parts, bones, head | skull: { bone, parts } }`: hair farther than 1 to 1.5 times the skull's radius from its centre and behind it goes to `hair_1..n` under `Head`, from the top of the hair down the fall; `head` names the head part (its box centre and median radius), `skull` names parts whose box centre is the skull's centre (the ears) and the bone whose distance gives the radius.
- `coat`: `{ parts, chains, bones, blend, sleeve, closed }`: below the hip joint, the coat minus its hanging sleeve ends (within `sleeve` metres of a forearm and weighted more to the arm than the leg) gets `chains` chains `coat_<n>_1..` (half per side, never across the front) from the hip line to the hem under `Hips`, blended in over `blend` metres; leg weights go to `Hips` over the same band; `closed: true` shares the back seam between the two rear chains.
- `sleeves`: `{ parts, bones, from, blend }`: each sleeve part gets `sleeve_L_1..n` or `sleeve_R_1..n` under the nearer forearm, from `from` (share of the forearm from the elbow) to the cuff, blended over `blend` of the forearm.
- `rigid`: `{ <bone>: [parts] }`: parts held wholly by one bone.
- Faces joining a rigid part to anything else, and the free skirt to anything not skirt, are removed. Every chain ends with one weightless leaf bone for spring solvers. Distances are metres. Chain bones' local +Y runs along the chain; clips of the file get rest keys for the new bones.
