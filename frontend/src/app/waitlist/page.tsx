import type { Metadata } from "next";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createServiceClient } from "@/lib/supabase/service";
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

// Postgres "undefined table", PostgREST "table not in the schema cache".
const MISSING = ["42P01", "PGRST205"];
// Once this instance has seen the table it stops asking: tables do not go away.
let tableSeen = false;

async function tableMissing(): Promise<boolean> {
  if (tableSeen) return false;
  try {
    const { error } = await createServiceClient().from("waitlist").select("id").limit(1); // not a HEAD request: that carries no error code
    if (error) return MISSING.includes(error.code);
    tableSeen = true;
    return false;
  } catch {
    // No service key, or no database: render the page rather than take it down. The join itself reports its own failure.
    return false;
  }
}

// Public: the landing page's "Join" buttons lead here until Foundry opens to
// everyone. It takes input, so like /contact it stays OFF csp.ts's
// STATIC_CSP_ROUTES and keeps the strict nonce policy. connection() makes
// that hold: the page reads no cookie or header of its own, so without it
// Next would prerender it, and a prerendered page under the nonce policy
// paints but never runs its scripts.
export default async function WaitlistPage() {
  await connection();

  // The frontend deploys on merge but migrations go out by hand, so the
  // table can lag the page. Until it exists, send visitors to sign-up (what
  // the Join buttons did before) rather than show a form that cannot save.
  // Only a missing table counts; any other error renders the page.
  if (await tableMissing()) redirect("/login");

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
