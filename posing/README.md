# Posing

The posing page (`/studio/posing/?move=<name>`; without a move, the list): a move's video takes, played; marked frames are lifted to a pose by SAM 3D Body, shown on the entry's figure over the frame, and corrected bone by bone. A move is a folder of the moves folder (`posing.moves` in `studio.config.mjs`) with its `move.json` and its takes.

- `server.js`, a dev server piece: `GET /api/posing/moves`, `GET /api/posing/move/<name>/<file>` (a move folder's files), `POST /api/posing/lift` `{move, n, png, box}` (saves the frame, runs the motion tools folder's `sam3d/lift.py` under `flock` on the heavy lock, then `joints-to-clip.mjs --smooth=0`), `POST /api/posing/save` `{move, take, marks}` (writes `marks.json`, then `poses.json` through `kimodo/poses.mjs`, then the first `track.json`; answers with the `pose-track.mjs` command that builds the clip and its motion bench address).
- Without that API (the shot service) the page is read only: it reads the move's files from the checkout, the take from `?take=` or `marks.json`.
- The hash picks what a shot shows: `#mark=<k>` (the k-th mark in time), `&joint=<Bone>` (its rings), `&pose=off`.
- Dragging a joint swings the bone above it (a hand drag turns the forearm about the elbow), stored as that bone's `fix`; the rings then sit on that bone.
- The lift reads where SAM 3D Body lives from `posing` in the project's `studio.config.mjs`: `{ sam: <its folder>, python: <its venv python>, lock: <the heavy lock file>, threads?: 6, moves: <the moves folder>, tools: <the motion tools folder> }`; without it, or on a machine without those files, it answers that SAM 3D Body is not there. CPU only, about half a minute a frame.
- The overlay is the bench's camera (`rig-bench/stage.js` `frameOn` with the move's `camera`, framed on the entry's height) over the video's picture, so it matches only when the take's first frame was drawn from that same view.
- A joint turned with the rings is stored as `fix` exactly as `kimodo/poses.mjs` reads it: a turn about the kit's world axes (Euler XYZ, degrees), applied parent first, carrying the bones below; the page poses the kit skeleton the same way and the figure follows it through the bench's fitting.
- Alt+drag moves where she stands over the floor (`root`), which becomes the track's path.
