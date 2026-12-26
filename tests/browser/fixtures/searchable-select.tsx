import { WorkflowStepper } from "@/components/forms/workflow-stepper";
import { InvoiceWizardStepper, resolveInvoiceWizardLayout, type InvoiceWizardStep } from "@/components/invoices/invoice-wizard-stepper";
import { useState } from "react";
import { InvoiceNumberModeFields } from "@/components/invoices/invoice-number-switch";

import { createRoot } from "react-dom/client";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useFormEnterNavigation } from "@/hooks/use-form-enter-navigation";
import { OrderCommentsEditor } from "@/components/orders/order-comments-editor";
import type { OrderCommentFormValues } from "@/lib/orders/types";
import { DailyIncomeFixture, DailyIncomeWizardFixture } from "./daily-income";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CustomerPartySelect } from "@/components/customers/customer-party-select";
import type { Customer } from "@/lib/customers/types";
import { AddressAutocompleteInput } from "@/components/addresses/address-autocomplete-input";
import { BrowserFixtureProviders } from "./browser-fixture-providers";

function NumberModeFixture() {
  const [autoGenerate, setAutoGenerate] = useState(true);
  const [number, setNumber] = useState("");
  const navigate = useFormEnterNavigation();
  return <form onKeyDown={navigate} onSubmit={(event) => event.preventDefault()}>
    <InvoiceNumberModeFields id="test-number" autoGenerate={autoGenerate} invoiceNumber={number}
      canUseManualNumber={document.documentElement.dataset.manualAllowed !== "false"}
      generatedInvoiceNumber={document.documentElement.dataset.generatedNumber ?? ""}
      disabled={document.documentElement.dataset.modeDisabled === "true"}
      onModeChange={setAutoGenerate} onInvoiceNumberChange={setNumber} />
    <input id="after-number" />
    <output id="number-value">{number}</output>
  </form>;
}

function AddressFixture() {
  const [value, setValue] = useState("");
  const navigate = useFormEnterNavigation();
  return <form onKeyDown={navigate} onSubmit={(event) => event.preventDefault()}>
    <AddressAutocompleteInput id="address" value={value} onValueChange={setValue}
      onPlaceSelected={(place) => setValue(place.address1)} />
    <input id="apartment" />
  </form>;
}

const customerQueryClient = new QueryClient();
function CustomerFixture() {
  const [sender, setSender] = useState<Customer>();
  const navigate = useFormEnterNavigation();
  return <QueryClientProvider client={customerQueryClient}>
    <form onKeyDown={navigate} onSubmit={(event) => event.preventDefault()}>
      <div data-customer-scroll style={{ height: 360, overflowY: "auto" }}>
      <div style={{ minHeight: 1200 }}>
      <CustomerPartySelect id="sender" partyType="sender" required value={sender?.id ?? ""}
        selectedCustomer={sender} onValueChange={(_id, customer) => setSender(customer)} />
      <CustomerPartySelect id="receiver" partyType="receiver" value="" onValueChange={() => {}} />
      <input id="after-party" />
      <button type="button" onClick={(event) => { event.currentTarget.textContent = "Responsive"; }}>Outside control</button>
      </div>
      </div>
    </form>
  </QueryClientProvider>;
}

function PickupCommentsFixture() {
  const [comments, setComments] = useState<OrderCommentFormValues[]>([]);
  const navigate = useFormEnterNavigation();
  return (
    <form onKeyDown={navigate} onSubmit={(event) => event.preventDefault()}>
      <input id="before-comments" autoFocus />
      <OrderCommentsEditor quickEntry={document.documentElement.dataset.quickEntry === "true"} comments={comments} onChange={setComments} />
      <button type="submit" id="save">Save</button>
      <button type="button" id="new-record" onClick={() => setComments([])}>New</button>
      <output id="comments-value">{JSON.stringify(comments)}</output>
    </form>
  );
}

