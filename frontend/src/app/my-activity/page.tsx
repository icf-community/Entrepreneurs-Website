import type { Metadata } from "next";
import AppShell from "@/components/app/AppShell";
import { PageHead } from "@/components/ui/PageHead";
import { requireApprovedUser } from "@/lib/auth/guard";
import { myActivity } from "@/lib/data/activity";
import MyActivityClient from "./MyActivityClient";
import { Page } from "@/components/ui/Page";

export const metadata: Metadata = { title: "My activity" };

export default async function MyActivityPage() {
  const { supabase, isAdmin, displayName } = await requireApprovedUser();

  const items = await myActivity(supabase);

  return (
    <AppShell active="activity" name={displayName} isAdmin={isAdmin}>
      <Page width="page">
        <PageHead
          title="My activity"
          className="mb-8"
          infoLabel="How this list works"
          info={
            <>
              Every opportunity and VC/grant you&apos;ve marked as applied, plus every event you&apos;re going to. We take your word for
              it — there&apos;s no verification against the apply or RSVP site. Use the toggle to unmark.
            </>
          }
        />
        <MyActivityClient items={items} />
      </Page>
    </AppShell>
  );
}
