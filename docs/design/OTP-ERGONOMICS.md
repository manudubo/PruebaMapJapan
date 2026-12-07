# OTP ergonomics: making the e-mailed code easy to copy and fill (OTP-UX-01)

Research date: 2026-10-14. Every claim carries a label:

- **VERIFIED**: the source URL was fetched during this research and the quoted line is on the page.
- **VERIFIED (secondary)**: confirmed only through press or a forum post, not the vendor's own page.
- **UNVERIFIED / HYPOTHESIS**: not confirmed by a fetched source; needs a device test.

Scope: the 6-digit code from the backend OTP e-mail (password backup / change) and the Keycloak verification code, entered in this PWA.

## 1. Owner's preliminary findings

| # | Owner claim | Verdict |
|---|---|---|
| a | Gmail "Copy code": card in the e-mail and next to the inbox preview, not always; not Gboard-integrated; seen with shops/banks; no official requirements | **Mostly confirmed, with one nuance.** Press describes a button under the subject line in the inbox preview ("will appear directly in the preview of emails that contain a verification code", analyticsinsight.net) and a card at the top of the opened e-mail (search summary of press). Inconsistent: "doesn't seem to work every time just yet". Rolling out on Android and iOS apps, not Gmail web. No keyboard integration is described (the article does not mention the keyboard; absence, not a denial). Google publishes no requirements: **VERIFIED (secondary)**; I found no Google page for it. Sender types (shops, banks) are press wording. |
| b | Apple: format applies to SMS from iOS 14/Big Sur; web needs `autocomplete=one-time-code`; Apple docs describe SMS and not e-mail; forum reports of e-mail failures | **Confirmed for the SMS docs, but incomplete: Apple does ship e-mail AutoFill since iOS 17.** See 1.1. |
| c | IETF `One-Time-Code` header (Apple), expired June 2024, implementation section mentions only SMS | **VERIFIED.** See 1.2. A newer Google draft exists (`OTP-Token`), see 1.2. |
| d | Gmail schema.org markup needs registration, DKIM/SPF, static sender, volume; no verification-code type; out of scope | **VERIFIED.** See 1.3. |

### 1.1 Apple (a, b)

- **VERIFIED**: https://developer.apple.com/documentation/security/enabling-autofill-for-domain-bound-sms-codes : "In iOS 14 or later and macOS Big Sur or later, format the SMS messages you send to bind your service's one-time codes with its DNS domain." and "For your website, set the HTML `<input>` element attribute `autocomplete=one-time-code`." Last SMS line: `@example.com #123456`.
- **VERIFIED**: https://developer.apple.com/documentation/security/one-time-codes : "iOS detects when an SMS message contains a one-time code and offers that code for AutoFill in one-time code fields in apps and websites." Mail is not mentioned. This is the page the owner's finding (b) refers to.
- **VERIFIED**: Apple developer forum https://developer.apple.com/forums/thread/810439 (Dec 2025, zero replies): "The One-time codes documentation details how to enable autofill for SMS based codes. However, there is no details about how to correctly implement autofill for email based codes." plus "autofill works inconsistently ... latency of 10-15 seconds from when the email arrives".
- **Correction to (b), VERIFIED (secondary)**: iOS 17 / macOS Sonoma added Mail as a source. Forum thread https://developer.apple.com/forums/thread/738690 quotes Apple's announcement: "One-time verification codes you receive in Mail are filled in automatically, so you can log in without leaving Safari." An Apple Frameworks Engineer replied only "Please file a feedback request and attach the full source (`*.eml`)". Apple Support (support.apple.com/guide/iphone/automatically-fill-in-verification-codes-ipha6173c19f/ios, found via search; its body was truncated for my fetch, so UNVERIFIED by me) is reported to say the "Delete After Use" setting covers codes "in Messages or Mail" for iOS 17+.
- **VERIFIED (forum)**: an e-mail code did not autofill when the site was on a subdomain and the sender domain did not match exactly; in other reports it failed even with `autocomplete="one-time-code"`. No Apple documentation of e-mail requirements exists (none found).
- **HYPOTHESIS**: iOS Mail detection works on a plain "code on its own line, near words like 'code'" heuristic with the sender domain related to the site domain. Not documented. Test plan: send the e-mail from the site's domain, then from a different domain, to an iOS 17+ device with Mail and check the QuickType bar.

