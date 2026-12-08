# 04 Collaboration walkthrough (owner shares, invitee answers)

Method: `docs/practices/new-user-walkthrough.md`. Built the app (`CSP_ALLOW_MISSING_ORIGINS=true`), served it with `vite preview`, drove the share step (`trip-edit.html?tripId=1#share`) and the dashboard "Shared with me" with the e2e mocks (Keycloak and API mocked, `SKIP_REAL_AUTH=1`) in headless Chromium at 390x844 and 1280, EN and ES. Looked at the owner and invitee pictures before and after.

## Findings

| # | Screen | What a new person sees | Cost | Change (done unless noted) |
|---|---|---|---|---|
| 1 | Owner, share step | Checklist, then the public-link card with Revoke, and only then "People on this trip" | Inviting, the common way to share, is below two screens of link settings | People card first; link card next; checklist (about publishing the link) last |
| 2 | Owner, people panel | The invite form sits under the member list, as three stacked rows (e-mail label, Role label, Send) | With members the form is off screen; two labels for two obvious fields | Form on top, one row on desktop (e-mail, role, Invite), stacked on a phone; role explained once under it; field names kept as accessible names |
| 3 | Owner, people panel | Intro "Invite someone who already has an account" while the confirmation says the invitation waits for people without one | Two sentences that disagree | Intro is only "Anything a person can see, they can copy."; the confirmation text is unchanged |
| 4 | Owner, member rows | Remove (red box), Offer ownership (box) and Resend are equal-weight buttons on every row | Destructive and rare actions shout as loud as the role | Remove, Offer ownership and Withdraw are quiet links (44 px); Resend stays a button, it only shows when expired |
| 5 | Owner, tags | "Pending: has not accepted yet" next to "Valid until ..." | Same fact twice | Tags say "Pending" / "Expired"; the date line stays |
| 6 | Invitee, invitation | Accept, Decline and "Decline and block NAME" as three equal buttons | Block is as prominent as Accept | Block is a quiet link on its own line |
| 7 | Invitee, settings | Two long help paragraphs (block everyone, e-mails) | Reading before first use | One short line each; behaviour unchanged |
| 8 | Invitee, empty state under the section | "New trip" button duplicated by the header button | Two buttons, one action | Not done: dashboard markup is owned by another package |
| 9 | Invitee | Invitation settings only appear after a first invitation | Cannot block in advance | Not done: server-side design limit (COLLABORATION.md 13.7) |

No capability removed; API shapes, the neutral 202 and element ids are untouched.
