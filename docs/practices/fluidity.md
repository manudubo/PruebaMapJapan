# Fluidity and perceived speed

## Why
V4 production measurements (docs/design/ux-redesign-v4/V4-05-fluidity.md): unhandled View Transition rejections in the console,
a 2.3 s place search, a 5 s "Create trip" with a frozen button, an offline page that listed nothing although trips were saved.
Each was a screen that waited in silence or an error nobody handled.

## Rule
1. **Handle every promise a browser API hands back.** A View Transition is started only through `runViewTransition` or
   `withStageTransition` (`modules/motion.ts`) or a call site that attaches `.ready.catch`, `.finished` and
   `.updateCallbackDone.catch` itself (the reorder mode). Never call `document.startViewTransition` bare.
2. **Never wait in silence.** Within one frame of an action the screen answers: a pressed state (`:active`), a loading state,
   or the result shown locally first. A slow call shows a designed loading, empty and error state (static, no shimmer); an error
   keeps what the person typed and offers Try again.
3. **A stale request is cancelled, not ignored.** Type-ahead and similar calls pass an `AbortSignal` (`fetchBounded` accepts one);
   an aborted request is not an error state. The server rate limits stay as they are.
4. **Motion uses the tokens** (`--jp-dur-press`, `--jp-dur-fast`, `--jp-dur`, `--jp-ease`), animates only `opacity` and
   `transform`/`translate`/`scale`, and every movement sits behind `prefers-reduced-motion: no-preference`. Feedback that is not
   motion (an opacity or colour change on press) stays on.
5. **Offline is a state with a way forward**: say "You're offline" and list what works (saved trips, each a link). Long saves
   show real progress and end in a stated result ("Saved for offline: <time>").
6. **Speculation Rules stay prefetch-only on public pages** (pinned by `tests/speculation-rules.test.ts`); widening them is the
   owner's decision.

## Review checklist
- Does any new `startViewTransition` call handle all three promises? (`tests/view-transition-rejections.test.ts` scans `src`.)
- What does the person see in the first 100 ms after the tap? What if the call fails?
- Is a stale request aborted? Is there a test with fake timers for the timing you claim?
- Is the new motion behind `no-preference`, using tokens, with a non-motion cue that survives `reduce`?
