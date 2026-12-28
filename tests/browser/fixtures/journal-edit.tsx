import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { JournalLifecycleActions } from "@/components/accounting/journal-lifecycle-actions";
import type { DailyIncomeJournal } from "@/lib/accounting/daily-income/types";

const historical: DailyIncomeJournal = {
  id: "original", date: "2026-11-20", refNumber: "TXN-1", currency: "USD", rate: 1,
  version: 7, transactionType: "SALES", description: "Original", amount: 150, accounts: [],
  incomeStatementId: 8, reconciliationStatus: "RECONCILED",
  allowedActions: { edit: true, correct: true, note: true, reverse: true },
};

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <JournalLifecycleActions journal={historical} variant="toolbar" />
    <JournalLifecycleActions journal={{
      ...historical, id: "outstanding", reconciliationStatus: "OUTSTANDING",
      allowedActions: { edit: true, correct: true, note: true, void: true, reverse: true },
    }} variant="toolbar" />
    <JournalLifecycleActions journal={{
      ...historical, id: "stale-flags", allowedActions: { edit: true, correct: true, note: true, void: true },
    }} variant="toolbar" />
  </QueryClientProvider>,
);
