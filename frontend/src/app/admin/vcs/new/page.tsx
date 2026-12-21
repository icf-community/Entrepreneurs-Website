import VcForm from "@/app/vcs/new/VcForm";
import { requireAdminPage } from "@/lib/auth/guard";
import { PageHead } from "@/components/ui/PageHead";
import { Trail } from "@/components/ui/Trail";
import { Page } from "@/components/ui/Page";

export default async function AdminNewVcPage() {
  await requireAdminPage();
  return (
    <Page width="page" as="main">
      <PageHead
        className="mb-8"
        context={<Trail href="/admin/vcs" label="Pending grants & VCs" />}
        title="New grant or VC"
        lede="Skips the approval queue — published immediately."
      />

      <VcForm mode="admin" />
    </Page>
  );
}
