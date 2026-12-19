"use server";

import { requireAdmin } from "@/lib/auth/actionAuth";
import { describeSupabaseError } from "@/lib/supabaseErrors";
import { MAX_ROWS } from "@/lib/supabase/rowCap";
import { toCsv } from "@/lib/csv";

type Result = { ok: true; csv: string; count: number } | { ok: false; error: string };

/**
 * The whole waiting list as CSV, oldest first (the order people joined).
 * Read with the admin's own session, so RLS (waitlist_select_admin) is the
 * boundary as well as requireAdmin. Paged in PostgREST's row cap, because a
 * single select would quietly stop at MAX_ROWS.
 */
export async function exportWaitlistCsv(): Promise<Result> {
  const auth = await requireAdmin();
  if (!auth.ok) return auth;

  const rows: string[][] = [];
  for (let from = 0; ; from += MAX_ROWS) {
    const { data, error } = await auth.supabase
      .from("waitlist")
      .select("first_name, surname, email, created_at")
      .order("id", { ascending: true })
      .range(from, from + MAX_ROWS - 1);
    if (error) return { ok: false, error: describeSupabaseError(error) };
    for (const r of data) rows.push([r.first_name, r.surname, r.email, r.created_at]);
    if (data.length < MAX_ROWS) break;
  }

  return { ok: true, csv: toCsv(["first_name", "surname", "email", "joined_at"], rows), count: rows.length };
}
