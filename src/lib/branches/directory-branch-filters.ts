type BranchFilterField = {
  field: string;
};

export function isBranchFilterField(field: string): boolean {
  const normalized = field.trim();
  return normalized === "branch" || normalized.startsWith("branch.");
}

/** Hide branch filter fields unless the user can list other branches. */
export function omitBranchFilterFields<T extends BranchFilterField>(
  fields: readonly T[],
  canSelectAnyBranch: boolean,
): T[] {
  if (canSelectAnyBranch) return [...fields];
  return fields.filter((field) => !isBranchFilterField(field.field));
}

/** Drop branch filter rows that unprivileged users should not apply. */
export function omitBranchFilterRows<T extends BranchFilterField>(
  rows: readonly T[],
  canSelectAnyBranch: boolean,
): T[] {
  if (canSelectAnyBranch) return [...rows];
  return rows.filter((row) => !isBranchFilterField(row.field));
}
