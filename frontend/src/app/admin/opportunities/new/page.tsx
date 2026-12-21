import { listTaxonomy } from "@/lib/data/taxonomy";
import OpportunityForm from "@/app/opportunities/new/OpportunityForm";
import { requireAdminPage } from "@/lib/auth/guard";
import { PageHead } from "@/components/ui/PageHead";
import { Trail } from "@/components/ui/Trail";
import { Page } from "@/components/ui/Page";

export default async function AdminNewOpportunityPage() {
  const { supabase, user } = await requireAdminPage();

  const { skills, sectors } = await listTaxonomy(supabase);

  return (
    <Page width="page" as="main">
      <PageHead
        className="mb-8"
        context={<Trail href="/admin/opportunities" label="Pending opportunities" />}
        title="New opportunity"
        lede="Skips the approval queue — published immediately."
      />

      <OpportunityForm
        signupEmail={user.email ?? ""}
        skills={skills}
        sectors={sectors}
        mode="admin"
      />
    </Page>
  );
}
