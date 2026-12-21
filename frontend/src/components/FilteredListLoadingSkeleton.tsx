import AppShell from "@/components/app/AppShell";
import type { NavKey } from "@/components/app/Sidebar";
import { FilterBarSkeleton, CardGridSkeleton, RowListSkeleton, PageHeaderSkeleton } from "@/components/ui/Skeleton";
import { Page } from "@/components/ui/Page";

// Shared by every loading.tsx whose route is a title + filter bar + a grid
// or row list of cards (calendar, events, vcs, members, my-activity,
// opportunities, my-submissions, my-bookmarks) — see any one of those
// files for why a loading.tsx exists at all and why AppShell is rendered
// here too.
//
// The opening is PageHeaderSkeleton (the same rule, title and count line
// PageHead draws), so the page does not jump when the real one streams in. The
// container classes below are the system's rhythm (--gutter at the sides,
// --content-max for the column) that the list pages use; if the pages change
// theirs, change them here too.
export function FilteredListLoadingSkeleton({
  active,
  body = "rows",
  lede = false,
}: {
  active: NavKey;
  /** Which skeleton the real page below fills with: a card grid or a row list. */
  body?: "cards" | "rows";
  /** The page's head has a count line under its title (a page whose filter row does not count for it). */
  lede?: boolean;
}) {
  return (
    <AppShell active={active}>
      <Page>
        <PageHeaderSkeleton lede={lede} />
        <FilterBarSkeleton />
        <div className="mt-8">
          {body === "cards" ? <CardGridSkeleton /> : <RowListSkeleton />}
        </div>
      </Page>
    </AppShell>
  );
}
