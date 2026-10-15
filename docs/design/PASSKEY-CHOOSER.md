# Passkey chooser: asking for the passkey used last

Owner request (2026-10-15, translated): "If I have several passkeys on one device, at login it
should not let me pick which one to use (Google, iCloud, etc.); it should always use the last
one. I do not know if anything can be done." Requirement: PASSKEY-LAST-01.

Short answer: a relying party cannot choose or hide a passkey provider, but it can **name one
credential**. The login page now remembers the id of the passkey used last in this browser and
asks for exactly that one (`allowCredentials` with one entry). If that fails it asks once more
the old way (the browser's own list), so nobody is stuck. What the browser then does with the
request is the platform's decision and was only observed in Chromium's virtual authenticator.

Labels: **Verified** = observed here (Keycloak 26.6.1 on localhost, Chromium with the CDP
virtual authenticator, or the repo's own code). **Documented** = stated by a vendor or spec page
I read, not observed. **Unverified** = no source found or not testable here (no real devices).

## What was built

- `login/resources/js/passkey-last.js` (pure, unit tested): `jp.passkey.last.<realm>` in
  `localStorage` on the Keycloak origin = `{"v":1,"t":<ms>,"id":"<credential id>","tr":["internal",...]}`.
  Lifetime 180 days from the last use, versioned, invalid or extended entries are dropped, every
  storage call in try/catch (private mode, blocked data: nothing remembered, nothing breaks).
- Written where the existing marker is written (`passkey-first.js`): a posted passkey assertion
  (`credentialId` of the `#webauth` form, so also the username-first credential step) and a posted
  enrolment (`publicKeyCredentialId` and `transports` of the `#register` form). Latest wins.
- Used by the page's own prompts (automatic prompt, "Continue with passkey", "Sign in with a
  passkey"): `allowCredentials: [{type, id, transports?}]`. Never for the autofill (conditional)
  request, which is the browser's own chooser and stays complete.
- Failure of a request that carried `allowCredentials` (cancel, timeout or credential absent are
  one `NotAllowedError`, browsers do not tell them apart): no automatic second prompt (it would
  re-open the sheet on a user who just cancelled). The panel says so (`jpPasskeyLastFailed`) and
  keeps the form; the next "Continue with passkey" is the plain discoverable request. One try
  with the remembered id per page load, never a loop.
- An answer obtained with `allowCredentials` but without a user handle is not posted (Keycloak's
  username page identifies the user by the handle; CTAP lets an authenticator omit it when one
  credential is allowed). The id is forgotten and the page asks once more for any passkey.
- Cleared: "Use another account" followed by that account's sign-in (same rule as the marker),
  an error page after a posted answer (same rule as the marker), expiry, and site data. There is
  no UI to clear it: it is per browser and device, holds no personal data, and clearing site
  data for the Keycloak host removes it.
- Username-first (user already known): Keycloak's own `webauthn-authenticate` page sends the
  user's `allowCredentials` and is not touched. This code runs only on the username page
  (`#jp-passkey`), so the two never stack. A sign-in at that credential step also updates the
  remembered id.
- Privacy: the old design (`PASSKEY-FIRST-LOGIN.md`) kept the credential id out of storage. This
  changes that, on purpose and narrowly: the credential id is opaque random bytes, the server
  already hands it to this browser in username-first sign-in, it identifies no person, and it is
  stored under its own key (the marker is unchanged and still id-less). Someone with script access
  to the Keycloak origin could read it; they could equally read the marker, and the id alone
  signs nobody in (the assertion needs the private key and user verification). Tests: the marker
  module still knows nothing of ids, the new module knows nothing of users, and the storage audit
  (`idp-passkey-first.spec.ts` (g)) allows the credential id only under the new key.

## Findings

### (a) allowCredentials with the last id

| Claim | Status | Source |
|---|---|---|
| Empty or absent `allowCredentials` means any (discoverable) credential is acceptable, which is the account chooser | Documented | [MDN PublicKeyCredentialRequestOptions](https://developer.mozilla.org/en-US/docs/Web/API/PublicKeyCredentialRequestOptions); [web.dev discoverable credentials](https://web.dev/articles/webauthn-discoverable-credentials) |
| If `allowCredentials` is not empty the client must fail when none of the listed credentials can be used | Documented | [WebAuthn L3 section 5.5](https://www.w3.org/TR/webauthn-3/) |
| Chromium virtual authenticator: request with one id that the device holds signs in without a username, and Keycloak 26.6.1 accepts it (the user handle comes back) | **Verified** | `e2e/idp-passkey-last.spec.ts` test 1 |
| Chromium virtual authenticator: id not held by the device rejects at once with `NotAllowedError`; the page shows the message, stays on Keycloak, then one discoverable request signs in | **Verified** | same spec, tests 2 and 3 |
| Real Chrome/Safari/Firefox go straight to the named passkey and skip the chooser | **Unverified.** No vendor page states it. Reasoning only: a one-entry list leaves nothing to choose from. One W3C list thread floats showing "the intersection of the allow list and what the device holds" as a proposal, not shipped behaviour | [W3C thread](https://lists.w3.org/Archives/Public/public-webauthn/2023Dec/0018.html) |
| When the listed credential is not on the device, real browsers may show a "use another device" / QR sheet instead of failing | Documented by a third party (Authsignal), not by a browser vendor. This is why the failure path is a visible panel and the retry is the plain list | [Authsignal best practices](https://docs.authsignal.com/authentication-methods/passkey/best-practices-web.md) |
| `NotAllowedError` covers cancel, timeout and "not found" alike | Documented (browsers hide which, deliberately); the existing `classifyCredentialError` already treats it so | repo |

What `allowCredentials` can not do: if the id points at the Google passkey and the user wants the
iCloud one, the request does not show it; the user needs the fallback ("Continue with passkey"
after a cancel). That is the price of "always use the last one".

### (b) WebAuthn Level 3 `hints`

- `hints: ["client-device" | "security-key" | "hybrid"]`, ordered by preference, advisory only,
  may be ignored, and win over `transports` when they contradict (Documented, MDN above).
- Support: Chrome shipped hints with 128/129 (Chrome's blog is titled for 129; one third party
  says 128); Chrome keeps honouring `authenticatorAttachment`; the Windows Hello UI ignores hints
  (Documented, [Chrome blog](https://developer.chrome.com/blog/passkeys-updates-chrome-129),
  [Corbado](https://www.corbado.com/blog/webauthn-public-key-credential-hints),
  [passkeys.dev](https://passkeys.dev/docs/advanced/client-hints/)). Safari and Firefox: one
  source says "planned"/no timeline (Unverified).
- Effect on this request: `client-device` asks the browser to lead with authenticators on the
  same device versus phone QR or security keys. Google Password Manager and iCloud Keychain are
  both "client device" providers, so it does **not** reduce the list the owner complains about.
  **Not added**: no benefit for this request, extra behaviour to test on devices that cannot be
  tested here.

### (c) Signal API

- `PublicKeyCredential.signalUnknownCredential({rpId, credentialId})`,
  `signalAllAcceptedCredentials({rpId, userId, allAcceptedCredentialIds})`,
  `signalCurrentUserDetails({rpId, userId, name, displayName})`. The provider decides what to
  do (Google Password Manager hides or restores; extension providers decide for themselves).
  Chrome and Edge 132; Firefox no; Safari 26 is listed but WebKit bugs 278339 and 298951 report
  the call not resolving (Documented, [Chrome docs](https://developer.chrome.com/docs/identity/webauthn-signal-api),
  [WebKit 298951](https://bugs.webkit.org/show_bug.cgi?id=298951)). Not testable here.
- This is the only standard way for a relying party to make stale passkeys disappear from the
  chooser, so it is the real answer to "old duplicates keep showing up". Limits: hiding is not
  deleting, an incomplete list hides valid passkeys, an empty list can hide all of them.
- Can Keycloak 26.6.1 drive it from the theme? Partly. The registration page's model holds
  `userid` and `excludeCredentialIds` (the user's current passkey ids), but that list is empty
  while "avoid same authenticator registration" is off (see (d)), and the sign-in pages have the
  user's id only after the answer. Account API credential ids are Keycloak's own ids, not WebAuthn
  credential ids (Unverified: not checked against the real Account API). So a correct
  `allAcceptedCredentialIds` is not available to the theme today.
- **Not implemented.** A wrong call hides a valid passkey, and `signalUnknownCredential` after an
  error page would act on a failure that may be transient. A safe version needs the server to
  supply the full id list (a small backend or a Keycloak provider), plus real-device testing.

### (d) Registration side

- `authenticator_attachment = "platform"` (Terraform, already set) keeps security keys and phone
  QR out of enrolment. Google Password Manager and iCloud Keychain are both platform
  authenticators, so it does not choose between them. Unchanged.
- `excludeCredentials` is fed from Keycloak's "avoid same authenticator registration"
  (`avoid_same_authenticator_register`, off today; `PASSKEY-FIRST-LOGIN.md`). Turned on, a second
  registration on a provider that already holds one of the user's passkeys fails with
  `InvalidStateError` (the theme already words that error). It cannot stop a second passkey in a
  **different** provider: that provider does not hold the excluded id. Verified here that one
  virtual authenticator replaces a resident passkey of the same user and site on a second
  registration, so same-provider duplicates already collapse on the device and leave only a stale
  server record. Not changed: a realm change with a modest benefit, to be decided separately.
- The relying party id is never touched (it would invalidate every passkey).

### (e) Profile page

`frontend/src/modules/passkeyList.ts` lists the passkeys with their label (device and local
minute, see `passkey-label.js`) and creation date and can delete each. That is the cleanup tool
today: delete the labels that belong to browsers/devices no longer used. It removes the server
record only; the copy in the provider stays in its chooser until a Signal call (c) reaches that
provider. Nothing was changed there.

## What can not be done

- Force or hide a passkey provider from a web page: not in the spec, no vendor API.
- Make Safari, Windows Hello or Android show one account instead of a list: they own that UI.
- Delete a passkey from the user's provider: only the Signal API, only Chrome/Edge today, and the
  provider may ignore it.
- Know whether `allowCredentials` skipped the chooser on a real phone: needs real devices.

## Options not taken

- `hints: ["client-device"]`: see (b).
- Automatic second prompt without `allowCredentials` after a failure: cannot tell cancel from
  absent; would re-open the sheet on a user who cancelled.
- Remembering a list of ids or an id per username: more data, more cases, no benefit for "always
  the last".
- A cookie instead of `localStorage`: same reasons as the marker (never sent to the server).
- Terraform changes: none.
- Signal API from the theme and a profile-page clean-up button wired to it: needs the full id
  list from the server first.

## Tests

- `idp-passkey-first-unit.spec.ts` (+13): key, id and transport validation, remember/forget,
  latest wins, transports kept on re-sign-in, expiry and clock skew, corrupt or extended entries,
  throwing storage, the request shape, the missing-user-handle test.
- `idp-passkey-first-static.spec.ts` (+2 and the new file in the script checks): no user data in
  the module, where the id is written and forgotten, never for autofill.
- `idp-passkey-last.spec.ts` (live Keycloak, Chromium, 5): enrolling remembers the id and the
  newest wins; the next sign-in sends `allowCredentials` with exactly that id and Keycloak
  accepts it; missing credential falls back once and signs in; a cancel leaves the page and keeps
  the id; no user handle retries once; "Use another account" clears it. Registered in
  `keycloak-flow.yml` (idp-flow step) and `frontend/tests/workflows.test.ts`.
- `idp-passkey-first.spec.ts` (g) updated for the new key.
- Not covered: Firefox (CDP virtual authenticator is Chromium-only, fixme), WebKit, any real
  device, two providers (a virtual authenticator cannot hold two passkeys of one user and site).
