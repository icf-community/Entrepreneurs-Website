import type { ReactNode } from "react";
import AppShell from "@/components/app/AppShell";
import SubmittedBanner from "@/components/SubmittedBanner";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { PageHead } from "@/components/ui/PageHead";
import { Icon } from "@/design-system/icons/Icon";
import { Page } from "@/components/ui/Page";

// The chrome shared by /opportunities, /events and /vcs: nav, main
// landmark, the masthead (heading + count), and the
// "post one" CTA.
// It was written out three times, and had already drifted — /vcs used a
// different heading wrapper from the other two.
//
// Deliberately not generalised past these three. /community and
// /my-bookmarks look similar but differ in ways that would turn this into
// a component with a prop per page.
//
// The masthead is PageHead: the heading is the page's one h1 (the rail already
// names the section, so there is no context line), the count is the lede and the
// CTA is the page's one lit action. The column and the side margin are the system's (--gutter,
// --content-max); FilteredListLoadingSkeleton draws the same ones.
export default function ListingPageShell({
  active, isAdmin, name, justSubmitted, submittedKind,
  title, info, summary, cta, actions, children,
}: {
  active: "opportunities" | "events" | "vcs";
  isAdmin: boolean;
  /** The member's name, for the rail's identity chip (every other page shows it, so these must too). */
  name?: string;
  justSubmitted: boolean;
  /** Noun for the post-submission banner, e.g. "opportunity". */
  submittedKind: string;
  title: string;
  /** What the page is, behind an info button after the title (PageHead info): the title is the rail's word for it. */
  info?: ReactNode;
  /** One line under the heading: the item count, where the page's filter row does not already give it. May be a suspended
   *  node when the count depends on the data being streamed in. PageHead sets a
   *  node that is not a plain string in a div, not a p: while the count streams
   *  in it is a block skeleton, and a div inside a p is re-parented by the
   *  browser. React then finds different HTML from the server's, throws
   *  hydration error #418 and re-renders the whole page on the client
   *  (D1: LCP 0.9 s → 3.7 s on a mid-range phone). */
  summary?: ReactNode;
  /** A trailing "→" in the label is drawn as an icon; the character stays as
   *  visually hidden text, so the link's accessible name is unchanged.
   *  `ghost` steps the button down from the lit cream one, for a page that has
   *  something else to do first (the status question on /opportunities): a view has
   *  one cream action, and then it is that one. */
  cta: { href: string; label: string; ghost?: boolean };
  /** Extra links beside the CTA (only /opportunities has any). */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const label = cta.label.replace(/\s*→$/, "");
  const arrow = label !== cta.label;

  return (
    <AppShell active={active} name={name} isAdmin={isAdmin}>
      <Page>
        {justSubmitted && <SubmittedBanner kind={submittedKind} />}
        <PageHead
          className="mb-8"
          title={title}
          info={info}
          lede={summary}
          actions={
            <>
              {actions}
              <ButtonLink href={cta.href} variant={cta.ghost ? "ghost" : "primary"} size="md" lit={!cta.ghost}>
                {label}
                {arrow && (
                  <>
                    <span className="sr-only"> →</span>
                    <Icon name="arrow-right" size={18} />
                  </>
                )}
              </ButtonLink>
            </>
          }
        />
        {children}
      </Page>
    </AppShell>
  );
}
