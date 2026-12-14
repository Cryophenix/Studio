---
title: The Models page loads only the model it shows
status: done
track: studio
---
Proves: a page that lists a project's files asks the dev server for one module, not one request a file, and the Models page reads no model but the one shown.
Outside: the page's own start (the shell, its code, the renderer and its light).

## Log
- 2026-12-14: On the user's word in Placeholder (685 models). In the dev server virtual:studio-urls gives plain addresses and virtual:studio-files holds its json records inline (config.mjs, servedModule); api/models/kinds gives every model's kind in one answer, kept by size and date (pages/models/kinds.mjs). Measured in Chrome on Placeholder: the page's requests 900 or more to 57, first picture 5.7 s to 2.1 s after the shell's 0.8 s; the Catalogue 29 requests.
