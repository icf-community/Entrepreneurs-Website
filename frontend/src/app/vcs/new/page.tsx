import type { Metadata } from "next";
import AppShell from "@/components/app/AppShell";
import { PageHead } from "@/components/ui/PageHead";
import { requireApprovedUser } from "@/lib/auth/guard";
import VcForm from "./VcForm";
import { Page } from "@/components/ui/Page";
import { Trail } from "@/components/ui/Trail";

export const metadata: Metadata = { title: "Suggest a VC or grant" };

export default async function NewVcPage() {
  const { isAdmin, displayName } = await requireApprovedUser();

  return (
    <AppShell active="vcs" name={displayName} isAdmin={isAdmin}>
      <Page width="page">
        <PageHead
          className="mb-8"
          context={<Trail href="/vcs" label="All grants & VCs" />}
          title="Suggest a grant or VC"
          infoLabel="What happens next"
          info="Every submission is reviewed before it appears under Grants & VCs."
        />

        <VcForm mode="user" />
      </Page>
    </AppShell>
  );
}
