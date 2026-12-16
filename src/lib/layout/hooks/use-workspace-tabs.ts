"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";

import { buildMobileCustomerFormHref } from "@/lib/customers/customer-form-navigation";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { useIsDesktopWorkspaceTabs } from "@/hooks/use-is-mobile-viewport";
import { useConfigurationStore } from "@/lib/configuration/use-configuration";
import { translate } from "@/lib/i18n";
import { buildWorkspaceTabUrl } from "@/lib/layout/workspace-tab-url";
import { isWorkspaceRoute, resolveWorkspaceLabel } from "@/lib/layout/workspace-registry";
import { type WorkspaceTab, type WorkspaceTabForm } from "@/lib/layout/workspace-tab-types";
import { getMaxWorkspaceTabs } from "@/lib/layout/workspace-tab-limits";
import { pathnameFromHref } from "@/lib/layout/workspace-tab-url";
import {
  closeOtherWorkspaceTabs,
  closeWorkspaceTab,
  closeWorkspaceTabsToRight,
  findFormTab,
  findTabByHref,
  openWorkspaceTab,
  patchWorkspaceTabForm,
  resetWorkspaceTabs,
  setActiveWorkspaceTab,
  updateWorkspaceTabColor,
  updateWorkspaceTabHref,
  updateWorkspaceTabLabel,
} from "@/lib/store/layout/tabs-slice";
import { useAppDispatch, useAppSelector } from "@/lib/store/hooks";
import { store } from "@/lib/store/store";

function createTabId() {
  return crypto.randomUUID();
}

export type OpenWorkspaceTabOptions = {
  /** When true, always create a new tab even if one for this route already exists. */
  forceNew?: boolean;
};

function getActiveTabFromStore() {
  const { tabs, activeTabId } = store.getState().layoutTabs;
  return tabs.find((tab) => tab.id === activeTabId);
}

