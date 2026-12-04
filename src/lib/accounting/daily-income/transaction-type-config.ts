import {
  ArrowLeftRight,
  ArrowUpCircle,
  BadgePlus,
  Banknote,
  CircleMinus,
  FileText,
  Landmark,
  HandCoins,
  Package,
  PackageCheck,
  Percent,
  Tag,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import type { JournalTransactionType } from "@/lib/accounting/daily-income/types";
import { isLoanIncreaseEnabled } from "@/lib/accounting/loans/loan-increase";
import type { TranslateFn } from "@/lib/feedback/messages";
import { isInventoryEnabled } from "@/lib/inventory/feature";

export type TransactionTypeOption = {
  value: JournalTransactionType;
  label: string;
  description: string;
  sectionTitle: string;
  icon: LucideIcon;
  iconClassName: string;
  iconBackgroundClassName: string;
};

const TRANSACTION_TYPE_I18N_KEYS: Record<JournalTransactionType, string> = {
  "INITIAL-PAYMENT": "initialPayment",
  PAYMENT: "payment",
  EXPENSE: "expense",
  SALES: "sales",
  INVENTORY: "inventory",
  DISCOUNT: "discount",
  SURCHARGE: "surcharge",
  TRANSFER: "transfer",
  LOAN: "loan",
  "LOAN-PAYMENT": "loanPayment",
  "LOAN-DECREASE": "loanDecrease",
};

type TransactionTypeMeta = Pick<
  TransactionTypeOption,
  "value" | "icon" | "iconClassName" | "iconBackgroundClassName"
>;

/** Types offered when adding a new daily-income transaction. Loans are managed on the Loans page. */
const SELECTABLE_TRANSACTION_TYPE_META: TransactionTypeMeta[] = [
  { value: "INITIAL-PAYMENT", icon: FileText, iconClassName: "text-blue-600", iconBackgroundClassName: "bg-blue-50" },
  { value: "PAYMENT", icon: Banknote, iconClassName: "text-emerald-600", iconBackgroundClassName: "bg-emerald-50" },
  { value: "SALES", icon: ArrowUpCircle, iconClassName: "text-emerald-600", iconBackgroundClassName: "bg-emerald-50" },
  { value: "EXPENSE", icon: Wallet, iconClassName: "text-red-600", iconBackgroundClassName: "bg-red-50" },
  { value: "INVENTORY", icon: Package, iconClassName: "text-teal-700", iconBackgroundClassName: "bg-teal-50" },
  { value: "DISCOUNT", icon: Tag, iconClassName: "text-violet-600", iconBackgroundClassName: "bg-violet-50" },
  { value: "SURCHARGE", icon: Percent, iconClassName: "text-orange-600", iconBackgroundClassName: "bg-orange-50" },
  { value: "TRANSFER", icon: ArrowLeftRight, iconClassName: "text-blue-600", iconBackgroundClassName: "bg-blue-50" },
];

/** Loans remain managed on the Loans page and retain their existing summaries. */
const LEGACY_TRANSACTION_TYPE_META: TransactionTypeMeta[] = [
  { value: "LOAN", icon: Landmark, iconClassName: "text-indigo-700", iconBackgroundClassName: "bg-indigo-50" },
];

export type TransactionEntryCategory =
  | JournalTransactionType
  | "INVENTORY-PAYMENT"
  | "LOAN-ISSUE"
  | "LOAN-INCREASE"
  | "LOAN-DECREASE"
  | "LOAN-PAYMENT";
export type TransactionEntryOption = Omit<TransactionTypeOption, "value"> & { value: TransactionEntryCategory };

const ENTRY_CATEGORY_I18N_KEYS: Record<TransactionEntryCategory, string> = {
  ...TRANSACTION_TYPE_I18N_KEYS,
  "INVENTORY-PAYMENT": "inventoryPayment",
  "LOAN-ISSUE": "loanIssue",
  "LOAN-INCREASE": "loanIncrease",
};

type EntryChooserNode = {
  id: string;
  icon: LucideIcon;
  /** Leaf types shown at this level. Single-category nodes select immediately when opened. */
  categories?: TransactionEntryCategory[];
  /** Nested chooser nodes. Prefer children for multi-step drill-downs. */
  children?: EntryChooserNode[];
};

/**
 * Root first step: Income / Expenses / Transfer (or Transaction) / Loans, then
 * Invoice Surcharge and Invoice Discount at the bottom (least common; not income).
 * Income owns invoice payment and other income (`SALES`).
 * When inventory is enabled, Transaction drills into Transfer | inventory.
 */
const ENTRY_CHOOSER_TREE: EntryChooserNode[] = [
  {
    id: "income",
    icon: ArrowUpCircle,
    children: [
      // Payment opens one adaptive form: search an existing invoice or create a new one.
      { id: "invoicePayment", icon: Banknote, categories: ["PAYMENT"] },
      { id: "otherIncome", icon: ArrowUpCircle, categories: ["SALES"] },
    ],
  },
  { id: "expenses", icon: Wallet, categories: ["EXPENSE"] },
  {
    // Without inventory, the root tile is Transfer (not a Transaction parent).
    id: isInventoryEnabled() ? "transactions" : "transfers",
    icon: ArrowLeftRight,
    ...(isInventoryEnabled()
      ? {
          children: [
            { id: "transfers", icon: ArrowLeftRight, categories: ["TRANSFER"] },
            { id: "inventoryMovement", icon: Package, categories: ["INVENTORY"] },
            { id: "inventoryPayment", icon: PackageCheck, categories: ["INVENTORY-PAYMENT"] },
          ],
        }
      : { categories: ["TRANSFER"] }),
  },
  {
    id: "loans",
    icon: Landmark,
    // 2×2: New Loan | Loan Payment / Principal Decrease | Principal Increase
    children: [
      { id: "loanIssue", icon: Landmark, categories: ["LOAN-ISSUE"] },
      { id: "loanPayment", icon: HandCoins, categories: ["LOAN-PAYMENT"] },
      { id: "loanDecrease", icon: CircleMinus, categories: ["LOAN-DECREASE"] },
      ...(isLoanIncreaseEnabled()
        ? [{ id: "loanIncrease", icon: BadgePlus, categories: ["LOAN-INCREASE"] } satisfies EntryChooserNode]
        : []),
    ],
  },
  // Least-used invoice balance adjustments — flat root tiles, not nested under Income.
  { id: "invoiceSurcharge", icon: Percent, categories: ["SURCHARGE"] },
  { id: "invoiceDiscount", icon: Tag, categories: ["DISCOUNT"] },
];

function transactionTypeKey(type: JournalTransactionType) {
  return TRANSACTION_TYPE_I18N_KEYS[type];
}

function toTransactionTypeOption(meta: TransactionTypeMeta, t: TranslateFn): TransactionTypeOption {
  const key = transactionTypeKey(meta.value);
  return {
    ...meta,
    label: t(`accounting.dailyIncome.transactionTypes.${key}.label`),
    description: t(`accounting.dailyIncome.transactionTypes.${key}.description`),
    sectionTitle: t(`accounting.dailyIncome.transactionTypes.${key}.sectionTitle`),
  };
}

export function buildTransactionTypeOptions(t: TranslateFn): TransactionTypeOption[] {
  return SELECTABLE_TRANSACTION_TYPE_META.map((meta) => toTransactionTypeOption(meta, t));
}

/** Inventory payments use their existing dispatch flow, not a fabricated journal type. */
export function buildTransactionEntryOptions(t: TranslateFn): TransactionEntryOption[] {
  const options: TransactionEntryOption[] = buildTransactionTypeOptions(t);
  options.splice(5, 0, {
    value: "INVENTORY-PAYMENT",
    label: t("accounting.dailyIncome.transactionTypes.inventoryPayment.label"),
    description: t("accounting.dailyIncome.transactionTypes.inventoryPayment.description"),
    sectionTitle: t("accounting.dailyIncome.transactionTypes.inventoryPayment.sectionTitle"),
    icon: PackageCheck,
    iconClassName: "text-teal-700",
    iconBackgroundClassName: "bg-teal-50",
  });
  for (const [value, key, icon] of [
    ["LOAN-ISSUE", "loanIssue", Landmark],
    ["LOAN-PAYMENT", "loanPayment", HandCoins],
    ["LOAN-DECREASE", "loanDecrease", CircleMinus],
    ...(isLoanIncreaseEnabled() ? [["LOAN-INCREASE", "loanIncrease", BadgePlus] as const] : []),
  ] as const) {
    options.push({ value, label: t(`accounting.dailyIncome.transactionTypes.${key}.label`),
      description: t(`accounting.dailyIncome.transactionTypes.${key}.description`),
      sectionTitle: t(`accounting.dailyIncome.transactionTypes.${key}.label`),
      icon, iconClassName: "text-indigo-700", iconBackgroundClassName: "bg-indigo-50" });
  }
  return options;
}

export type TransactionEntryGroup = {
  id: string;
  icon: LucideIcon;
  label: string;
  description: string;
  options: TransactionEntryOption[];
  children: TransactionEntryGroup[];
};

function buildEntryGroup(node: EntryChooserNode, optionsByValue: Map<TransactionEntryCategory, TransactionEntryOption>, t: TranslateFn): TransactionEntryGroup {
  return {
    id: node.id,
    icon: node.icon,
    label: t(`accounting.dailyIncome.wizard.typeSelector.groups.${node.id}`),
    description: t(`accounting.dailyIncome.wizard.typeSelector.groupHints.${node.id}`),
    options: (node.categories ?? []).flatMap((category) => {
      const option = optionsByValue.get(category);
      return option ? [option] : [];
    }),
    children: (node.children ?? []).map((child) => buildEntryGroup(child, optionsByValue, t)),
  };
}

export function buildTransactionEntryGroups(t: TranslateFn): TransactionEntryGroup[] {
  const optionsByValue = new Map(buildTransactionEntryOptions(t).map((option) => [option.value, option]));
  return ENTRY_CHOOSER_TREE.map((node) => buildEntryGroup(node, optionsByValue, t));
}

/** Resolve a drill-down path from the root groups. */
export function resolveTransactionEntryGroup(
  groups: TransactionEntryGroup[],
  path: string[],
): TransactionEntryGroup | null {
  let nodes = groups;
  let current: TransactionEntryGroup | null = null;
  for (const id of path) {
    current = nodes.find((group) => group.id === id) ?? null;
    if (!current) return null;
    nodes = current.children;
  }
  return current;
}

export function getTransactionTypeOption(type: JournalTransactionType, t: TranslateFn): TransactionTypeOption {
  const meta =
    SELECTABLE_TRANSACTION_TYPE_META.find((option) => option.value === type) ??
    LEGACY_TRANSACTION_TYPE_META.find((option) => option.value === type) ??
    SELECTABLE_TRANSACTION_TYPE_META[0];
  return toTransactionTypeOption(meta, t);
}

/** Coarse workspace-tab buckets: one open tab per group. */
export type TransactionEntryTabGroup = "invoice" | "income" | "expenses" | "transactions" | "loans";

/** Map a fine-grained entry type to its workspace tab group. */
export function transactionEntryTabGroup(type: TransactionEntryCategory): TransactionEntryTabGroup {
  switch (type) {
    case "DISCOUNT":
    case "SURCHARGE":
      return "invoice";
    case "EXPENSE":
      return "expenses";
    case "LOAN":
    case "LOAN-ISSUE":
    case "LOAN-INCREASE":
    case "LOAN-DECREASE":
    case "LOAN-PAYMENT":
      return "loans";
    case "TRANSFER":
    case "INVENTORY":
    case "INVENTORY-PAYMENT":
      return "transactions";
    default:
      // INITIAL-PAYMENT, PAYMENT, SALES, and any other receipt-style entry.
      return "income";
  }
}

/** Nav-bar tab title for an entry type’s group (Register Income / Expenses / …). */
export function transactionEntryTabLabel(type: TransactionEntryCategory, t: TranslateFn): string {
  return t(`accounting.dailyIncome.tabs.groups.${transactionEntryTabGroup(type)}`);
}

/** Header title + description for the selected add-transaction entry (replaces generic wizard copy). */
export function transactionEntryCategoryCopy(
  type: TransactionEntryCategory,
  t: TranslateFn,
): { label: string; description: string } {
  const key = ENTRY_CATEGORY_I18N_KEYS[type];
  return {
    label: t(`accounting.dailyIncome.transactionTypes.${key}.label`),
    description: t(`accounting.dailyIncome.transactionTypes.${key}.description`),
  };
}

/** Short picker label for an add-transaction entry category. */
export function transactionEntryCategoryLabel(type: TransactionEntryCategory, t: TranslateFn): string {
  return t(`accounting.dailyIncome.wizard.typeSelector.options.${type}`);
}

/** First editable field after shared defaults when continuing entry for the same type. */
export function getTransactionFormSecondFieldId(type: JournalTransactionType): string {
  switch (type) {
    case "INITIAL-PAYMENT":
      return "journal-invoice-number";
    case "PAYMENT":
      return "journal-invoice";
    case "INVENTORY":
      return "journal-inventory-direction";
    case "DISCOUNT":
    case "SURCHARGE":
      return "journal-invoice";
    default:
      return "journal-account";
  }
}
