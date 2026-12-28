import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import ts from "typescript";

const output = ts.transpileModule(fs.readFileSync("src/lib/accounting/daily-income/journal-editability.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const loadedModule = { exports: {} };
new Function("exports", output)(loadedModule.exports);
const { canReverseJournal } = loadedModule.exports;
const journal = (overrides = {}) => ({
  id: "j1",
  transactionType: "EXPENSE",
  reconciliationStatus: "OUTSTANDING",
  version: 1,
  allowedActions: { edit: true, correct: true, note: true },
  ...overrides,
});

test("reversal requires its own capability even with a stale void grant", () => {
  assert.equal(canReverseJournal(journal({ allowedActions: { void: true, reverse: true } })), true);
  assert.equal(canReverseJournal(journal({ allowedActions: { reverse: true } })), true);
  assert.equal(canReverseJournal(journal({ allowedActions: { void: true } })), false);
  assert.equal(canReverseJournal(journal()), false);
});

test("Generic cancellation never bypass dedicated lifecycles or inactive records", () => {
 for(const extra of [{transactionType:"INITIAL-PAYMENT"},{transactionType:"INVENTORY"},{transactionType:"LOAN-PAYMENT"},{transactionType:"LOAN-DECREASE"},{sourceSystem:"legacy-api"},{reversalOf:"offset"},{transactionStatus:"VOIDED"},{pendingChange:true},{version:undefined},{version:1.5},{version:Infinity},{reconciliationStatus:undefined},{reconciliationStatus:"NOT_REQUIRED"}]) {
  const row=journal({...extra,allowedActions:{edit:false,correct:true,void:true,reverse:true}});
  assert.equal(canReverseJournal(row),false,JSON.stringify(extra));
 }
});
