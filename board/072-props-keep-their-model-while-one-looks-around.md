---
title: Props keep their model while one looks around
status: eyes
---
Props changed model all the time on the scene page: one triangle budget made the whole scene coarser when flower beds came into view and finer when one turned away, and what stood out of view was loaded 12 times coarser. Now a model changes by its distance (`errorPixels`, `plantError`), the budget is a safety net that moves only every 4 m, and what is around the eye is loaded at half the detail in view. Middle could also grow coarser without end while its coarse levels were still loading.

To judge: walk and look around in Light and Full; do props still jump, and does Light hold 30 frames a second?

## Log
- 2026-12-31: Counted in Node over a 30 s tour, props a second that jump more than 2 pixels: Full 357 to 23, Light 353 to 40; most triangles in a frame Full 1.4 to 3.0 million (3.7 at 2560x1400), Light 0.6 to 1.1 (1.3 in a flower court). Weakest: Light at 2560x1400 in the flower court, 195 a second. No frame time taken on a real card.
