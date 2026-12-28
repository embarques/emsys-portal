import { canReverseJournal } from "@/lib/accounting/daily-income/journal-editability";
import type { DailyIncomeJournal } from "@/lib/accounting/daily-income/types";

export type InvoiceVoidCandidateStatus =
  | "pending"
  | "reversible"
  | "alreadyInactive"
  | "requiresInvoiceVoid"
  | "notAllowed";

export type InvoiceVoidCandidate = {
  journal: DailyIncomeJournal;
  status: InvoiceVoidCandidateStatus;
};

export type InvoiceVoidItemResult = {
  journalId: string;
  label: string;
  amount: number;
  status: "succeeded" | "failed" | "skipped";
  message?: string;
};

export function isInvoiceJournalInactive(journal: DailyIncomeJournal): boolean {
  return (
    journal.transactionStatus === "VOIDED" ||
    journal.transactionStatus === "REVERSED" ||
    Boolean(journal.voidedAt) ||
    Boolean(journal.reversedAt) ||
    Boolean(journal.reversalOf)
  );
}

/** Active ledger journals first; registrations last so payments/discounts clear before invoice void. */
export function sortInvoiceJournalsForVoid(journals: DailyIncomeJournal[]): DailyIncomeJournal[] {
  return [...journals].sort((left, right) => {
    const leftRank = left.transactionType === "INITIAL-PAYMENT" ? 1 : 0;
    const rightRank = right.transactionType === "INITIAL-PAYMENT" ? 1 : 0;
    if (leftRank !== rightRank) return leftRank - rightRank;
    return String(right.createdAt ?? right.date).localeCompare(String(left.createdAt ?? left.date));
  });
}

export function classifyInvoiceVoidCandidate(journal: DailyIncomeJournal): InvoiceVoidCandidate {
  if (isInvoiceJournalInactive(journal)) {
    return { journal, status: "alreadyInactive" };
  }
  if (journal.transactionType === "INITIAL-PAYMENT") {
    return { journal, status: "requiresInvoiceVoid" };
  }
  if (canReverseJournal(journal)) {
    return { journal, status: "reversible" };
  }
  return { journal, status: "notAllowed" };
}

export function buildInvoiceVoidCandidates(journals: DailyIncomeJournal[]): InvoiceVoidCandidate[] {
  return sortInvoiceJournalsForVoid(journals).map(classifyInvoiceVoidCandidate);
}

/** Zero-amount invoice registration — no ledger clear step; go straight to invoice void request. */
export function isIgnorableInvoiceVoidCandidate(candidate: InvoiceVoidCandidate): boolean {
  return (
    candidate.status === "requiresInvoiceVoid" &&
    candidate.journal.transactionType === "INITIAL-PAYMENT" &&
    Number(candidate.journal.amount ?? 0) === 0
  );
}

export function listInvoiceVoidActions(candidates: InvoiceVoidCandidate[]): InvoiceVoidCandidate[] {
  return candidates.filter((candidate) => candidate.status === "reversible");
}

export function listInvoiceVoidPreview(candidates: InvoiceVoidCandidate[]): InvoiceVoidCandidate[] {
  return candidates.filter(
    (candidate) =>
      candidate.status !== "alreadyInactive" && !isIgnorableInvoiceVoidCandidate(candidate),
  );
}

/** True when delete-blocked should open the void review dialog (not skip to invoice void request). */
export function shouldShowInvoiceVoidReview(candidates: InvoiceVoidCandidate[]): boolean {
  return listInvoiceVoidPreview(candidates).length > 0;
}
