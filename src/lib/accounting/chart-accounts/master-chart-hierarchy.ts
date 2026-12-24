import type { ChartAccount, ChartAccountType } from "@/lib/accounting/chart-accounts/types";

/** Layer-3 master parents that company accounts may nest under. */
export type MasterChartParent = Pick<
  ChartAccount,
  | "id"
  | "type"
  | "name"
  | "displayName"
  | "templateLayer"
  | "classification"
  | "subType"
  | "codeRange"
  | "customizationPolicy"
>;

export const BANK_MASTER_CODE_RANGE = "1100-1199";

const SAME_TYPE_PARENT_TYPES = new Set<string>([
  "INCOME",
  "EXPENSE",
  "REVENUE",
  "CONTRA-REVENUE",
]);

/** Balance-sheet / bank / loan creates use the master-chart cascade. */
export function usesMasterChartParentHierarchy(type: ChartAccountType | string): boolean {
  return !SAME_TYPE_PARENT_TYPES.has(type);
}

function trimmed(value: string | undefined): string {
  return value?.trim() ?? "";
}

/** Permitted layer-3 parents; optionally limited to one code range (e.g. bank). */
export function listPermittedMasterParents(
  parents: readonly MasterChartParent[],
  options?: { codeRange?: string },
): MasterChartParent[] {
  return parents.filter((account) => {
    if (account.templateLayer !== 3) return false;
    if (account.customizationPolicy !== "PERMITTED") return false;
    if (!trimmed(account.classification) || !trimmed(account.subType)) return false;
    if (options?.codeRange && account.codeRange !== options.codeRange) return false;
    return true;
  });
}

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}

export function listMasterClassifications(parents: readonly MasterChartParent[]): string[] {
  return uniqueSorted(
    listPermittedMasterParents(parents).map((account) => trimmed(account.classification)),
  );
}

export function listMasterSubTypes(
  parents: readonly MasterChartParent[],
  classification: string | undefined,
): string[] {
  const selected = trimmed(classification);
  if (!selected) return [];
  return uniqueSorted(
    listPermittedMasterParents(parents)
      .filter((account) => trimmed(account.classification) === selected)
      .map((account) => trimmed(account.subType)),
  );
}

export function listMasterGlParents(
  parents: readonly MasterChartParent[],
  classification: string | undefined,
  subType: string | undefined,
): MasterChartParent[] {
  const selectedClassification = trimmed(classification);
  const selectedSubType = trimmed(subType);
  if (!selectedClassification || !selectedSubType) return [];
  return listPermittedMasterParents(parents)
    .filter(
      (account) =>
        trimmed(account.classification) === selectedClassification &&
        trimmed(account.subType) === selectedSubType,
    )
    .sort((left, right) =>
      (left.displayName || left.name).localeCompare(right.displayName || right.name),
    );
}

export function findDefaultBankMasterParent(
  parents: readonly MasterChartParent[],
): MasterChartParent | undefined {
  return listPermittedMasterParents(parents, { codeRange: BANK_MASTER_CODE_RANGE })[0]
    ?? parents.find(
      (account) =>
        account.templateLayer === 3 && account.codeRange === BANK_MASTER_CODE_RANGE,
    );
}

/** Resolve cascade UI state from a selected GL parent id. */
export function resolveMasterHierarchyFromParent(
  parents: readonly MasterChartParent[],
  parentAccountId: number | undefined,
): {
  classification?: string;
  subType?: string;
  parent?: MasterChartParent;
} {
  if (parentAccountId == null) return {};
  const parent = parents.find((account) => account.id === parentAccountId);
  if (!parent) return {};
  const classification = trimmed(parent.classification) || undefined;
  const subType = trimmed(parent.subType) || undefined;
  return { classification, subType, parent };
}

export function masterGlParentLabel(account: MasterChartParent): string {
  const range = trimmed(account.codeRange);
  const name = account.displayName || account.name;
  return range ? `${name} (${range})` : name;
}