### 1.2 IETF drafts

- **VERIFIED**: https://www.ietf.org/archive/id/draft-wells-origin-bound-one-time-codes-00.html (Apple authors, Dec 2023): "This Internet-Draft will expire on 9 June 2024."; "we define a `One-Time-Code` message header that contains the one-time code and origin-binding information about it."; "The information in the body of this header MUST use a DKIM-style tag list"; Implementation section: "Apple and Google ship implementations of the domain-bound one-time code parser for SMS messages." Only the SMS parser is mentioned, so the owner's hypothesis is supported for the text of the draft.
- **HYPOTHESIS (test)**: whether Apple Mail reads the header. The draft says nothing about it; the Apple forum poster could not tell either. A test would add the header from the backend and see whether AutoFill changes. Cheap to try, outside this task's allowed files (backend), so listed as an experiment.
- **New, VERIFIED**: https://www.ietf.org/archive/id/draft-goto-otp-token-01.html (Google authors Sam Goto and Mike West, published 21 Sep 2026, expires 25 Mar 2027, intended status Standards Track): `OTP-Token: "123456"; origin="https://example.com"` , structured field, `origin` required, at most once per message. It "does not mention Gmail or any email client implementing the header". So it is a proposal, not a deployed feature. Do not build on it yet.

### 1.3 Gmail schema.org markup (d)

- **VERIFIED**: https://developers.google.com/gmail/markup/registering-with-google : e-mails must be "authenticated using DKIM or SPF" with a domain matching the From address; must originate "from a fixed address"; sustained volume "order of hundreds of emails a day minimum" "for at least a few weeks"; the sample must come from live servers.
- **VERIFIED**: https://developers.google.com/gmail/markup/overview lists actions, highlights (bus, car rental, flight, event, order, parcel, hotel, invoice, restaurant, train) and Calendar types. No verification-code type. Out of scope for a PoC with a dedicated Gmail sender.

## 2. Android, Chrome, other mail clients

