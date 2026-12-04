import type { ChartAccount } from "@/lib/accounting/chart-accounts/types";

export type ChartAccountTreeNode = {
  account: ChartAccount;
  children: ChartAccountTreeNode[];
  depth: number;
};

export type FlatChartAccountTreeRow = {
  account: ChartAccount;
  depth: number;
  hasChildren: boolean;
};

const MAX_TREE_DEPTH = 12;

function sortAccounts(left: ChartAccount, right: ChartAccount): number {
  const byCode = (left.codeRange || left.code || "").localeCompare(right.codeRange || right.code || "");
  if (byCode !== 0) return byCode;
  return (left.displayName || left.name).localeCompare(right.displayName || right.name);
}

/** Build a parent/child forest. Cycles and missing parents become roots. */
export function buildChartAccountTree(accounts: readonly ChartAccount[]): ChartAccountTreeNode[] {
  const items = [...accounts];
  const byId = new Map(items.map((account) => [account.id, account]));
  const childrenByParent = new Map<number, ChartAccount[]>();

  for (const account of items) {
    const parentId = account.parentAccount?.id;
    if (parentId == null || !byId.has(parentId) || parentId === account.id) continue;
    const bucket = childrenByParent.get(parentId) ?? [];
    bucket.push(account);
    childrenByParent.set(parentId, bucket);
  }

  const visiting = new Set<number>();

  function buildNode(account: ChartAccount, depth: number): ChartAccountTreeNode {
    if (depth >= MAX_TREE_DEPTH) {
      return { account, children: [], depth };
    }
    visiting.add(account.id);
    const childAccounts = [...(childrenByParent.get(account.id) ?? [])].sort(sortAccounts);
    const children: ChartAccountTreeNode[] = [];
    for (const child of childAccounts) {
      if (visiting.has(child.id)) continue; // break parent cycles
      children.push(buildNode(child, depth + 1));
    }
    visiting.delete(account.id);
    return { account, children, depth };
  }

  const childIds = new Set<number>();
  for (const kids of childrenByParent.values()) {
    for (const child of kids) childIds.add(child.id);
  }

  const roots = items.filter((account) => !childIds.has(account.id)).sort(sortAccounts);
  const forest = roots.map((account) => buildNode(account, 0));

  // Promote accounts trapped in parent cycles (or otherwise unreachable) to roots.
  const attached = new Set<number>();
  function markAttached(nodes: readonly ChartAccountTreeNode[]) {
    for (const node of nodes) {
      attached.add(node.account.id);
      markAttached(node.children);
    }
  }
  markAttached(forest);

  const stranded = items.filter((account) => !attached.has(account.id)).sort(sortAccounts);
  for (const account of stranded) {
    if (attached.has(account.id)) continue;
    const node = buildNode(account, 0);
    forest.push(node);
    markAttached([node]);
  }

  return forest;
}

function nodeMatches(account: ChartAccount, query: string): boolean {
  const haystack = [
    account.displayName,
    account.name,
    account.code,
    account.codeRange,
    account.description,
    account.classification,
    account.subType,
    account.type,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

/** Keep ancestors of matches so filtered rows stay in hierarchy context. */
export function filterChartAccountTree(
  roots: readonly ChartAccountTreeNode[],
  query: string,
): ChartAccountTreeNode[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...roots];

  function filterNode(node: ChartAccountTreeNode): ChartAccountTreeNode | null {
    const children = node.children
      .map((child) => filterNode(child))
      .filter((child): child is ChartAccountTreeNode => child != null);
    if (nodeMatches(node.account, normalized) || children.length > 0) {
      return { ...node, children };
    }
    return null;
  }

  return roots
    .map((root) => filterNode(root))
    .filter((root): root is ChartAccountTreeNode => root != null);
}

/** Expand roots through `maxDepth` (0 = roots only collapsed children hidden when used with flatten). */
export function collectDefaultExpandedIds(
  roots: readonly ChartAccountTreeNode[],
  maxDepth = 1,
): Set<number> {
  const expanded = new Set<number>();

  function walk(nodes: readonly ChartAccountTreeNode[]) {
    for (const node of nodes) {
      if (node.depth <= maxDepth && node.children.length > 0) {
        expanded.add(node.account.id);
      }
      walk(node.children);
    }
  }

  walk(roots);
  return expanded;
}

/** IDs that should stay expanded so every visible filtered node remains reachable. */
export function collectExpandedIdsForFilter(
  roots: readonly ChartAccountTreeNode[],
): Set<number> {
  const expanded = new Set<number>();

  function walk(node: ChartAccountTreeNode) {
    if (node.children.length > 0) {
      expanded.add(node.account.id);
      for (const child of node.children) walk(child);
    }
  }

  for (const root of roots) walk(root);
  return expanded;
}

export function flattenVisibleChartAccountTree(
  roots: readonly ChartAccountTreeNode[],
  expandedIds: ReadonlySet<number>,
): FlatChartAccountTreeRow[] {
  const rows: FlatChartAccountTreeRow[] = [];

  function walk(nodes: readonly ChartAccountTreeNode[]) {
    for (const node of nodes) {
      const hasChildren = node.children.length > 0;
      rows.push({ account: node.account, depth: node.depth, hasChildren });
      if (hasChildren && expandedIds.has(node.account.id)) {
        walk(node.children);
      }
    }
  }

  walk(roots);
  return rows;
}
