import { describe, expect, it } from "vitest";
import { waitlistSchema } from "./waitlist";

const ok = { firstName: "Ada", surname: "Lovelace", email: "ada@imperial.ac.uk", consent: true };

describe("waitlistSchema", () => {
  it("accepts a name, an Imperial email and the tick, and tidies them", () => {
    const res = waitlistSchema.safeParse({ ...ok, firstName: "  Ada ", email: " Ada@IC.ac.uk " });
    expect(res.success && res.data).toEqual({ ...ok, email: "ada@ic.ac.uk" });
  });

  it.each(["ada@gmail.com", "ada@cs.imperial.ac.uk", "ada@imperial.ac.uk@evil.com", "not an email", ""])("refuses the email %j", (email) => {
    expect(waitlistSchema.safeParse({ ...ok, email }).success).toBe(false);
  });

  it("refuses a join without the tick", () => {
    expect(waitlistSchema.safeParse({ ...ok, consent: false }).success).toBe(false);
  });

  it.each(["", "   ", "Ada\nLovelace", "x".repeat(81)])("refuses the first name %j", (firstName) => {
    expect(waitlistSchema.safeParse({ ...ok, firstName }).success).toBe(false);
  });
});
