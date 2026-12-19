import type { Metadata } from "next";
import { connection } from "next/server";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Icon } from "@/design-system/icons/Icon";
import { PublicHeader } from "@/app/login/PublicHeader";
import { PublicFooter } from "@/components/PublicFooter";
import { Page } from "@/components/ui/Page";
import WaitlistClient from "./WaitlistClient";

export const metadata: Metadata = {
  title: "Join the waiting list",
  description: "Foundry, the founder community for Imperial College London, opens to everyone soon. Join the waiting list to hear the day it does.",
};

// Public: the landing page's "Join" buttons lead here until Foundry opens to
// everyone. It takes input, so like /contact it stays OFF csp.ts's
// STATIC_CSP_ROUTES and keeps the strict nonce policy. connection() makes
// that hold: the page reads no cookie or header of its own, so without it
// Next would prerender it, and a prerendered page under the nonce policy
// paints but never runs its scripts.
export default async function WaitlistPage() {
  await connection();

  // No background of its own: the atmosphere is the night behind every page.
  return (
    <div className="flex min-h-svh flex-col">
      <PublicHeader>
        <ButtonLink href="/" variant="quiet" size="sm" leading={<Icon name="arrow-left" size={16} />}>
          <span className="sr-only">← </span>Back to home
        </ButtonLink>
      </PublicHeader>
      <main id="main-content" tabIndex={-1} className="flex-1">
        <Page>
          <WaitlistClient />
        </Page>
      </main>
      {/* The form takes a name and an email, so the policy that says what becomes of them is one link away. */}
      <PublicFooter />
    </div>
  );
}
