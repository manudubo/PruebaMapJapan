# Image credits

## Landing hero photo (`frontend/public/landing-photo*.avif|webp|jpg`)

- **Photo:** "Bright orange torii gates with black Japanese calligraphy standing in a row at Fushimi Inari Shrine", Fushimi, Kyoto, Japan.
- **Photographer:** Daniel Seßler (Unsplash: @danielsessler).
- **Source:** https://unsplash.com/photos/orange-torii-gates-at-fushimi-inari-UBeu6RQueB4 (photo ID `UBeu6RQueB4`, published 2026-10-15).
- **Licence:** Unsplash License (https://unsplash.com/license): free to use, including commercially, without asking for permission or giving credit. The credit is kept here as a courtesy and for provenance.
- **Changes made:** cropped to 11:10 (full width, from y=220 of the 2800x4198 original), resized to 640, 1280 and 1920 px wide, and encoded as AVIF, WebP and JPEG. No colour edits.
- **Weights (gzip is irrelevant for these formats):** AVIF 27 KB / 55 KB / 116 KB, WebP 26 KB / 58 KB / 97 KB, JPEG fallback 100 KB; the limits are pinned by `frontend/tests/lcp-budget.test.ts`.

Replace the image by regenerating the same file names and keeping those budgets; update this file with the new credit.


## Landing hero, v2 (2026-12-09): original illustration, replaces the photo above
- **What:** `landing-photo-v2-{640,1280,1920}.{avif,webp}` and `landing-photo-v2.jpg`: a contour-line map with a dotted route and five square stops. Neutral on purpose (no country, no text): the planner is for any place in the world.
- **Author and licence:** drawn for this project by the repository's own tooling from an SVG (no third-party material), so no credit or licence applies. The Fushimi Inari photo above is no longer served; its entry stays for provenance.
- **Weights:** AVIF 3 / 10 / 17 KB, WebP 7 / 23 / 39 KB, JPEG 35 KB; limits pinned by `frontend/tests/lcp-budget.test.ts`.
