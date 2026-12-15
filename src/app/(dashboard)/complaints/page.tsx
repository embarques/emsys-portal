import { notFound } from "next/navigation";

import { ComplaintsWorkspace } from "@/components/complaints/complaints-workspace";
import { isComplaintsEnabled } from "@/lib/complaints/feature";

export default function ComplaintsPage() {
  if (!isComplaintsEnabled()) notFound();
  return <ComplaintsWorkspace />;
}
