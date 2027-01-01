# Event personalisation

Board: [#140](https://github.com/icf-community/Entrepreneurs-Website/issues/140)

## What it is

The aim is for each member to see the events most likely to suit them first, based on events they have gone to before. **Nothing is built yet.** Everyone sees upcoming events in date order.

## How it works today

- `/events` loads every approved, upcoming event through `list_approved_events()`, and the browser filters them.
- That result sits in one cache shared by all members. Anything personal is added afterwards, outside the cache. `listApprovedEvents` already does this for a poster's own contact email, and suggestions should follow the same pattern.
- Signing up for an event happens on Luma, so we don't know who attended.

What we already know about a member:

| Signal | Where | Can we use it? |
|---|---|---|
| Marked "going" | `user_listing_actions` | The clearest one: they did it on purpose |
| Opened or clicked a listing | `listing_events` | Not yet. The privacy policy says we record this to see how much interest a listing gets |
| Sectors on their profile | `profile_sectors` | Possibly, for members with no history |

What to use is the first decision to make (#150).

## Where it lives

- Page: `frontend/src/app/events/`
- Loading and caching: `frontend/src/lib/data/events.ts`
- "Going" marks: `frontend/src/components/MarkActionPill.tsx` and `frontend/src/lib/data/activity.ts`
- The lists members choose sectors and skills from: `frontend/src/lib/data/taxonomy.ts`
- Table: `events`, from `supabase/migrations/20260528000015_events.sql`

## Watch out for

- **Events don't say what they are about** (#151). There are no topics, sectors or tags to match on.
- **Never cache a personal result under the shared `events` key.** One member would see another's suggestions.
- **The history is there.** A past event becomes `expired` and keeps its "going" marks. `list_approved_events()` leaves it out, so learning from past events needs its own query. Deleting an event deletes its marks.
- Edits to an approved event wait in a review queue (`listing_edits`). A new field has to be added there too, or edits will lose it.
- When you change a database function, copy its newest version. Changing its arguments creates a second copy beside the old one.

## How to check it

- `pnpm test events` in `frontend/`
- The event paths in `frontend/e2e/workflow.spec.ts`
