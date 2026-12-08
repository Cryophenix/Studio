---
title: Error: the board panel counts later cards as open, and a reply cannot be taken back
status: ready
track: studio
---
Two faults of the VS Code board panel, seen in Placeholder on 2026-12-05 and asked for by the user. Done when the panel's count is the cards on the board and a reply sent by mistake can be undone.

- The count: the panel showed 29 open where the board holds 14. The open count in tools/board.py (every card whose status is not finished) also counts the cards filed in the later folder: 14 current plus 15 later.
- The reply: Looks good in vscode/media/board.js sends at once and sets answered: yes; nothing takes it back. The user sent one by mistake on a card that was not done and wrote: I can't cancel the look good.

## Log
- 2026-12-05: written from a Placeholder session, with the user's yes
- 2026-12-08: The count moves to card 48 on the user's yes; this card keeps only the reply that cannot be taken back.
