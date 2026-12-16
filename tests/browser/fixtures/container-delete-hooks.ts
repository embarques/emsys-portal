import { useMutation } from "@tanstack/react-query";

import type { Barcode } from "@/lib/barcodes/types";
import type { Container } from "@/lib/containers/types";
import type { BarcodeUpdate } from "@/lib/labels/api/barcodes-api";
import { FALLBACK_BARCODE_STATUS_OPTIONS } from "@/lib/labels/types";

type FixtureWindow = Window & {
  containerBarcodes?: Barcode[];
  pickerContainers?: Container[];
  containerCatalogError?: string;
  barcodeUpdateCalls?: BarcodeUpdate[][];
  failBarcodeUpdatesAfter?: number;
  deleteConfirmed?: number;
};

function host(): FixtureWindow {
  return window as FixtureWindow;
}

const defaultPickerContainers = [
  {
    id: 10,
    name: "C-10",
    containerNumber: "MSCU10",
  },
  {
    id: 20,
    name: "C-20",
    containerNumber: "MSCU20",
  },
  {
    id: 30,
    name: "C-30",
    containerNumber: "MSCU30",
  },
] as Container[];

export function useBarcodeStatusOptions() {
  return FALLBACK_BARCODE_STATUS_OPTIONS.map((option) => ({
    ...option,
    label: option.name,
  }));
}

export function useContainerPicker() {
  return {
    data: {
      items: host().pickerContainers ?? defaultPickerContainers,
      total: (host().pickerContainers ?? defaultPickerContainers).length,
      page: 1,
      limit: 200,
    },
    isLoading: false,
    isFetching: false,
    isError: false,
    error: null,
  };
}

export function useUpdateBarcodes() {
  return useMutation({
    mutationFn: async (updates: BarcodeUpdate[]) => {
      const calls = host().barcodeUpdateCalls ?? [];
      calls.push(updates);
      host().barcodeUpdateCalls = calls;

      const failAfter = host().failBarcodeUpdatesAfter;
      if (typeof failAfter === "number" && failAfter >= 0 && failAfter < updates.length) {
        // Simulate a partial write: earlier labels already moved, later ones fail.
        return updates.slice(0, failAfter).map((update) => ({
          id: update.id,
          barcodeId: update.barcodeId,
          number: update.payload.number,
          status: update.payload.status ?? null,
          container: update.payload.container ?? { id: 10, name: "C-10" },
          route: update.payload.route === null ? null : null,
          invoiceId: update.invoiceId,
        })) as Barcode[];
      }

      return updates.map((update) => ({
        id: update.id,
        barcodeId: update.barcodeId,
        number: update.payload.number,
        status: update.payload.status ?? null,
        container: update.payload.container ?? { id: 10, name: "C-10" },
        route: update.payload.route === null ? null : null,
        invoiceId: update.invoiceId,
      })) as Barcode[];
    },
  });
}

export async function fetchAllBarcodesByContainers() {
  const { containerCatalogError } = host();
  if (containerCatalogError) throw new Error(containerCatalogError);
  return host().containerBarcodes ?? [];
}

export function useWorkspaceTabQueriesEnabled() {
  return true;
}

export function useWorkspaceTabPortalContainer() {
  return typeof document !== "undefined" ? document.body : null;
}

export function useIsWorkspaceTabActive() {
  return true;
}
