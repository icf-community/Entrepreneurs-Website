import { z } from "zod";
import { isImperialEmail } from "@/lib/auth/imperialEmail";

// The waiting list form (/waitlist). The same schema runs in the browser,
// beside each field, and in the server action; the database checks the
// same rules again (migration 20261219000001).

/**
 * The sentence beside the checkbox. The server stores this constant with
 * the row, never a string from the request, so the record of consent is
 * always the wording the page showed.
 */
export const WAITLIST_CONSENT =
  "Email me from Imperial Entrepreneurs when Foundry opens. I can ask to be taken off the list at any time.";

// A name reaches the admin list, the CSV export and, at launch, the
// greeting of an email: no line breaks or other control characters.
const name = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `Please enter your ${label}.`)
    .max(80, `Your ${label} must be 80 characters or fewer.`)
    .regex(/^[^\x00-\x1f\x7f]+$/, `Your ${label} can't contain line breaks or control characters.`);

export const waitlistSchema = z.object({
  firstName: name("first name"),
  surname: name("surname"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Please enter your Imperial email.")
    .max(254, "Email must be 254 characters or fewer.")
    .email("Please enter a valid email address.")
    .refine(isImperialEmail, "Use your @imperial.ac.uk or @ic.ac.uk email."),
  consent: z.literal(true, { error: "Tick the box so we can email you when Foundry opens." }),
});

export type WaitlistPayload = z.infer<typeof waitlistSchema>;
