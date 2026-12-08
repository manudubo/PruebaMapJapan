# New-user walkthrough (find friction without waiting for a person)

Rule: before calling a flow "done", walk it as someone who has never seen the app, on a phone width (390 px), with a **fresh account on a cold device**, and write down what you find. A person watching is a bonus; it is not a precondition. This is the method that found the items in `docs/design/ux-redesign-v4/03-new-user-walkthrough-2026-12-08.md`.

## How
1. Fresh account (e-mail code flow, `recover.html`), empty storage, 390 x 844, light theme. Never reuse a warm session: the first visit is what a new person gets.
2. One script, one pass, no skipping steps you "know": landing, sign up, first screen, create, first content, share. Time every step and take a screenshot after each. Look at the pictures, do not only read the DOM text.
3. For every screen answer, in writing:
   * **The one thing**: what is the single next action, and is it the most visible element? If two things compete, one is wrong.
   * **Say it once**: does any sentence, label or icon appear twice on the screen (helper text plus empty state, heading plus subheading, button plus link)? Remove one.
   * **Defaults**: is there a field or step whose answer the app already knows (dates the trip already has, the country already chosen)? Prefill it and skip the step; offer "change" afterwards.
   * **Waiting**: does anything stay blank or say "loading" for more than about a second with no skeleton? Does a normal wait show a warning ("taking longer than usual") that sounds like a failure? A normal load must never look like an error.
   * **Icon-only and risky**: is an action only an icon, or is a destructive action the same size and position weight as the main one? Name the main action in words; tuck the destructive one away.
   * **Out of place**: is something there because the page has room, not because the person needs it now (settings in the middle of a task, a feature that needs setup shown before the first success)?
   * **Taps**: count taps from landing to first success (a city on the map). Write the number; try to lower it without removing a feature.
4. Write findings as: screen, what a new person sees, why it costs them, proposed change, effort. Fix with a before/after screenshot (see-it-before-shipping.md).

## Rules of thumb that came out of it
* Show the person's last known content at once and refresh behind it; a blank page with a title is the worst first paint.
* A feature that needs setup (an AI key) is not the first thing in the form people use every time.
* The first item of a list does not need the same questions as the tenth: infer from what the trip already says.
* Empty states teach one action. Not two buttons that do the same thing, not a dashed placeholder next to a heading that says the same.
* Settings (language, theme, privacy) live in Account, not under every page.
