import { Suspense } from "react";
import { ChangeRequestsWorkspace } from "@/components/change-requests/change-requests-workspace";

export default function ChangeRequestsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
      <ChangeRequestsWorkspace />
    </Suspense>
  );
}