- **WebOTP is SMS-only. VERIFIED**: https://developer.mozilla.org/en-US/docs/Web/API/WebOTP_API : the API is for "verify that a phone number belongs to a user", `transport: ["sms"]`, not Baseline. Format: last line `@www.example.com #123456`.
- **SMS Retriever. VERIFIED**: https://developers.google.com/identity/sms-retriever/overview describes "automatic SMS-based user verification in Android apps"; the page does not mention e-mail. Android native apps only, not a web page.
- **Chrome autofill of one-time-code fields. VERIFIED (partly)**: Chromium `components/one_time_tokens` README: "Initially this will only support SMS OTPs but it is designed to support multiple types of one time tokens"; the tree has an `email` backend directory with no description. Press reports a Gmail-OTP experiment in Chrome Canary on desktop (UNVERIFIED by me, search summary). Conclusion: do not rely on Chrome filling an e-mailed code; the user relies on the Gmail "Copy code" button or select-and-copy.
- **web.dev says `autocomplete="one-time-code"` "works only on Safari 12 and later"** (https://web.dev/articles/sms-otp-form, VERIFIED); that page may be dated; MDN says Safari prompts for it. Keep the attribute anyway: it is harmless elsewhere and password managers may use it.
- **Outlook / Yahoo**: I found no documented copy-code or autofill for e-mailed codes in Outlook mobile or Yahoo Mail. **UNVERIFIED** (absence of evidence, search only). Treat them as "user selects and copies".
- **Gmail web**: no Copy code (press: "not on the web yet").

## 3. Content conventions of the e-mail (applied by the template agent, not in this change)

| Convention | Evidence | Note |
|---|---|---|
| Code alone on its own line, large, monospace | Common practice; Apple's SMS format puts the code on its own line (VERIFIED for SMS). For e-mail, HYPOTHESIS: detectors likely work on prominent standalone numbers. | A double-click or long-press selects the whole run only when digits are contiguous. |
| No spaces/dashes inside the code | HYPOTHESIS for detectors; certain for selection: "123 456" selects as two words on double-click, "123-456" as two or three. | Trade-off: grouping aids reading aloud and transcription; contiguous digits aid select/copy and detectors. Recommend contiguous in the e-mail (the field accepts both, see 5). |
| Plain-text part carries the same code on its own line | Good practice; detectors that read the text part get it. | Required by MAIL-02 already. |
| Code in the subject | Shows in notification previews and the lock screen. Android 16 redacts detected OTPs on the lock screen in some cases (VERIFIED (secondary), androidauthority/phonearena). Nothing found on e-mail subjects specifically. | Security trade-off: anyone who sees the lock screen can read the code. Mitigation: short expiry, attempt cap, single use (already present in the OTP flow). Decision belongs to the owner; recommend only for the non-privileged verification e-mail, not for the password-change OTP. |
| Preheader text containing the code | Same exposure as the subject (inbox preview). | Same trade-off. |

## 4. Input element attributes (all VERIFIED unless stated)

- `autocomplete="one-time-code"`: WHATWG token "One-time code used for verifying user identity" (https://html.spec.whatwg.org/multipage/form-control-infrastructure.html). Apple: required on the web field.
- `inputmode="numeric"`: web.dev: "Use inputmode="numeric" to change the mobile keyboard to numbers only." Preferred over `type="tel"`.
- `pattern="\d{6}"` / `[0-9]{6}`: web.dev: "\d{6} constrains the OTP to a six digit string." Note: with `maxlength=6` a pasted "123 456" is truncated by the browser before any script runs in some paths; the module therefore sanitises on `paste` and `input` and keeps `maxlength` as a backstop only (see 6).
- `enterkeyhint`: MDN: `done` = "nothing more to input and the IME will be closed", `go` = "take the user to the target of the text". Use `go` when the field submits, `done` when another step follows.
- `autocapitalize="off"`, `spellcheck="false"`, `autocorrect="off"`: avoid keyboard mangling. HYPOTHESIS that it matters for digits; harmless.
- Label: a visible `<label for>`; the error line linked with `aria-describedby`.

## 5. Accessibility

- **VERIFIED**: WCAG 2.2 SC 3.3.8 Accessible Authentication (Minimum), https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html : a service requiring manual transcription of a verification code is not compliant; the page says a six-box field that accepts a paste only into the first box is a problem. So: allow paste, allow autofill.
- **VERIFIED**: SC 4.1.3 Status Messages: status messages must be "programmatically determined through role or properties"; the Understanding page warns that live regions can be too chatty and `role="alert"`/`aria-live="assertive"` for non-urgent content is a listed failure. Use `role="status"` (polite) for "Code complete, verifying".
- SC 1.3.5 Identify Input Purpose: the fetched page does not say whether `one-time-code` is in the list (UNVERIFIED).
- Screen readers and autofill: **HYPOTHESIS**; not tested here. A single labelled input has one stable focus target; six unnamed boxes need "Digit n of 6" labels (the existing component has them).

## 6. Behaviour: paste, auto-submit, single input vs boxes

- **Paste/autofill sanitising**: strip every non-digit (spaces, dashes, NBSP U+00A0, zero-width U+200B/200D, newlines) and keep 6 digits. Pasting "123 456" or "123-456" is common (the e-mail may group). If more than 6 digits are pasted, **do not guess**: the shipped module takes the first 6 (the existing codeInput behaviour); the server rejects a wrong code and attempts are capped. Alternative (stricter) is to reject; trade-off listed in the table.
- **Auto-submit at 6 digits**: reduces taps; pitfalls: (1) double submit when `input` and `change`/autofill both fire; (2) submitting a code the user still wants to edit; (3) screen reader users lose the moment to review; (4) errors after a wrong code re-submit the same value in a loop. Mitigations implemented: fire once per distinct 6-digit value, re-arm only after the value changes or `rearm()`; visible submit button kept; polite live-region announcement before submit; no submit before 6 digits. Whether to also wait one tick for autofill to finish: HYPOTHESIS, handled by processing the final value after sanitising in the same event.
- **Single input vs six boxes**: Twilio (https://www.twilio.com/en-us/blog/developers/best-practices/best-practices-for-otp-input-forms-in-ios, VERIFIED): split boxes "add complexity regarding handling cursor movement between fields"; paste and autofill "need extra work"; a single field is simpler, with a hybrid (one real field styled as boxes) possible. WCAG note above applies. The repo's existing segmented component (`codeInput.ts`) already spreads a pasted/autofilled code across boxes and has per-box labels; replacing it is a larger UX change and is left as an experiment. `maxlength=1` per box would break autofill of the whole code into box 1, so it is not set there.
- **Clipboard "Copy" button**: for the page's own displayed codes (none in this app). The inbound direction (Gmail Copy code) is out of our control.

## 7. Recommendation table

| Item | Evidence | Effort | Risk | Decision |
|---|---|---|---|---|
| `autocomplete=one-time-code`, `inputmode=numeric`, `pattern`, `enterkeyhint`, `autocapitalize=off`, `spellcheck=false` on OTP inputs | VERIFIED (Apple, WHATWG, web.dev, MDN) | S | Low | **Implement now** (done: `enhanceOtpInput`, dashboard modal; segmented box 1 and boxes updated) |
| Sanitise paste / autofill ("123 456", "123-456", NBSP, zero-width) | VERIFIED (WCAG 3.3.8; Twilio) | S | Low | **Implement now** |
| Auto-submit at exactly 6 digits with once-only guard, visible button, polite live region | Reasoned; a11y pitfalls from WCAG 4.1.3 (VERIFIED) | S | Low-medium (double submit, handled) | **Implement now** |
| Keep `aria-describedby` error association | VERIFIED (WCAG) | S | Low | **Implement now** |
| Code contiguous digits on its own line, large monospace, plain-text part | Selection behaviour certain; detector benefit HYPOTHESIS | S | Low | **Implement now** in the e-mail templates (other agent) |
| Code in subject / preheader | Convenience certain; lock-screen exposure VERIFIED (secondary) | S | Medium (privacy) | **Experiment**: verification e-mail only, owner decides; skip for password-change OTP |
| Send from the site's own domain (Apple Mail match) | VERIFIED (secondary): forum case, unconfirmed by Apple | M (needs own domain, MAIL-01 later) | Low | **Experiment** after MAIL-01 domain move |
| `One-Time-Code` header (Apple draft) | Draft expired; no client evidence | S | Low | **Experiment** only, low expectation |
| `OTP-Token` header (Google draft) | Draft-01, no client support known | S | Low | **Skip** until a client announces support |
| Gmail schema.org markup | VERIFIED: needs registration, volume, no code type | L | Medium | **Skip** (out of scope for the PoC) |
| WebOTP API | VERIFIED: SMS-only | S | None | **Skip** (no SMS channel) |
| Replace six boxes with one input or hybrid | Twilio/WCAG VERIFIED direction | M-L | Medium (UX, e2e rework) | **Experiment** |
| Auto-submit on >6 digits pasted | Reasoned | S | Low | Decision: take first 6 (current), revisit if reports of wrong codes |
| Outlook/Yahoo specific handling | UNVERIFIED | - | - | **Skip** |

## 8. What remains unverified

- Apple Support page text on Mail (body not retrievable), and any e-mail detection rules (undocumented).
- Gmail "Copy code" from a Google source (press only); whether it needs particular wording or the DKIM-aligned sender.
- Chrome autofill for e-mail codes on stable channels; Outlook and Yahoo behaviour.
- Screen reader behaviour with autofill and the live region on real devices.
- Real-device behaviour of the new attributes on iOS Safari (WebKit headless runs cover only DOM behaviour).

## 9. Detection by mail clients: what the e-mail does and what is known (V4-06)

Owner decision, V4-06: no code in the subject or the preheader of any OTP e-mail (lock screens and notification previews), one code-free subject per purpose and language, and a body written to be as detectable as possible.

**What the e-mail now contains** (`backend/src/email/otp-message.ts`, `layout.ts`):

- Subjects: `Your TPlan sign-in / verification / recovery / password change code` and `Tu código de acceso / verificación / recuperación / cambio de contraseña de TPlan`. The preheader says to open the message ("Open this message to see your code. It expires in 10 minutes."), no digits except the expiry. This keeps the existing rule of table 7 (code in subject/preheader: experiment only) on the safe side.
- Plain-text part (first class) and HTML part both carry the sentence `Your TPlan code is 123456` / `Tu código de TPlan es 123456`, the six digits one contiguous token (no space or dash), once per message, no other number of four or more digits visible, no images. In HTML the code is a large (36 px) monospace span with `user-select: all`.
- Experimental header `OTP-Token: "123456"; origin="https://<public origin>"` (draft-goto-otp-token-01, see 1.2), once, top level, only when the first `ALLOWED_ORIGINS` entry is a canonical https origin, switch `OTP_TOKEN_HEADER=0` to turn it off (default on). No mail client reads it today; it is future-proofing and costs one header line. It reverses the "do not build on it yet" advice of 1.2 on the owner's instruction, kept deliberately tiny.

**Known**

| Fact | Status |
|---|---|
| Apple documents domain-bound codes for SMS only (`@example.com #123456`) and `autocomplete=one-time-code` for inputs | VERIFIED (1.1) |
| Apple ships Mail codes in Safari AutoFill since iOS 17 / macOS Sonoma, with no published rules for e-mail | VERIFIED (secondary) (1.1) |
| Apple e-mail detection reportedly needs the sending domain to match the site domain; a mismatch (and a subdomain) failed in forum reports | VERIFIED (forum reports), HYPOTHESIS as a rule (1.1) |
| Gmail "Copy code" is a heuristic, unspecified, inconsistent, in the Android and iOS apps, not Gmail web | VERIFIED (secondary) (1.a) |
| `OTP-Token` is an individual draft; it does not mention any mail client implementing it | VERIFIED (1.2) |

**Consequence for this deployment:** the mail is sent from a Gmail address (`MAIL_FROM` = the SMTP account) while the site is on a `ts.net` domain, so the domains never match and **Apple's autofill may never trigger**, whatever the body looks like. The fix is an owned domain used for both the site and the sender, with SPF and DKIM (and DMARC) set up for it; that is also what Gmail's own markup programme asks (1.3). Until then, copy and paste stays the reliable path (the code is large and selectable).

**Manual test checklist for the owner** (nothing here has been run on a real device; mark each result in the V4-06 note):

1. iPhone (iOS 17 or later), Mail app: request a sign-up verification code in Safari on the same phone. Open the e-mail: is the code offered above the keyboard (QuickType) in the Safari field, within 15 seconds? Does the code show on the lock screen or in the notification preview (it must not)? Repeat with the e-mail in the Spanish and in the English UI.
2. iPhone, Safari with the Gmail app as the only mail account: does autofill still offer the code?
3. Gmail app on Android: open the e-mail. Is a "Copy code" button shown on the card or in the list preview? Does the notification show the code (it must not)?
4. Gmail app on iOS: same two questions.
5. Gmail web and a desktop client: the sentence and the code are readable and selectable with a double click, in light and dark mode.
6. Receive one mail and open "Show original": exactly one `OTP-Token: "<code>"; origin="https://..."` line, and the From name reads TPlan.
7. Repeat 1 and 3 once with a test sender on a domain the owner controls (matching the site, with SPF and DKIM) to see whether Apple's autofill needs it.


## 10. Correction (2026-12-07)
V4-06 put the sentence "Your TPlan code is" inside the code box. On production Gmail showed no "Copy code" button anyway, and the words got in the way of copying. The HTML part now shows a lead line and a box with the six digits only; the plain-text part keeps the sentence on one line. Rule: `docs/practices/see-it-before-shipping.md`.

## 11. Evidence from Gmail and decision (2026-12-07)
The owner showed a Stripe Express e-mail for which Gmail draws a "Copy code" card above the message. Its structure (full .eml read):
- subject: `116-223 is your Stripe Express code for CSFloat Inc.` (the code leads the subject);
- plain text: a title line, one sentence, then the code **alone on its own line**, then the warning;
- HTML: the code alone in its own element, a short lead line above it, nothing else with it;
- preheader without the code; sender verified (DKIM, SPF, DMARC p=REJECT, BIMI, the blue check).
Our mail after V4-06 had no code in the subject and the code inside a sentence: Gmail drew no card. Before V4-06 it looked like Stripe's (code leading the subject, code alone in the body).

Decision (supersedes the V4-06 and section 9 rule "no code in subjects"): the subject leads with the code (`123456 is your TPlan code`), the code is alone on its own line in the text and alone in its box in the HTML, the preheader does not repeat it. The exposure (lock screen) is accepted: the code lives 10 minutes, works once and only helps with the account being signed in to, the same trade every major sender makes for the one-tap copy.
Not guaranteed: Gmail does not document the trigger and the sender here is a plain Gmail SMTP account without BIMI or a verified mark. If the card still does not appear, the next suspect is sender reputation, not the markup. The `OTP-Token` header stays experimental.
