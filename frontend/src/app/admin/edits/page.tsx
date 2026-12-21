import {
  listPendingListingEdits,
  changedFields,
  FIELD_LABELS,
} from "@/lib/listings/edits";
import EditsReview from "./EditsReview";
import { requireAdminPage } from "@/lib/auth/guard";
import { PageHead } from "@/components/ui/PageHead";
import { Trail } from "@/components/ui/Trail";
import { Page } from "@/components/ui/Page";

export default async function AdminListingEditsPage() {
  await requireAdminPage();
  const items = await listPendingListingEdits();

  // The diff is computed here, not in the client component, so the same
  // function decides what the reviewer sees and what the proposal email
  // said changed.
  const changed = Object.fromEntries(
    items.map((e) => [e.id, changedFields(e.current, e.proposed)]),
  );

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

      <EditsReview items={items} labels={FIELD_LABELS} changed={changed} />
    </Page>
  );
}
