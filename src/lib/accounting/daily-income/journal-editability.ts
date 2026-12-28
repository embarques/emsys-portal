import type { DailyIncomeJournal } from "./types";

const DEDICATED_LIFECYCLE_TYPES = new Set<string>([
  "INITIAL-PAYMENT",
  "INVENTORY",
  "LOAN",
  "LOAN-PAYMENT",
  "LOAN-DECREASE",
  "VOID",
  "REVERSAL",
]);

function isInventoryBackedSource(sourceSystem: string | undefined): boolean {
  return sourceSystem === "inventory_receipt" || sourceSystem === "inventory_dispatch";
}

function canUseGenericJournalLifecycle(journal: DailyIncomeJournal): boolean {
  return Boolean(journal.version && Number.isSafeInteger(journal.version) && journal.version >= 1 && !journal.pendingChange &&
    (journal.reconciliationStatus === "OUTSTANDING" || journal.reconciliationStatus === "RECONCILED") &&
    journal.transactionStatus !== "VOIDED" && journal.transactionStatus !== "REVERSED" &&
    !journal.voidedAt && !journal.reversedAt && !journal.reversalOf &&
    !DEDICATED_LIFECYCLE_TYPES.has(journal.transactionType) && !journal.loan &&
    journal.sourceSystem !== "legacy-api" && !isInventoryBackedSource(journal.sourceSystem));
}

export function canReverseJournal(journal: DailyIncomeJournal): boolean {
  return journal.allowedActions?.reverse === true && canUseGenericJournalLifecycle(journal);
}
