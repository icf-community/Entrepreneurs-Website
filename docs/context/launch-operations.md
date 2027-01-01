# Launch operations

Board: [#142](https://github.com/icf-community/Entrepreneurs-Website/issues/142)

## What it is

Everything that keeps the app running and recoverable but isn't a feature: alerts, secrets, backups, email limits, sign-in checks and sign-offs. Most of it happens in dashboards, not in code. The task board and its rules live here too.

## How it works

- **Errors** go to Sentry from the site, the gateway, the worker and the AI executor.
- **Health:** a job calls `/api/cron/health` every 10 minutes to look for stuck queues, failed jobs and missing settings. Each failure becomes its own Sentry issue. `/api/health` is the simple one for an outside monitor.
- **Email** goes through Resend, including Supabase's sign-in codes, so the two share one allowance.
- **Backups:** Supabase makes them daily. `scripts/db-backup.sh` makes an extra copy by hand.
- **Deploys:** merging to `main` puts the site live. Database migrations are run separately, by hand.

**The task board** is issue #137. `scripts/board.mjs` reads and updates it, `board-check.yml` checks each pull request, and `board-merged.yml` replies on the task after a merge. It uses GitHub's REST API only, because Claude's cloud sessions refuse the other one (GraphQL).

## Where it lives

- Alerts and health checks: [observability.md](../observability.md)
- Changing secrets: [secret-rotation.md](../ops/secret-rotation.md)
- Steps in paid dashboards: [after-supabase-pro.md](../../after-supabase-pro.md) and [owner-decisions.md](../owner-decisions.md)
- Sign-offs: the register in [docs/compliance](../compliance/README.md)
- The board: [AGENTS.md](../../AGENTS.md), `scripts/board.mjs`, `.github/workflows/board-*.yml`, `.github/ISSUE_TEMPLATE/`

## Watch out for

- **The dashboard steps may already be done.** Nothing in the repo proves a dashboard setting, so look before repeating one.
- **`frontend/.env.local` points at production.** Never load it for tests or scripts.
- **Delete members at `/admin/members`, not in the Supabase dashboard.** The dashboard refuses anyone who has posted a listing, and doesn't say why.
- Point uptime monitors at `/api/health`, not the home page. The home page still loads when the database is down.
- The `Task board` check is required on `main`. If you rename that job, change the `main-protection` ruleset too, or nothing can merge.
- **Sign-in settings live in two places:** the Supabase dashboard and `supabase/config.toml`. Only the second is in git. If something works locally and fails live, compare them first.
- After launch, never load-test the live site.
- Parked until after launch: moving the database from Supabase to Azure.

## How to check it

- `node scripts/prod-smoke.mjs`: a read-only check of the live site
- `node --test scripts/board.test.mjs`: the board's rules
- `scripts/db-restore-rehearsal.sh <backup folder>`: loads a backup into a local database
