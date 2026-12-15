/** Complaints (nav, `/complaints`, related sections, notifications, badges) stay hidden unless enabled. */
export function isComplaintsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_COMPLAINTS_ENABLED === "true";
}
