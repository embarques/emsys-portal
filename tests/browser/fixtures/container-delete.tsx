import { useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { ContainerDeleteDialog } from "@/components/containers/container-delete-dialog";
import type { Container } from "@/lib/containers/types";

const client = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
});

const target: Container = {
  id: 10,
  name: "C-10",
  containerNumber: "MSCU10",
} as Container;

function Harness() {
  const [open, setOpen] = useState(true);
  return (
    <ContainerDeleteDialog
      targets={open ? [target] : null}
      isDeleting={false}
      onOpenChange={(next) => setOpen(next)}
      onConfirmDelete={async () => {
        const host = window as Window & { deleteConfirmed?: number };
        host.deleteConfirmed = (host.deleteConfirmed ?? 0) + 1;
        setOpen(false);
      }}
    />
  );
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <Harness />
  </QueryClientProvider>,
);
