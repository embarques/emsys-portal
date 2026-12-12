import type { InvoiceAppointmentPrefill } from "@/lib/invoices/appointment-invoice-prefill";
import type { WorkspaceTabSection } from "@/lib/layout/workspace-tab-colors";

export type { WorkspaceTabSection };

export const WORKSPACE_TAB_PARAM = "tab";

export const WORKSPACE_TABS_STORAGE_KEY = "emsys-workspace-tabs";

/** Show the tab overflow menu when at least this many tabs are open. */
export const WORKSPACE_TAB_OVERFLOW_THRESHOLD = 6;

/** Add/edit form context carried by a form tab (vs. a regular list/workspace tab). */
export type WorkspaceTabForm = {
  /** Feature key resolved against the form host registry (e.g. "customers"). */
  feature: string;
  mode: "add" | "edit" | "stage";
  /** Target record id when editing. */
  entityId?: string;
  /**
   * Daily-income add form: selected entry category that starts the workflow
   * (e.g. PAYMENT, EXPENSE). Reused tabs update this and bump formNonce.
   */
  transactionEntryType?: string;
  /** Invoice preselected when Daily Income is opened from an invoice action. */
  transactionInvoiceId?: string;
  /**
   * Daily-income add form: coarse tab bucket (invoice / income / expenses / transactions / loans).
   * Only one add tab per group is kept open for a closeout.
   */
  transactionTabGroup?: string;
  /** Tab to re-activate after the form tab closes (the tab that opened it). */
  returnToTabId?: string | null;
  /**
   * Preset customer type (sender/receiver) locked in the customers add form when
   * the tab is opened from the order form's "New" party actions.
   */
  customerType?: number;
  customerFormIntent?: "address" | "phone";
  /**
   * Content-address index to focus when editing a customer (the same index
   * appointment and invoice party selection uses). Does not add a new address.
   */
  focusAddressIndex?: number;
  /** Original mobile location; the customer form replaces its content temporarily. */
  mobileReturnHref?: string;
  /**
   * Invoice wizard step to open on (1 details, 2 parties, 3 line items, …).
   * Used when deep-linking from barcodes into the line-items step.
   */
  initialWizardStep?: number;
  /**
   * Prefer focusing / editing the line item that owns this barcode id or number.
   */
  focusBarcodeId?: string;
  /** New invoice started from an appointment (sender/receiver come from it). */
  invoicePrefill?: InvoiceAppointmentPrefill;
  /** New role started by duplicating an existing role's permissions. */
  duplicateFromRoleId?: string;
  /** Bumped when re-opening an existing form tab so the wizard remounts at a new step. */
  formNonce?: number;
  /**
   * Opened from another form's "New" action: close after a successful add and
   * hand the created id back (see `form-tab-return`).
   */
  closeOnSave?: boolean;
  /** Pending reconciliation/clearance batch confirmation payload. */
  journalBatch?: {
    queue: "reconciliation" | "clearance";
    requestId: string;
    ids: string[];
  };
};

export type WorkspaceTab = {
  /** Internal stable key for React / keep-alive. */
  id: string;
  /** Sequential tab number shown in the URL and tab bar (1…n, renumbered when tabs close). */
  number: number;
  href: string;
  /** Display title — can be updated dynamically (e.g. "Invoice #489391"). */
  label: string;
  /** Optional user-chosen accent color (hex, e.g. `#3b82f6`). */
  color?: string | null;
  /** Present when this tab hosts an add/edit form instead of a workspace page. */
  form?: WorkspaceTabForm;
};

export type WorkspaceTabsState = {
  tabs: WorkspaceTab[];
  activeTabId: string | null;
  /** Next tab number to assign (= open tab count + 1). */
  nextTabNumber: number;
  /** User overrides for default section accent colors (session-persisted). */
  sectionColorOverrides?: Partial<Record<WorkspaceTabSection, string>>;
};

export type PersistedWorkspaceTabs = WorkspaceTabsState;