export function useWorkspaceTabs() {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const isDesktopTabs = useIsDesktopWorkspaceTabs();
  const { notifySuccess } = useFeedback();
  const { language } = useConfigurationStore();

  const tabs = useAppSelector((state) => state.layoutTabs.tabs);
  const activeTabId = useAppSelector((state) => state.layoutTabs.activeTabId);
  const sectionColorOverrides = useAppSelector((state) => state.layoutTabs.sectionColorOverrides);

  const navigateToTab = useCallback(
    (tab: Pick<WorkspaceTab, "href" | "number">) => {
      router.push(buildWorkspaceTabUrl(tab.href, tab.number));
    },
    [router],
  );

  const syncActiveTabUrl = useCallback(() => {
    const activeTab = getActiveTabFromStore();
    if (!activeTab) return;
    navigateToTab(activeTab);
  }, [navigateToTab]);

  const openTab = useCallback(
    (href: string, label?: string, options: OpenWorkspaceTabOptions = {}) => {
      if (!isDesktopTabs) {
        router.push(href);
        return;
      }

      const pathnameOnly = pathnameFromHref(href);
      if (!isWorkspaceRoute(pathnameOnly)) {
        router.push(href);
        return;
      }

      // Keep deep-link query params (e.g. change-request VOID) on the tab href.
      const tabHref = href.includes("?") ? href : pathnameOnly;

      if (!options.forceNew) {
        const existing = findTabByHref(store.getState().layoutTabs.tabs, pathnameOnly);
        if (existing) {
          if (tabHref !== existing.href) {
            dispatch(updateWorkspaceTabHref({ id: existing.id, href: tabHref }));
          }
          dispatch(setActiveWorkspaceTab(existing.id));
          navigateToTab({ ...existing, href: tabHref });
          return;
        }
      }

      const maxTabs = getMaxWorkspaceTabs();
      const atLimit = tabs.length >= maxTabs;
      const tabId = createTabId();
      dispatch(
        openWorkspaceTab({
          id: tabId,
          href: tabHref,
          label: label ?? resolveWorkspaceLabel(pathnameOnly, language),
        }),
      );

      if (atLimit) {
        notifySuccess(translate(language, "shell.tabs.closedOldest", { max: maxTabs }));
      }

      const created = store.getState().layoutTabs.tabs.find((tab) => tab.id === tabId);
      if (created) {
        navigateToTab(created);
      }
    },
    [dispatch, isDesktopTabs, language, navigateToTab, notifySuccess, router, tabs.length],
  );

  const openFormTab = useCallback(
    (params: {
      feature: string;
      /** Real workspace route used for the tab URL and sidebar highlight (e.g. "/customers"). */
      baseHref: string;
      mode: WorkspaceTabForm["mode"];
      entityId?: string;
      label: string;
      /** Daily-income add: fine-grained entry category that starts the workflow. */
      transactionEntryType?: string;
      /** Invoice preselected for an invoice payment/adjustment entry. */
      transactionInvoiceId?: string;
      /** Daily-income add: coarse tab bucket (one open tab per group). */
      transactionTabGroup?: string;
      /** Preset/locked customer type when opening the customers add form for a party. */
      customerType?: number;
      customerFormIntent?: "address" | "phone";
      /** Focus this existing address when the customer edit form opens. */
      focusAddressIndex?: number;
      /** Invoice wizard step to land on (e.g. 3 = line items). */
      initialWizardStep?: number;
      /** Focus the line item that owns this barcode id/number when editing an invoice. */
      focusBarcodeId?: string;
      /** Close the add tab after saving and hand the created id back to the opener. */
      closeOnSave?: boolean;
      /** Start a new invoice from an appointment's sender/receiver. */
      invoicePrefill?: WorkspaceTabForm["invoicePrefill"];
      /** Start a new role by duplicating an existing role's permissions. */
      duplicateFromRoleId?: WorkspaceTabForm["duplicateFromRoleId"];
      /** Pending reconciliation/clearance batch confirmation payload. */
      journalBatch?: WorkspaceTabForm["journalBatch"];
    }) => {
      if (!isDesktopTabs) {
        if (params.journalBatch) {
          router.push(
            `${pathnameFromHref(params.baseHref)}/confirm?requestId=${encodeURIComponent(params.journalBatch.requestId)}`,
          );
          return;
        }
        if (params.feature !== "customers") {
          if (params.feature === "daily-income-transactions" && params.transactionEntryType) {
            const query = new URLSearchParams({ transactionEntryType: params.transactionEntryType });
            if (params.transactionInvoiceId) query.set("invoiceId", params.transactionInvoiceId);
            router.push(`${params.baseHref}?${query.toString()}`);
            return;
          }
          router.push(params.baseHref);
          return;
        }
        const tabId = createTabId();
        const mobileReturnHref = `${window.location.pathname}${window.location.search}`;
        dispatch(openWorkspaceTab({
          id: tabId,
          href: params.baseHref,
          label: params.label,
          form: {
            feature: params.feature,
            mode: params.mode,
            entityId: params.entityId,
            customerType: params.customerType,
            customerFormIntent: params.customerFormIntent,
            focusAddressIndex: params.focusAddressIndex,
            mobileReturnHref,
          },
        }));
        router.push(buildMobileCustomerFormHref(mobileReturnHref, tabId));
        return;
      }

      const currentTabs = store.getState().layoutTabs.tabs;
      const existing = findFormTab(
        currentTabs,
        params.feature,
        params.mode,
        params.entityId,
        params.customerType,
        params.closeOnSave,
        params.invoicePrefill,
        params.transactionEntryType,
        params.transactionTabGroup,
        params.duplicateFromRoleId,
      );
      if (existing) {
        const restartWorkflow = params.transactionEntryType != null || params.transactionTabGroup != null;
        if (
          restartWorkflow ||
          params.customerFormIntent != null ||
          params.focusAddressIndex != null ||
          params.initialWizardStep != null ||
          params.focusBarcodeId != null
        ) {
          dispatch(
            patchWorkspaceTabForm({
              id: existing.id,
              form: {
                ...(params.customerFormIntent != null
                  ? { customerFormIntent: params.customerFormIntent }
                  : params.focusAddressIndex != null
                    ? { customerFormIntent: undefined }
                    : {}),
                ...(params.focusAddressIndex != null
                  ? { focusAddressIndex: params.focusAddressIndex }
                  : {}),
                ...(params.initialWizardStep != null
                  ? { initialWizardStep: params.initialWizardStep }
                  : {}),
                ...(params.focusBarcodeId != null
                  ? { focusBarcodeId: params.focusBarcodeId }
                  : { focusBarcodeId: undefined }),
                ...(params.transactionEntryType != null
                  ? { transactionEntryType: params.transactionEntryType }
                  : {}),
                transactionInvoiceId: params.transactionInvoiceId,
                formNonce: Date.now(),
              },
            }),
          );
        }
        if (params.label && existing.label !== params.label) {
          dispatch(updateWorkspaceTabLabel({ id: existing.id, label: params.label }));
        }
        dispatch(setActiveWorkspaceTab(existing.id));
        navigateToTab(existing);
        return;
      }

      const returnToTabId = store.getState().layoutTabs.activeTabId;
      const maxTabs = getMaxWorkspaceTabs();
      const atLimit = currentTabs.length >= maxTabs;
      const tabId = createTabId();
      dispatch(
        openWorkspaceTab({
          id: tabId,
          href: pathnameFromHref(params.baseHref),
          label: params.label,
          form: {
            feature: params.feature,
            mode: params.mode,
            entityId: params.entityId,
            returnToTabId,
            customerFormIntent: params.customerFormIntent,
            ...(params.focusAddressIndex != null
              ? { focusAddressIndex: params.focusAddressIndex }
              : {}),
            ...(params.customerType != null ? { customerType: params.customerType } : {}),
            ...(params.transactionEntryType
              ? { transactionEntryType: params.transactionEntryType }
              : {}),
            ...(params.transactionInvoiceId
              ? { transactionInvoiceId: params.transactionInvoiceId }
              : {}),
            ...(params.transactionTabGroup
              ? { transactionTabGroup: params.transactionTabGroup }
              : {}),
            ...(params.initialWizardStep != null
              ? { initialWizardStep: params.initialWizardStep }
              : {}),
            ...(params.focusBarcodeId != null
              ? { focusBarcodeId: params.focusBarcodeId }
              : {}),
            ...(params.closeOnSave ? { closeOnSave: true } : {}),
            ...(params.invoicePrefill ? { invoicePrefill: params.invoicePrefill } : {}),
            ...(params.duplicateFromRoleId
              ? { duplicateFromRoleId: params.duplicateFromRoleId }
              : {}),
            ...(params.journalBatch ? { journalBatch: params.journalBatch } : {}),
            formNonce: Date.now(),
          },
        }),
      );

      if (atLimit) {
        notifySuccess(translate(language, "shell.tabs.closedOldest", { max: maxTabs }));
      }

      const created = store.getState().layoutTabs.tabs.find((tab) => tab.id === tabId);
      if (created) {
        navigateToTab(created);
      }
    },
    [dispatch, isDesktopTabs, language, navigateToTab, notifySuccess, router],
  );

  const closeFormTabAndReturn = useCallback(
    (tabId: string) => {
      const tab = store.getState().layoutTabs.tabs.find((entry) => entry.id === tabId);
      const returnToTabId = tab?.form?.returnToTabId ?? null;

      dispatch(closeWorkspaceTab(tabId));

      if (tab?.form?.mobileReturnHref) {
        router.replace(tab.form.mobileReturnHref);
        return;
      }

      const remaining = store.getState().layoutTabs.tabs;
      if (remaining.length === 0) {
        router.push("/");
        return;
      }

      const target =
        (returnToTabId ? remaining.find((entry) => entry.id === returnToTabId) : undefined) ??
        remaining.find((entry) => entry.id === store.getState().layoutTabs.activeTabId) ??
        remaining[remaining.length - 1];

      if (target) {
        dispatch(setActiveWorkspaceTab(target.id));
        navigateToTab(target);
      }
    },
    [dispatch, navigateToTab, router],
  );

  const activateTab = useCallback(
    (tabId: string) => {
      const tab = tabs.find((entry) => entry.id === tabId);
      if (!tab) return;
      dispatch(setActiveWorkspaceTab(tabId));
      navigateToTab(tab);
    },
    [dispatch, navigateToTab, tabs],
  );

  const closeTab = useCallback(
    (tabId: string) => {
      const closingIndex = tabs.findIndex((tab) => tab.id === tabId);
      if (closingIndex === -1) return;

      const isActive = activeTabId === tabId;

      dispatch(closeWorkspaceTab(tabId));

      const { tabs: remaining, activeTabId: nextActiveTabId } = store.getState().layoutTabs;
      if (remaining.length === 0) {
        router.push("/");
        return;
      }

      if (isActive) {
        const nextTab = remaining.find((tab) => tab.id === nextActiveTabId);
        if (nextTab) {
          navigateToTab(nextTab);
        }
        return;
      }

      syncActiveTabUrl();
    },
    [activeTabId, dispatch, navigateToTab, router, syncActiveTabUrl, tabs],
  );

  const closeOtherTabs = useCallback(
    (tabId: string) => {
      if (!tabs.some((tab) => tab.id === tabId)) return;

      dispatch(closeOtherWorkspaceTabs(tabId));

      const kept = getActiveTabFromStore();
      if (kept) {
        navigateToTab(kept);
      }
    },
    [dispatch, navigateToTab, tabs],
  );

  const closeTabsToRight = useCallback(
    (tabId: string) => {
      const index = tabs.findIndex((tab) => tab.id === tabId);
      if (index === -1 || index >= tabs.length - 1) return;

      const removedIds = new Set(tabs.slice(index + 1).map((tab) => tab.id));
      const activeWasRemoved = activeTabId != null && removedIds.has(activeTabId);

      dispatch(closeWorkspaceTabsToRight(tabId));

      if (activeWasRemoved) {
        const activeTab = getActiveTabFromStore();
        if (activeTab) {
          navigateToTab(activeTab);
        }
        return;
      }

      syncActiveTabUrl();
    },
    [activeTabId, dispatch, navigateToTab, syncActiveTabUrl, tabs],
  );

  const closeAllTabs = useCallback(() => {
    if (tabs.length === 0) return;
    dispatch(resetWorkspaceTabs());
    router.push("/");
  }, [dispatch, router, tabs.length]);

  return {
    tabs,
    activeTabId,
    sectionColorOverrides,
    isDesktopTabs,
    openTab,
    openFormTab,
    closeFormTabAndReturn,
    activateTab,
    closeTab,
    closeOtherTabs,
    closeTabsToRight,
    closeAllTabs,
  };
}

export function useUpdateWorkspaceTabLabel() {
  const dispatch = useAppDispatch();
  return useCallback(
    (id: string, label: string) => {
      dispatch(updateWorkspaceTabLabel({ id, label }));
    },
    [dispatch],
  );
}

export function useUpdateWorkspaceTabColor() {
  const dispatch = useAppDispatch();
  return useCallback(
    (id: string, color: string | null, options?: { swapWithSections?: boolean }) => {
      dispatch(
        updateWorkspaceTabColor({
          id,
          color,
          swapWithSections: options?.swapWithSections,
        }),
      );
    },
    [dispatch],
  );
}