function PickupReferenceFixture() {
  const [value, setValue] = useState("");
  const [changes, setChanges] = useState(0);
  const navigate = useFormEnterNavigation();
  return <form onKeyDown={navigate} onSubmit={(event) => event.preventDefault()}>
    <SearchableSelect id="branch" autoFocus defaultOpen value={value}
      requireSelectionInteraction advanceFocusOnSelect={false}
      placeholder="No pickup reference"
      options={[{ value: "", label: "No pickup reference" }, { value: "pickup-1", label: "Pickup one" }, { value: "pickup-2", label: "Pickup two" }]}
      onValueChange={(next) => { setValue(next); setChanges((count) => count + 1); }} />
    <input id="sender" />
    <output id="value">{value}</output><output id="changes">{changes}</output>
  </form>;
}

function Fixture() {
  const [value, setValue] = useState("NY");
  const [changes, setChanges] = useState(0);
  const navigate = useFormEnterNavigation();
  return (
    <form onKeyDown={navigate} onSubmit={(event) => event.preventDefault()}>
      <input id="first" />
      <SearchableSelect
        id="branch" value={value} required
        options={[{ value: "NY", label: "NY" }, { value: "RD", label: "RD" }]}
        onValueChange={(next) => { setValue(next); setChanges((count) => count + 1); }}
      />
      <SearchableSelect id="plain" searchable={false} value="NY"
        options={[{ value: "NY", label: "NY" }, { value: "RD", label: "RD" }]}
        onValueChange={() => {}} />
      <input id="last" />
      <button type="submit">Save</button>
      <output id="value">{value}</output><output id="changes">{changes}</output>
    </form>
  );
}

const mobileBranches = Array.from({ length: 120 }, (_, index) => ({
  value: String(index + 1),
  label: index === 119 ? "Unique destination" : `Branch ${index + 1}`,
}));

function MobileSearchFixture() {
  const [value, setValue] = useState("");
  return (
    <form>
      <SearchableSelect id="branch" value={value} onValueChange={setValue}
        options={mobileBranches} placeholder="Select a branch" searchPlaceholder="Find a branch" mobileSheet />
    </form>
  );
}

function WorkflowStepperFixture() {
  const traversable = document.documentElement.dataset.traverse === "true";
  const [prerequisitesValid, setPrerequisitesValid] = useState(false);
  const [step, setStep] = useState(traversable ? 1 : 3);
  const [invoiceStep, setInvoiceStep] = useState<InvoiceWizardStep>(3);
  return <>
    <WorkflowStepper step={step} steps={[{ id: 1, label: "Sender" }, { id: 2, label: "Receivers" }, { id: 3, label: "Date and purpose" }]}
      canSelectStep={traversable ? (id) => id <= 2 || prerequisitesValid : undefined}
      onSelectStep={setStep} ariaLabel="Appointment steps" progressLabel="Step 3 of 3" goToStepLabel={(label) => `Go to ${label}`} />
    {traversable ? <button type="button" onClick={() => setPrerequisitesValid((current) => !current)}>Toggle prerequisites</button> : null}
    <InvoiceWizardStepper step={invoiceStep} layout={resolveInvoiceWizardLayout({ requireDailyIncomeRegistration: false })}
      onSelectStep={setInvoiceStep} />
  </>;
}

const fixtureQueryClient = new QueryClient({defaultOptions: {queries: {retry: false}}});
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={fixtureQueryClient}><BrowserFixtureProviders>{
  document.documentElement.dataset.fixture === "number-mode" ? <NumberModeFixture /> :
  document.documentElement.dataset.fixture === "mobile-search" ? <MobileSearchFixture /> :
  document.documentElement.dataset.fixture === "pickup-reference" ? <PickupReferenceFixture /> :
  document.documentElement.dataset.fixture === "stepper" ? <WorkflowStepperFixture /> :
  document.documentElement.dataset.fixture === "wizard" ? <DailyIncomeWizardFixture /> :
  document.documentElement.dataset.fixture === "comments" ? <PickupCommentsFixture /> :
    document.documentElement.dataset.fixture === "address" ? <AddressFixture /> :
    document.documentElement.dataset.fixture === "customer" ? <CustomerFixture /> :
    document.documentElement.dataset.fixture === "statement" ? <DailyIncomeFixture /> :
      document.documentElement.dataset.fixture === "transaction" ? <DailyIncomeFixture transaction /> : <Fixture />}</BrowserFixtureProviders></QueryClientProvider>,
);
