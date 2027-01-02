# Foundry AI launch

Board: [#141](https://github.com/icf-community/Entrepreneurs-Website/issues/141)

## What it is

Members describe what they want in plain words and get ranked matches with reasons. There are three modes: finding opportunities, building a network, and finding candidates (only for someone who posted a job). All three are built and tested, and **switched off**.

## How it works

1. `/foundry-ai` sends the request, and the database checks the limits before accepting it.
2. The AI executor on Azure picks it up from a queue. Nothing on the internet can call it.
3. It refuses requests it shouldn't answer, works out what was asked, finds up to 200 possible matches, and has a model assess them.
4. Ordinary code turns those assessments into scores, so the same evidence always gives the same score.
5. The page gets a signal as each stage finishes, and checks for itself if that signal can't connect. Results are kept for seven days.

Decisions worth keeping:

- **Every member chooses whether AI may use their profile**, and turning it off hides them straight away.
- **Spending has hard limits** per member, per day and per month, held in the database.
- **Jobs an admin posts never unlock candidate search.** Otherwise any admin could search the whole membership.

## Where it lives

- Page: `frontend/src/app/foundry-ai/`. Switches and limits: `/admin/ai`
- Executor: `server/app/ai/`. Its tests against fixed cases: `server/evals/`
- Database: the `ai_private` schema, from `supabase/migrations/20261006000001_ai_foundations.sql` onwards
- Deploy: `.github/workflows/deploy-ai.yml`, started by hand
- What was built, how it was tested and what is missing: [ai-build.md](../ai-build.md)
- Running it day to day: [ai-operations.md](../ops/ai-operations.md)
- The steps before switching on: [owner-decisions.md](../owner-decisions.md), 13 to 23

## Watch out for

- **No mode goes on before the sign-offs** (#155). Agents must never fill in a name, date or signature.
- `AI-plan.md` is the original plan. Where it disagrees with `ai-build.md`, the build record is right.
- **Keep what members type out of logs, analytics and error reports.** Only counts and fixed labels are recorded.
- **The executor refuses to start with a paid model whose price isn't confirmed** in the database. Changing model means confirming its price first.

## How to check it

- `python -m pytest` in `server/`
- `python -m evals run` in `server/`: fixed cases with a stand-in model, at no cost
- `supabase/tests/ai_smoke.sql` against a local database
- `frontend/e2e/ai.spec.ts`
