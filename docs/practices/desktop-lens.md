# Desktop lens

## Why
`mobile-lens.md` asks seven questions at 390 px. The trip is planned at home, on a laptop, and the v2 redesign was only judged on a
phone: on desktop the map covered the list, the navbar did not stick and the copy said "phone". The same feature must also pass at
1280 and 1920 px. This is the eighth question set; it sits next to the mobile lens and is answered in the same PR description.

## Rule
Before a feature or UI change is declared done, answer these five points in the pull request description (a point that does not
apply is "n/a" with the reason).

1. **Two widths looked at.** Screenshots at 1280x800 and 1920x1080, light and dark, first screen and after scrolling to the bottom
   (`engineering-process.md`, visual verification). Say what is above the fold at 1280x800.
2. **Space used on purpose.** One container and one gutter (`ui-layout-review.md` rule 1); at 1920 the page does not stretch lines
   past a readable length and does not leave a lone column floating. Two-pane layouts (list and map) keep a gap and never touch.
3. **Pointer and keyboard.** Every action works with a mouse and with the keyboard alone, with a visible focus ring; hover is never
   the only way to see or reach something; targets keep `--jp-control-h`.
4. **Nothing sticky over content.** Bars are opaque with token heights, the sticky map or panel can never reach the rows that follow
   it, `scroll-padding` clears the bars (`ui-layout-lint`: OCCLUDED, GAP, ANCHOR).
5. **Words that fit the device.** No "phone", "mobile", "tap" or "swipe" in copy a desktop user sees unless the feature is truly
   phone-only (`ui-layout-lint`: COPY, allow-list with a reason), in English and Spanish.

## Review checklist
- [ ] Screenshots at 1280 and 1920, light and dark, top and bottom of the page.
- [ ] `ui-layout-lint` passes (`cd tests && SKIP_REAL_AUTH=1 npx playwright test ui-layout-lint --project=chromium`).
- [ ] Mouse and keyboard reach every action; focus ring visible.
- [ ] No device word in en or es at >= 1024 px.

## Enforcement
`tests/e2e/ui-layout-lint.spec.ts` for points 2 (edges), 4 and 5; review and screenshots for 1 and 3.
