"use client";

import { useState, useTransition } from "react";
import { exportWaitlistCsv } from "./actions";
import { Button } from "@/components/ui/Button";
import { Pager } from "@/components/ui/Pager";
import { FieldError } from "@/components/forms/Field";
import { Icon } from "@/design-system/icons/Icon";
import { useUrlFilters } from "@/lib/filters/useUrlFilters";

// "Download CSV": the action reads the whole list with the admin's session and
// the browser saves it. Built here rather than served from a route, so it needs
// no route handler of its own and goes through the same admin gate as every
// other admin action.
export function WaitlistDownload({ disabled }: { disabled: boolean }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");

  const download = () => {
    setError("");
    startTransition(async () => {
      const res = await exportWaitlistCsv();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const url = URL.createObjectURL(new Blob([res.csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `foundry-waiting-list-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      // Revoked a moment later: revoking in the same tick can cancel the download in some browsers.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  };

  return (
    <>
      <Button variant="ghost" size="md" onClick={download} loading={pending} disabled={disabled} leading={<Icon name="download" size={18} />}>
        Download CSV
      </Button>
      <FieldError>{error}</FieldError>
    </>
  );
}

export function WaitlistPager({ page, total, pageSize }: { page: number; total: number; pageSize: number }) {
  const url = useUrlFilters({ navigate: "server" });
  return <Pager url={url} page={page} total={total} pageSize={pageSize} label="Waiting list pages" />;
}
