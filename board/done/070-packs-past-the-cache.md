---
title: The scene page reads its packs past Chrome's cache
status: done
track: tooling
---
On Windows Chrome the scene page under `dev` sometimes loses a piece of a pack: `net::ERR_CACHE_OPERATION_NOT_SUPPORTED` on `pictures.1.pack`, then "Failed to fetch". The page reads one 60 MB file in many ranges, six at a time, and Chrome's disk cache now and then refuses one. The shot service never shows it: its server answers `no-store`, while `dev` answers `no-cache`.

In `engine/world/reading.js`, in `fetched`, add `cache: 'no-store'`:

```js
const response = await fetch(urls[pack], { cache: 'no-store', headers: { Range: `bytes=${from}-${to - 1}` } });
```

The cost: a reload reads the packs from the server again, which matters only once a page is hosted far away.

Done when the scene page opens and walks under `dev` in Windows Chrome without that error.

## Log
- 2026-12-24: Measured from the Frost Hold in the user's Chrome, random ranges of pictures.1.pack, six at a time: 2 of 1,620 failed with the cache, 0 of 1,620 with no-store, which was also a third quicker (8.5 s against 12.8 for 1,440). The scene page itself was not opened with the change.
- 2026-12-24: Done in engine/world/reading.js: five places toured and one walked under dev in Windows Chrome, 8,321 ranges, 0 failed.
