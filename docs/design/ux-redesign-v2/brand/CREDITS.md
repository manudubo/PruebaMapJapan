# Image credits

## Landing hero photo (`frontend/public/landing-photo*.avif|webp|jpg`)

- **Photo:** "Bright orange torii gates with black Japanese calligraphy standing in a row at Fushimi Inari Shrine", Fushimi, Kyoto, Japan.
- **Photographer:** Daniel Seßler (Unsplash: @danielsessler).
- **Source:** https://unsplash.com/photos/orange-torii-gates-at-fushimi-inari-UBeu6RQueB4 (photo ID `UBeu6RQueB4`, published 2026-10-15).
- **Licence:** Unsplash License (https://unsplash.com/license): free to use, including commercially, without asking for permission or giving credit. The credit is kept here as a courtesy and for provenance.
- **Changes made:** cropped to 11:10 (full width, from y=220 of the 2800x4198 original), resized to 640, 1280 and 1920 px wide, and encoded as AVIF, WebP and JPEG. No colour edits.
- **Weights (gzip is irrelevant for these formats):** AVIF 27 KB / 55 KB / 116 KB, WebP 26 KB / 58 KB / 97 KB, JPEG fallback 100 KB; the limits are pinned by `frontend/tests/lcp-budget.test.ts`.

Replace the image by regenerating the same file names and keeping those budgets; update this file with the new credit.


## Landing hero, v3 (2026-12-09): AI-generated abstract art chosen by the owner, recoloured
- **What:** `landing-photo-v3-{640,1280,1920}.{avif,webp}` and `landing-photo-v3.jpg`: an orthogonal map grid with one route and three square stops. Neutral on purpose (no country, no text): the planner is for any place in the world.
- **Origin and licence:** one of four options the owner generated with an image-generation tool from a prompt written for this project (no third-party artwork, no photograph). The owner supplied it for use on this site; no credit is required. Recoloured here from warm beige to a near-neutral paper with slate planes (the blue route is untouched). The earlier Fushimi Inari photo (Unsplash, `UBeu6RQueB4`) and the v2 vector sketch are no longer served; their provenance stays above.
- **Weights:** AVIF 3 / 5 / 7 KB, WebP 5 / 11 / 19 KB, JPEG 30 KB; limits pinned by `frontend/tests/lcp-budget.test.ts`. The dark theme inverts this one file in CSS (`--landing-image-filter`), so there is no second asset.
