import { AddTransactionWizard } from "@/components/accounting/add-transaction-wizard";
import { createEmptyEmployeeForm, type Employee } from "@/lib/employees/types";
import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DailyIncomeStatementForm } from "@/components/accounting/daily-income-statement-form";
import { DailyIncomeTransactionForm } from "@/components/accounting/daily-income-transaction-form";
import { FormKeyboardNavigation } from "@/components/forms/form-keyboard-navigation";
import type { Branch } from "@/lib/branches/types";
import type { ChartAccount, DailyIncomeJournalValues, JournalTransactionType } from "@/lib/accounting/daily-income/types";
import { getTransactionFormSteps, type TransactionFormStep } from "@/lib/accounting/daily-income/transaction-workflow";
import type { Invoice } from "@/lib/invoices/types";

const branches = [{ id: 1, code: "NY", name: "New York" }, { id: 2, code: "RD", name: "Dominican Republic" }] as Branch[];
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const accounts = [
  { id: 1, name: "CASH ON HAND", displayName: "Cash", type: "ASSET", systemAccount: true },
  { id: 2, name: "Expenses", displayName: "Expenses", type: "EXPENSE" },
  { id: 3, name: "Sales", displayName: "Sales", type: "REVENUE" },
  { id: 4, name: "Bank", displayName: "Bank", type: "BANK" },
  { id: 5, name: "Settlement", displayName: "Settlement", type: "BANK", parentAccount: { id: 4, name: "Bank" } },
  { id: 6, name: "Reserve", displayName: "Reserve", type: "BANK", parentAccount: { id: 4, name: "Bank" } },
] as ChartAccount[];
const paymentMethods = [{ id: 1, name: "CASH" }, { id: 2, name: "CHECK" }, { id: 3, name: "ZELLE" }];
const statementDefaults = { date: "2026-10-10", branchId: 1, branchCode: "NY", branchName: "New York", currency: "USD", rate: 1 };

export function DailyIncomeFixture({ transaction = false }: { transaction?: boolean }) {
  const [submitted, setSubmitted] = useState(0);
  const [step, setStep] = useState<TransactionFormStep | undefined>(
    document.documentElement.dataset.step as TransactionFormStep | undefined,
  );
  const [defaults] = useState<DailyIncomeJournalValues>(() => ({
    transactionType: (document.documentElement.dataset.transactionType ?? "EXPENSE") as JournalTransactionType,
    amount: document.documentElement.dataset.transactionType === "INITIAL-PAYMENT" ? 0 : 25, refNumber: "", description: "", employeeId: 1, employeeName: "Maria",
    ...(document.documentElement.dataset.ready === "true" ? { invoiceId: "test-invoice", invoiceNumber: "80430", invoiceCost: 100, invoiceBalance: 100, inventoryDirection: "dispatched" as const, inventoryHolderEmployees: [{ id: 1, name: "Maria" }], inventoryItemId: "test-item", inventoryItemName: "Tape", inventoryQuantity: 1, inventoryUnitPrice: 25, inventoryTotal: 25 } : {}),
    accountId: 2, accountName: "Expenses", sourceAccountId: 1, sourceAccountName: "Cash",
    paymentMethodId: 1, paymentMethodName: "CASH",
  }));
  return (
    <QueryClientProvider client={client}>
      <FormKeyboardNavigation />
      {transaction ? <>
        <DailyIncomeTransactionForm
          quickEntry={document.documentElement.dataset.quickEntry === "true"}
          formId="transaction" transactionType={defaults.transactionType} initialValues={defaults}
          activeStep={step} onStepChange={setStep}
          onContinue={() => {
            const steps = getTransactionFormSteps(defaults.transactionType);
            setStep(steps[steps.indexOf(step ?? "assignment") + 1] ?? "review");
          }}
          employees={[]} accounts={accounts} bankAccounts={[accounts[3]]} invoices={[]}
          paymentMethods={paymentMethods} statementBranchId={1} onSubmit={() => { setSubmitted((n) => n + 1); }}
        />
        <button id="save" form="transaction" type="submit">Save</button>
      </> : <DailyIncomeStatementForm branches={branches} initialValues={statementDefaults}
        isSubmitting={false} onCancel={() => {}} onSubmit={() => setSubmitted((n) => n + 1)} />}
      <output id="submitted">{submitted}</output>
      <output id="step">{step}</output>
    </QueryClientProvider>
  );
}

const wizardInvoices = [{
  invoiceId: "inv-1", invoiceNumber: "80430", lineItems: [], cost: 200, discount: 20, amountPaid: 50, balance: 130,
  sender: { name: "Ana Sender", phones: [] }, receiver: { name: "Luis Receiver", phones: [] },
}] as unknown as Invoice[];

const wizardEmployees = [
  { ...createEmptyEmployeeForm(), id: 1, name: "Maria", department: "Office", title: "Clerk", active: true, branch: branches[0] },
  { ...createEmptyEmployeeForm(), id: 2, name: "Alex", department: "Office", title: "Clerk", active: true, branch: branches[0] },
] as Employee[];

export function DailyIncomeWizardFixture() {
  const [wizardPaymentMethods, setWizardPaymentMethods] = useState(paymentMethods);
  const [submitted, setSubmitted] = useState(0);
  const [submittedValues, setSubmittedValues] = useState<DailyIncomeJournalValues | null>(null);
  return <QueryClientProvider client={client}>
    <AddTransactionWizard open presentation="tab" mode="add" employees={wizardEmployees}
      statementBranchId={1} accounts={accounts} bankAccounts={[accounts[3], accounts[4], accounts[5]]} invoices={wizardInvoices} paymentMethods={wizardPaymentMethods} isSubmitting={false}
      onSubmit={async (values) => { setSubmittedValues(values); setSubmitted(n => n + 1); }} onCancel={() => {}} />
    <output id="submitted">{submitted}</output>
    <output id="submitted-values" hidden>{JSON.stringify(submittedValues)}</output>
    <button type="button" onClick={() => setWizardPaymentMethods((methods) => methods.map((method) => ({ ...method })))}>Refresh payment methods</button>
  </QueryClientProvider>;
}
