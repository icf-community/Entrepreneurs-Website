import {
  listPendingListingEdits,
  changedFields,
  FIELD_LABELS,
} from "@/lib/listings/edits";
import EditsReview from "./EditsReview";
import { requireAdminPage } from "@/lib/auth/guard";
import { listTaxonomy } from "@/lib/data/taxonomy";
import { PageHead } from "@/components/ui/PageHead";
import { Trail } from "@/components/ui/Trail";
import { Page } from "@/components/ui/Page";

export default async function AdminListingEditsPage() {
  const { supabase } = await requireAdminPage();
  const items = await listPendingListingEdits();

  // The diff is computed here, not in the client component, so the same
  // function decides what the reviewer sees and what the proposal email
  // said changed.
  const changed = Object.fromEntries(
    items.map((e) => [e.id, changedFields(e.current, e.proposed)]),
  );

  // Skills and sectors are stored as ids; the reviewer reads names. Only
  // fetched when a proposal actually changes one of them.
  const needsTaxa = Object.values(changed).some((fs) => fs.includes("skill_ids") || fs.includes("sector_ids"));
  const taxa = needsTaxa ? await listTaxonomy(supabase) : { skills: [], sectors: [] };
  const names = {
    skill_ids: Object.fromEntries(taxa.skills.map((t) => [t.id, t.name])),
    sector_ids: Object.fromEntries(taxa.sectors.map((t) => [t.id, t.name])),
  };

  return (
    <Page as="main">
      <PageHead
        className="mb-8"
        context={<Trail href="/admin" label="Admin home" />}
        title="Proposed changes"
        lede={`${items.length} waiting.`}
        info={
          <>
            Each of these listings is <em>already live</em> and stays live exactly as published until you approve the change — nothing
            here is currently hidden from members.
          </>
        }
      />

      <EditsReview items={items} labels={FIELD_LABELS} changed={changed} names={names} />
    </Page>
  );
}
