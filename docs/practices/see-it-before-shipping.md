# See it before shipping (UI, copy and e-mail)

Rule, agreed with the owner on 2026-12-07 after a code e-mail shipped with extra words inside the code box: a change that someone will look at or touch is not done until it has been looked at and touched.

1. **Look at the real output.** Render it and read the picture: pages with the `ui-review` skill, e-mails with `node scripts/email-preview.mjs --out DIR --backend-only` and a screenshot at 375 and 600 px. Reading the HTML or a passing test does not count.
2. **Do the gesture.** For anything copied, selected, tapped or typed, do it: a code must select as the digits alone; a button must be 44 px; a field must accept what it asks for.
3. **A guess about a third party never beats the visible design.** Gmail "Copy code", Apple AutoFill and similar detectors are undocumented. Do not add visible text, boxes or markup for one unless it was measured on the real client and costs the reader nothing. If the effect cannot be checked here, say so and leave the design simple.
4. **Nothing the reader does not need.** Every sentence, label or control is asked: does the person lose something if it goes? If not, it goes. A line that repeats the one above it goes.
5. **Say what was and was not seen.** The hand-off names the pictures looked at and the gestures done, and lists what could not be checked (real phone, real mail client).

E-mail specifics: the code sits alone in its box (nothing else selectable with it); the subject leads with the code (`123456 is your TPlan code`, the shape Gmail's "Copy code" card recognises); the plain-text part has the code alone on its own line; the preheader does not repeat it. Guarded by `backend/src/email/otp-message.test.ts`.
