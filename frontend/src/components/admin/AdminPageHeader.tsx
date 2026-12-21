import type { ReactNode } from "react";
import { PageHead } from "@/components/ui/PageHead";
import { Trail } from "@/components/ui/Trail";

// The masthead of every /admin/* page that wants one: the way back to "Admin
// home" (PageHead's trail, as every child page has), the title, a count or a
// line people need to act (`description`, the lede) and what the page would
// otherwise explain under its title (`info`, one press away), and the page's
// own action beside the title (`actions`). A thin wrapper
// over PageHead so every admin page opens the same way.
export function AdminPageHeader({
  title,
  description,
  info,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  info?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <PageHead
      className="mb-8"
      context={<Trail href="/admin" label="Admin home" />}
      title={title}
      lede={description}
      info={info}
      actions={actions}
    />
  );
}
