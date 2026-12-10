# Image credits

## Landing hero photo (`frontend/public/landing-photo*.avif|webp|jpg`)

- **Photo:** "Bright orange torii gates with black Japanese calligraphy standing in a row at Fushimi Inari Shrine", Fushimi, Kyoto, Japan.
- **Photographer:** Daniel Seßler (Unsplash: @danielsessler).
- **Source:** https://unsplash.com/photos/orange-torii-gates-at-fushimi-inari-UBeu6RQueB4 (photo ID `UBeu6RQueB4`, published 2026-10-15).
- **Licence:** Unsplash License (https://unsplash.com/license): free to use, including commercially, without asking for permission or giving credit. The credit is kept here as a courtesy and for provenance.
- **Changes made:** cropped to 11:10 (full width, from y=220 of the 2800x4198 original), resized to 640, 1280 and 1920 px wide, and encoded as AVIF, WebP and JPEG. No colour edits.
- **Weights (gzip is irrelevant for these formats):** AVIF 27 KB / 55 KB / 116 KB, WebP 26 KB / 58 KB / 97 KB, JPEG fallback 100 KB; the limits are pinned by `frontend/tests/lcp-budget.test.ts`.

Replace the image by regenerating the same file names and keeping those budgets; update this file with the new credit.


## Landing hero, v4 (2026-12-09): AI-generated abstract contour-and-route art chosen by the owner
- **What:** `landing-photo-v4-{1170,1600,2000}.{avif,webp}` and `landing-photo-v4.jpg`: contour lines and a grid with one route and square stops. Neutral on purpose (no text, no landmark): the planner is for any place in the world.
- **Origin and licence:** one of the options the owner generated with an image-generation tool from a prompt written for this project (no third-party artwork, no photograph). The owner supplied it for use on this site; no credit is required. Used as delivered (2000x1333, native size): no recolour and no enlargement, so thin lines stay sharp.
- **Sharpness rule:** widths are real pixels (1170 covers a 390 px phone at 3x). AVIF is 4:4:4 at quality 68, WebP 86, JPEG 86. Weights: AVIF 27 / 37 / 50 KB, WebP 45 / 64 / 84 KB, JPEG 114 KB; limits pinned by `frontend/tests/lcp-budget.test.ts`. The dark theme inverts this file in CSS (`--landing-image-filter`), so there is no second asset.
- Earlier heroes (Fushimi Inari photo, Unsplash `UBeu6RQueB4`; the v2 vector sketch; the v3 recoloured grid) are no longer served; provenance of the photo stays above.
