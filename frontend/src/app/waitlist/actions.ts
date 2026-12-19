"use server";

import { headers } from "next/headers";
import * as Sentry from "@sentry/nextjs";
import { createServiceClient } from "@/lib/supabase/service";
import { check, clientIp } from "@/lib/ratelimit";
import { verifyTurnstile } from "@/lib/turnstile";
import { validate } from "@/lib/validation/listings";
import { WAITLIST_CONSENT, waitlistSchema } from "@/lib/validation/waitlist";
import { errorSummary } from "@/lib/errorSummary";

type Result = { ok: true } | { ok: false; error: string };

// The public waiting list form. Anyone can reach it, so the order is the
// contact form's: the schema, the captcha, then the rate limit, and only
// then the database. The write goes through the service role because the
// table has no write grant for anon or authenticated: that is what stops
// the anon key from adding rows without passing the captcha.
//
// A repeat join is answered exactly as the first one was, so the form says
// nothing about whether an address was on the list before. The database
// returns the person's place in the list; it stays on the server (the page
// does not show it).
export async function joinWaitlist(input: unknown): Promise<Result> {
  const parsed = validate(waitlistSchema, input);
  if (!parsed.ok) return parsed;
  const { firstName, surname, email } = parsed.data;
  const token = (input as { turnstileToken?: string } | null)?.turnstileToken;

  if (!(await verifyTurnstile(token))) {
    return { ok: false, error: "Verification failed. Please complete the challenge and try again." };
  }

  const decision = await check("waitlistJoin", clientIp(await headers()));
  if (decision === "limited") {
    return { ok: false, error: "A lot of people are joining from your network right now. Please try again in a few minutes." };
  }
  if (decision === "unavailable") {
    Sentry.captureMessage(
      "waitlistJoin rate-limit bucket unreachable: the waiting list is refusing joins (fail-closed)",
      { level: "error", tags: { bucket: "waitlistJoin", surface: "waitlist" } },
    );
    return { ok: false, error: "We can't add you right now. Please try again in a few minutes." };
  }

  try {
    const { error } = await createServiceClient().rpc("waitlist_join", {
      p_first_name: firstName,
      p_surname: surname,
      p_email: email,
      p_consent: WAITLIST_CONSENT,
    });
    if (error) throw error;
    return { ok: true };
  } catch (e) {
    // Public endpoint: never show the underlying error (it can carry
    // database internals). The schema above already ran the same checks
    // the table does, so reaching here is an outage, not a typo.
    console.error("joinWaitlist: insert failed", errorSummary(e));
    Sentry.captureException(e, { tags: { surface: "waitlist", path: "join" } });
    return { ok: false, error: "Something went wrong adding you to the list. Please try again shortly." };
  }
}
