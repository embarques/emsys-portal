export function isComplaintsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_COMPLAINTS_ENABLED === "true";
}
