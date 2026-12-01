/** Loan principal increase is available in Add transaction and loan record actions. */
export function isLoanIncreaseEnabled(): boolean {
  if (typeof process === "undefined") return true;
  // Default on; set NEXT_PUBLIC_LOAN_INCREASE_ENABLED=false to hide.
  return process.env.NEXT_PUBLIC_LOAN_INCREASE_ENABLED !== "false";
}
