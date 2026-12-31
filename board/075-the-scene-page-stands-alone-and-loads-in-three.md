---
title: The scene page stands alone and loads in three downloads
status: eyes
track: tooling
---
A scene stood inside the shell, under a loading screen that knew only the word "Code" for it, was reloaded by every edit of its code, and was built in animation frames from 1,200 small requests. Now it is a page of its own that nothing but its reader reloads: it reads its place whole (three files), builds the first picture in a loop of its own, and then asks the server for nothing more.

To judge: open a place from the sidebar in your own browser; it must say what it reads, then show the place.

## Log
- 2026-12-31: The Hall in a window in front, on an RTX 4080: first picture 8.5 s, hidden until 13.7 s, before; 6.6 s and shown at once now, all loaded at 9.5 s. In a covered window: 57 s before, 8 to 10 s now.
- 2026-12-31: Tried: four files of its code edited while it was open (four reload orders sent, none taken), the server stopped and four other rooms walked into, a wrong place name (said at once).
- 2026-12-31: Given up: other pages of the shell are kept asleep and come back at once, a scene loads again at each visit; and the tab holds the whole place, 253 MB for the Embassies.
