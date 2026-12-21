import { posterName } from "@/lib/data/profiles";
import EventForm from "@/app/events/new/EventForm";
import { requireAdminPage } from "@/lib/auth/guard";
import { PageHead } from "@/components/ui/PageHead";
import { Trail } from "@/components/ui/Trail";
import { Page } from "@/components/ui/Page";

export default async function AdminNewEventPage() {
  const { supabase, user } = await requireAdminPage();

  const poster = await posterName(supabase, user.id);

  return (
    <Page width="page" as="main">
      <PageHead
        className="mb-8"
        context={<Trail href="/admin/events" label="Pending events" />}
        title="New event"
        lede="Skips the approval queue — published immediately."
      />

      <EventForm
        signupEmail={user.email ?? ""}
        defaultOrganiser={poster?.displayName ?? ""}
        mode="admin"
      />
    </Page>
  );
}
