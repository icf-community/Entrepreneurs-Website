import { redirect } from "next/navigation";
import { requireAdminPage } from "@/lib/auth/guard";
import { pageParam } from "@/lib/filters/serverParams";
import { formatDateTime } from "@/lib/dates";
import { describeSupabaseError } from "@/lib/supabaseErrors";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { Notice } from "@/components/ui/Notice";
import { Page } from "@/components/ui/Page";
import { Stat, StatGrid } from "@/components/ui/Stat";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { WaitlistDownload, WaitlistPager } from "./WaitlistAdminClient";

const PAGE_SIZE = 50;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// When "this week" starts: read at request time, outside render.
function weekAgo(): string {
  return new Date(Date.now() - WEEK_MS).toISOString();
}

// Everyone waiting to hear when Foundry opens: how many, the newest first,
// and the whole list as a CSV for the launch email. Read with the admin's
// session; RLS (waitlist_select_admin) lets an admin, and only an admin, see it.
export default async function AdminWaitlistPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { supabase } = await requireAdminPage();
  const page = pageParam((await searchParams).page);
  const from = (page - 1) * PAGE_SIZE;

  const [list, week] = await Promise.all([
    supabase
      .from("waitlist")
      .select("id, first_name, surname, email, created_at", { count: "exact" })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + PAGE_SIZE - 1),
    supabase.from("waitlist").select("id", { count: "exact", head: true }).gte("created_at", weekAgo()),
  ]);

  const error = list.error ?? week.error;
  const total = list.count ?? 0;
  const rows = list.data ?? [];
  // A page past the end (an old link, a list that shrank) goes to the last real page.
  if (!error && rows.length === 0 && total > 0) redirect(`/admin/waitlist?page=${Math.ceil(total / PAGE_SIZE)}`);

  return (
    <Page as="main">
      <AdminPageHeader
        eyebrow="Admin · waiting list"
        title="Waiting list"
        description="People who asked to hear when Foundry opens. At launch, email them once; each signs up for themselves."
      />

      {error ? (
        <Notice tone="danger" role="alert">
          The waiting list couldn&apos;t be loaded: {describeSupabaseError(error)}
        </Notice>
      ) : (
        <div className="lm-sections">
          <section aria-label="Totals" className="grid gap-4">
            <StatGrid min="sm">
              <Stat label="On the list" value={total.toLocaleString("en-GB")} hint="Everyone who has joined" />
              <Stat label="Joined this week" value={(week.count ?? 0).toLocaleString("en-GB")} hint="The last 7 days" />
            </StatGrid>
            <div>
              <WaitlistDownload disabled={total === 0} />
            </div>
          </section>

          {total === 0 ? (
            <EmptyState icon="members" title="No one yet">
              People who join from the waiting list page will appear here.
            </EmptyState>
          ) : (
            <section aria-label="People on the waiting list" className="grid gap-4">
              <Table label="People on the waiting list, newest first" stackBelow="md">
                <THead>
                  <TR>
                    <TH>Name</TH>
                    <TH>Email</TH>
                    <TH>Joined</TH>
                  </TR>
                </THead>
                <TBody>
                  {rows.map((r) => (
                    <TR key={r.id}>
                      <TD label="Name" primary>
                        {r.first_name} {r.surname}
                      </TD>
                      <TD label="Email" wide>
                        {r.email}
                      </TD>
                      <TD label="Joined" nowrap>
                        {formatDateTime(r.created_at)}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
              <WaitlistPager page={page} total={total} pageSize={PAGE_SIZE} />
            </section>
          )}
        </div>
      )}
    </Page>
  );
}
