import type { DirectoryMember } from "@/lib/data/directory";
import type { Affiliation } from "@/lib/intake/steps";

// What a member is, in the words every card, dialog and intake preview use. Every affiliation says what it is (a mentor or an
// angel used to read "Imperial student"), and the three that graduate add their year the one way: "class of 2027".
const LABEL: Record<Affiliation, string> = {
  student: "Student",
  recent_grad: "Recent graduate",
  alum: "Alum",
  mentor: "Mentor",
  angel: "Angel investor",
  staff_faculty: "Staff or faculty",
};

const HAS_YEAR: ReadonlySet<Affiliation> = new Set<Affiliation>(["student", "recent_grad", "alum"]);

export function memberSubtitle(m: Pick<DirectoryMember, "role" | "gradYear">): string {
  const label = LABEL[m.role] ?? "Member";
  return HAS_YEAR.has(m.role) && m.gradYear ? `${label} · class of ${m.gradYear}` : label;
}
