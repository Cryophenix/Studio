# Feedback

The note tool: N on any page `studio dev` serves takes a picture of the view, a box dragged on it keeps only that part, red marks show what is meant, and the words go with it into the project's inbox folder. `studio inbox` lists the notes, `studio inbox done <id>` removes one.

- `note.js`, `note.css`: the tool in the page. `server.js`: the dev server piece that adds the tool to every page it serves and takes the notes (`POST /api/inbox`). `entries.mjs`: the notes on disk. `lines.mjs`: a note as `studio inbox` prints it.

## What the code does not tell

- No page imports the tool: the dev server adds it to every page it serves, the Studio's and the project's, so a game holds no line of it and its own build never sees it. The shot service does not add it.
- A page entry with `notes: false` in `studio.config.mjs` is left alone, for a page whose keyboard is taken.
- A page with a scene offers it through one hook, `window.studioNote = { page, snapshot, seen, letGo }`, read when N is pressed: `snapshot()` resolves to a canvas of the drawn view, `seen()` returns `{ where, facts, pointAt(u, v) }` (the camera in `facts`, and what lies under a point of the picture, 0 to 1 from the top left), `letGo()` stops walking. Without the hook the picture is the largest canvas once it has drawn the next frame, or the page itself when no canvas covers a quarter of the window, and the note keeps only its address.
- A note's picture is the drawn view only, not the interface; its marks are found by a ray from the camera through the centre of each red mark. A note opens with Crop on: the first drag keeps that part of the view, then drags mark; a click, or Shift and drag, marks at once.
- `studio inbox` prints a note's `node` when its address holds `?node=`; a page that rewrites its address keeps the query words it does not own, so the node stays.
- A note keeps its page's address: on the scene and props pages the address holds the camera, so `again` shoots the same view; on a game page it reopens the page as it loads, not the moment played.
- A comment of the props page is a note with `asset`, `seed` and `about` (current, proposal or both); `GET /api/inbox/about?asset=<ID>` lists those waiting and those in `<inbox>/done/`, where `inbox done` moves a note about an asset.
- N is taken before the page's own keys (a listener in the capture phase), except while typing in a field.
