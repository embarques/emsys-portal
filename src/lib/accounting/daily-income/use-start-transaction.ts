"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { normalizeApiError } from "@/lib/api/api-error";
import { useTranslation } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/query-keys";
import { isDeliveryBranchCode } from "@/lib/pickup-delivery-routes/types";
import { createTodayIncomeStatement, fetchCurrentIncomeStatement } from "./api";
import type { DailyIncomeStatement } from "./types";
import type { CloseoutSetupValues, TransactionBranch } from "./start-transaction";

type EnsureOptions = {
  /** When true, also require journal-create (Daily Income Add transaction). */
  requireJournalCreate?: boolean;
};

/**
 * Serializes create-or-reuse for one company+branch across remounts / Strict Mode /
 * parallel callers (invoice wizard + loans + Add transaction). Re-fetches inside
 * the lock so a loser never POSTs a second open closeout.
 */
const createCloseoutInFlight = new Map<string, Promise<DailyIncomeStatement>>();

function joinCreateCloseout(
  key: string,
  work: () => Promise<DailyIncomeStatement>,
): Promise<DailyIncomeStatement> {
  const existing = createCloseoutInFlight.get(key);
  if (existing) return existing;
  const pending = work().finally(() => {
    if (createCloseoutInFlight.get(key) === pending) {
      createCloseoutInFlight.delete(key);
    }
  });
  createCloseoutInFlight.set(key, pending);
  return pending;
}

/**
 * Ensures today's Daily Income closeout is OPEN for the branch: fetch current,
 * create when missing/closed (RD branches prompt for currency/rate).
 * Same create path as Daily Income Add transaction.
 */
export function useEnsureOpenCloseout(
  branch: TransactionBranch | undefined,
  onReady: (statement: DailyIncomeStatement) => void,
  options: EnsureOptions = {},
) {
  const { companyId, user, hasPermission } = useAuth();
  const { t } = useTranslation();
  const client = useQueryClient();
  const [setupOpen, setSetupOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const scope = `${companyId}:${user?.uid}:${branch?.id}`;
  const activeScope = useRef(scope);
  useEffect(() => {
    activeScope.current = scope;
    setSetupOpen(false);
    setError(null);
    return () => { activeScope.current = ""; };
  }, [scope]);

  const canView = hasPermission("canViewIncomeStatement", "income_statement");
  const canCreate = hasPermission("canCreateIncomeStatement", "income_statement");
  const requireJournalCreate = Boolean(options.requireJournalCreate);
  const canStart = Boolean(
    companyId
    && branch
    && canView
    && (!requireJournalCreate || hasPermission("canCreateJournal", "journal")),
  );

  const mutation = useMutation({
    mutationFn: async (setup?: CloseoutSetupValues) => {
      if (!canStart || !branch || !companyId) {
        throw new Error(t("accounting.dailyIncome.start.noPermission"));
      }
      const targetBranch = branch;
      const currentKey = [...queryKeys.accounting.all, "current-closeout", companyId, targetBranch.id];
      const createKey = `${companyId}:${targetBranch.id}`;

      async function readCurrent(): Promise<DailyIncomeStatement | null> {
        try {
          return await client.fetchQuery({
            queryKey: currentKey,
            queryFn: ({ signal }) => fetchCurrentIncomeStatement(targetBranch.id, signal),
            staleTime: 0,
          });
        } catch (failure) {
          if (normalizeApiError(failure).status !== 404) throw failure;
          return null;
        }
      }

      let current = await readCurrent();
      if (activeScope.current !== scope) return null;
      if (current && current.branch?.id !== targetBranch.id) {
        throw new Error(t("accounting.dailyIncome.start.branchMismatch"));
      }
      // Already open — never create.
      if (current?.status === "OPEN") return current;
      if (!canCreate) throw new Error(t("accounting.dailyIncome.start.noCreatePermission"));
      if (!setup && isDeliveryBranchCode(targetBranch.code)) {
        setSetupOpen(true);
        return null;
      }

      const statement = await joinCreateCloseout(createKey, async () => {
        // Another caller may have opened while we waited for the lock.
        const latest = await readCurrent();
        if (latest?.status === "OPEN") return latest;
        if (latest && latest.branch?.id !== targetBranch.id) {
          throw new Error(t("accounting.dailyIncome.start.branchMismatch"));
        }
        return createTodayIncomeStatement(targetBranch, setup ?? { currency: "USD", rate: 1 });
      });

      if (activeScope.current !== scope) return null;
      client.setQueryData(currentKey, statement);
      client.setQueryData(queryKeys.accounting.incomeStatementById(statement.id), statement);
      await Promise.all([
        client.invalidateQueries({ queryKey: [...queryKeys.accounting.all, "income-statement", String(branch.id)] }),
        client.invalidateQueries({ queryKey: [...queryKeys.accounting.all, "open-income-statements", branch.id] }),
        client.invalidateQueries({ queryKey: [...queryKeys.accounting.all, "closeout-calendar", companyId] }),
        ...(current ? [client.invalidateQueries({ queryKey: queryKeys.accounting.incomeStatementById(current.id) })] : []),
      ]);
      return statement;
    },
  });

  const mutateAsync = mutation.mutateAsync;
  const start = useCallback(async (setup?: CloseoutSetupValues) => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    try {
      const statement = await mutateAsync(setup);
      if (statement && activeScope.current === scope) {
        setSetupOpen(false);
        onReadyRef.current(statement);
      }
    } catch (failure) {
      if (activeScope.current === scope) setError(normalizeApiError(failure).message);
    } finally { busy.current = false; }
  }, [mutateAsync, scope]);

  const cancel = useCallback(() => {
    if (!busy.current) {
      setSetupOpen(false);
      setError(null);
    }
  }, []);

  return { canStart, canCreate, isPending: mutation.isPending, setupOpen, error, start, cancel };
}

export function useStartTransaction(branch: TransactionBranch | undefined, onReady: (statement: DailyIncomeStatement) => void) {
  return useEnsureOpenCloseout(branch, onReady, { requireJournalCreate: true });
}
