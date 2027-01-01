# Waiting list

Board: [#138](https://github.com/icf-community/Entrepreneurs-Website/issues/138)

## What it is

Until Foundry opens to everyone, the two Join buttons on the landing page lead to `/waitlist`. People leave their name, their Imperial email and their consent to one email when Foundry opens. Joining doesn't create an account; each person signs up themselves later.

## How it works

1. The form and the server check the same rules, in `lib/validation/waitlist.ts`.
2. `joinWaitlist` checks the captcha, then the rate limit (300 joins per address per 10 minutes, because campus Wi-Fi shares one address). If the limiter is down, joining is refused rather than left open.
3. It calls `waitlist_join()` in the database as `service_role`. Nobody else may run that function, so the public key can't be used to skip the captcha.
4. Admins see the total, the newest people and a CSV download at `/admin/waitlist`.

Decisions worth keeping:

- **A second join gets the same answer as the first**, so the form never reveals whether an address is already on the list.
- **The person's place in the list stays on the server.** The function returns it, and the page never shows it.
- **The exact consent sentence is stored with each person**, as the record of what they agreed to.

## Where it lives

- Page and action: `frontend/src/app/waitlist/`
- The nameplate that fills as you type: `frontend/src/components/waitlist/CastPlate.tsx`, explained in [the design notes](../design-system/waitlist.md)
- Admin: `frontend/src/app/admin/waitlist/`
- Join buttons: the two `cta` entries in `frontend/src/lib/landing/content.ts`
- Table, rules and function: `supabase/migrations/20261219000001_waitlist.sql`
- Promises we made: sections 2d and 3, and the retention list, in `frontend/src/app/privacy/page.tsx`

## Watch out for

- **Admins can only read the list.** There is no way to remove someone in the app yet (#143), though the privacy policy promises it.
- **The list has to be deleted after the launch email** (#145), including exported copies.
- `/waitlist` sends visitors to `/login` if the table is missing. That covers the gap between a deploy and its migration.
- Keep `/waitlist` out of `STATIC_CSP_ROUTES`. It takes input, so it needs the strict policy.

## How to check it

- `pnpm test waitlist` in `frontend/`
- `supabase/tests/waitlist.sql` against a local database: who can join, read and write
- `frontend/e2e/public.spec.ts`: a full join, starting from the landing page
