import { CustomerForm } from "@/components/customers/customer-form";
import { FormTabShell } from "@/components/forms/form-tab-shell";
import { customerToFormValues } from "@/lib/customers/types";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { WorkspaceTabScope } from "@/lib/layout/workspace-tab-scope";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CustomerTableAddressCell } from "@/components/customers/customer-addresses-sheet";
import { CustomerViewSheet } from "@/components/customers/customer-view-sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import { customer } from "./customer-address-edit-state";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
});

function Fixture() {
  const [viewOpen, setViewOpen] = useState(false);
  if (window.customerAddressFixture.fullForm) {
    const values = customerToFormValues(customer());
    values.phones = [{ type: "mobile", number: "2025550123", isPrimary: true }];
    values.addresses = values.addresses.filter(address => address.isPrimary);
    return <><div style={{height:250}} /><FormTabShell title="Edit customer"><CustomerForm initialValues={values} isEditing submitLabel="Save changes"
      onSubmit={() => { window.customerAddressFixture.submissions = (window.customerAddressFixture.submissions ?? 0) + 1; }}
      onCancel={() => { window.customerAddressFixture.cancelled = true; }} /></FormTabShell></>;
  }
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <main className="mx-auto max-w-3xl p-6">
          <table>
            <tbody>
              <tr
                onClick={() => window.customerAddressFixture.rowClicks++}
                onDoubleClick={() => window.customerAddressFixture.rowDoubleClicks++}
              >
                <td className="w-80 p-3">
                  <CustomerTableAddressCell customer={customer()} />
                </td>
              </tr>
            </tbody>
          </table>
          <button type="button" onClick={() => setViewOpen(true)}>View customer</button>
          <CustomerViewSheet
            customer={customer()}
            open={viewOpen}
            onOpenChange={setViewOpen}
            onEdit={() => {}}
            onDelete={() => {}}
          />
        </main>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
function BackgroundDialogFixture() {
  const [active, setActive] = useState(true);
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null);
  return <>
    <div hidden={!active}>
      <WorkspaceTabScope tabId="origin" isActive={active} portalContainer={portalContainer}>
        <Dialog open><DialogContent><DialogTitle>Origin dialog</DialogTitle>
          <button onClick={() => setActive(false)}>Open customer editor</button>
        </DialogContent></Dialog>
        <div ref={setPortalContainer} />
      </WorkspaceTabScope>
    </div>
    <div hidden={active}><Fixture /><button onClick={() => setActive(true)}>Return to origin</button></div>
  </>;
}
createRoot(document.getElementById("root")!).render(window.customerAddressFixture.hiddenDialog ? <BackgroundDialogFixture /> : <Fixture />);
