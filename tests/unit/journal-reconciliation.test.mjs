import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
import ts from "typescript";
const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../..");
function loader(apiClient = {}) {
 const cache = new Map();
 function load(relative) {
  const filename = path.isAbsolute(relative) ? relative : path.join(root,relative);
  if(cache.has(filename)) return cache.get(filename).exports;
  const loadedModule = {exports:{}}; cache.set(filename,loadedModule);
  const source = ts.transpileModule(fs.readFileSync(filename,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
  function localRequire(id) {
   if(id === "@/lib/api/client") return {apiClient};
   if(id === "@/lib/api/axios") return {axiosInstance:{}};
   if(id.startsWith("@/") || id.startsWith(".")) {
    const file=id.startsWith("@/") ? path.join(root,"src",id.slice(2)) : path.resolve(path.dirname(filename),id);
    if(file.endsWith(".json")) return JSON.parse(fs.readFileSync(file,"utf8"));
    return load(fs.existsSync(file+".ts") ? file+".ts" : path.join(file,"index.ts"));
   }
   return require(id);
  }
  new Function("require","module","exports",source)(localRequire,loadedModule,loadedModule.exports);
  return loadedModule.exports;
 }
 return load;
}
const leaves = nodes => nodes.flatMap(node => "field" in node ? [node] : leaves(node.filters));
test("pending search is server paginated, all dates, with immutable Outstanding scope", () => {
 const {buildJournalSearchBody} = loader()("src/lib/accounting/daily-income/journal-search.ts");
 const body=buildJournalSearchBody({incomeStatementId:0,pending:true,page:3,limit:50});
 assert.equal(body.operator,"and");
 assert.deepEqual(body.pagination,{page:3,limit:50,offset:100});
 assert.deepEqual(leaves(body.filters),[{field:"reconciliationStatus",operator:"eq",value:"OUTSTANDING"},{field:"transactionStatus",operator:"notIn",value:["VOIDED","REVERSED"]}]);
});

test("clearance scope is independent of reconciliation and cannot be bypassed with user OR filters", () => {
 const {buildJournalSearchBody} = loader()("src/lib/accounting/daily-income/journal-search.ts");
 const body=buildJournalSearchBody({pendingClearance:true,page:2,limit:50,filterRows:[
  {id:"1",join:"or",field:"clearanceStatus",operator:"eq",value:"CLEARED"},
  {id:"2",join:"or",field:"reconciliationStatus",operator:"eq",value:"RECONCILED"},
 ]});
 assert.equal(body.operator,"and");
 const paths=[];
 function findScope(nodes,path) {
  for (const node of nodes) {
   if ("filters" in node) findScope(node.filters,[...path,node.operator]);
   else if(node.field==="clearanceStatus"&&node.value==="OUTSTANDING") paths.push(path);
  }
 }
 findScope(body.filters,[body.operator]);
 assert.equal(paths.length,1);
 assert.ok(paths[0].every(operator=>operator==="and"));
 assert.ok(!leaves(body.filters).some(f=>f.field==="incomeStatement.id"));
 assert.ok(leaves(body.filters).some(f=>f.field==="clearanceStatus"&&f.operator==="eq"&&f.value==="OUTSTANDING"));
 assert.ok(leaves(body.filters).some(f=>f.field==="transactionStatus"&&f.operator==="notIn"&&Array.isArray(f.value)&&f.value.includes("VOIDED")&&f.value.includes("REVERSED")));
 assert.deepEqual(body.pagination,{page:2,limit:50,offset:50});
});

test("clearance action requires explicit server eligibility independently of reconciliation", () => {
 const {isJournalQueueActionable} = loader()("src/lib/accounting/daily-income/journal-queue.ts");
 const row={clearanceStatus:"OUTSTANDING",reconciliationStatus:"RECONCILED",allowedActions:{clear:true}};
 assert.equal(isJournalQueueActionable(row,"clearance"),true);
 assert.equal(isJournalQueueActionable(row,"reconciliation"),false);
 assert.equal(isJournalQueueActionable({...row,allowedActions:undefined},"clearance"),false);
 assert.equal(isJournalQueueActionable({...row,allowedActions:{clear:false}},"clearance"),false);
 assert.equal(isJournalQueueActionable({...row,clearanceStatus:"CLEARED"},"clearance"),false);
 assert.equal(isJournalQueueActionable({...row,clearanceStatus:"NOT_REQUIRED"},"clearance"),false);
 assert.equal(isJournalQueueActionable({...row,reversedAt:"2026-11-04"},"clearance"),false);
 assert.equal(isJournalQueueActionable({...row,reconciliationStatus:"OUTSTANDING",clearanceStatus:"CLEARED"},"reconciliation"),true);
 assert.equal(isJournalQueueActionable({...row,reconciliationStatus:"OUTSTANDING",clearanceStatus:"OUTSTANDING"},"reconciliation"),true);
});

test("queue block reasons explain why a row cannot be processed", () => {
 const {getJournalQueueBlockReason} = loader()("src/lib/accounting/daily-income/journal-queue.ts");
 const row={clearanceStatus:"OUTSTANDING",reconciliationStatus:"RECONCILED",allowedActions:{clear:true}};
 assert.equal(getJournalQueueBlockReason(row,"clearance"),null);
 assert.equal(getJournalQueueBlockReason({...row,allowedActions:undefined},"clearance"),"notAuthorized");
 assert.equal(getJournalQueueBlockReason({...row,allowedActions:{clear:false}},"clearance"),"notAuthorized");
 assert.equal(getJournalQueueBlockReason({...row,clearanceStatus:"CLEARED"},"clearance"),"notOutstanding");
 assert.equal(getJournalQueueBlockReason({...row,transactionStatus:"VOIDED"},"clearance"),"inactive");
 assert.equal(getJournalQueueBlockReason(row,"reconciliation"),"notOutstanding");
 assert.equal(getJournalQueueBlockReason({...row,reconciliationStatus:"OUTSTANDING"},"reconciliation"),null);
 assert.equal(getJournalQueueBlockReason({...row,reconciliationStatus:"OUTSTANDING",clearanceStatus:"CLEARED"},"reconciliation"),null);
 assert.equal(getJournalQueueBlockReason({...row,reconciliationStatus:"OUTSTANDING",clearanceStatus:"NOT_REQUIRED"},"reconciliation"),null);
});

test("clearance fields and explicit false action grants survive journal normalization", async () => {
 const api=loader({post:async()=>({total:1,data:[{id:"id",transactionType:"PAYMENT",transactionAmount:80,clearanceStatus:"CLEARED",clearedAt:"2026-11-04T18:00:00Z",clearedBy:{id:1,name:"Admin"},allowedActions:{edit:false,clear:false},reconciliationStatus:"OUTSTANDING"}]})})("src/lib/accounting/daily-income/api.ts");
 const {items:[row]}=await api.fetchDailyIncomeJournals({pendingClearance:true,page:1,limit:50});
 assert.equal(row.clearanceStatus,"CLEARED");
 assert.equal(row.reconciliationStatus,"OUTSTANDING");
 assert.equal(row.allowedActions.edit,false);
 assert.equal(row.allowedActions.clear,false);
 assert.equal(row.clearedBy.name,"Admin");
});

test("unverified voided originals keep NOT_REQUIRED for both clearance and reconciliation", async () => {
 const api=loader({post:async()=>({total:1,data:[{id:"id",transactionType:"PAYMENT",transactionAmount:80,transactionStatus:"VOIDED",clearanceStatus:"NOT_REQUIRED",reconciliationStatus:"NOT_REQUIRED"}]})})("src/lib/accounting/daily-income/api.ts");
 const {items:[row]}=await api.fetchDailyIncomeJournals({incomeStatementId:1,page:1,limit:50});
 assert.equal(row.clearanceStatus,"NOT_REQUIRED");
 assert.equal(row.reconciliationStatus,"NOT_REQUIRED");
});

test("clearance command and badge use their own endpoint and filter with a stable request ID", async () => {
 const calls=[];
 const api=loader({post:async(url,body)=>{calls.push([url,body]);return{data:[],total:3};}})("src/lib/accounting/daily-income/reconciliation-api.ts");
 const command={requestId:"stable-clearance-request",ids:["j1"]};
 await api.clearJournals(command); await api.clearJournals(command);
 assert.equal(await api.fetchOutstandingJournalCount(undefined,"clearance"),3);
 assert.deepEqual(calls.slice(0,2),[["/journals/clear",command],["/journals/clear",command]]);
 assert.deepEqual(calls[2][1].filters,[
  {field:"clearanceStatus",operator:"eq",value:"OUTSTANDING"},
  {field:"transactionStatus",operator:"notIn",value:["VOIDED","REVERSED"]},
  {field:"transactionType",operator:"neq",value:"REVERSAL"},
 ]);
 assert.equal(calls[2][1].pagination.limit,1);
});
test("daily filters preserve closeout, leading-zero check numbers and numeric coercion", () => {
 const {buildJournalSearchBody} = loader()("src/lib/accounting/daily-income/journal-search.ts");
 const body=buildJournalSearchBody({incomeStatementId:42,page:2,limit:50,filterRows:[
  {id:"1",join:"and",field:"paymentReference",operator:"startsWith",value:"000"},
  {id:"2",join:"or",field:"transactionAmount",operator:"gte",value:"25.5"},
  {id:"3",join:"and",field:"employee.id",operator:"eq",value:"73"},
  {id:"4",join:"and",field:"employee.id",operator:"startsWith",value:"007"},
 ]});
 const filters=leaves(body.filters);
 assert.ok(filters.some(f=>f.field==="incomeStatement.id"&&f.value===42));
 assert.ok(filters.some(f=>f.field==="paymentReference"&&f.value==="000"));
 assert.ok(filters.some(f=>f.field==="transactionAmount"&&f.value===25.5));
 assert.ok(filters.some(f=>f.field==="employee.id"&&f.operator==="eq"&&f.value===73));
 assert.ok(filters.some(f=>f.field==="employee.id"&&f.operator==="startsWith"&&f.value==="007"));
 assert.equal(body.operator,"and");
});
test("journal pages use requested server page rather than a 500-row browser slice", async () => {
 const calls=[];
 const api=loader({post:async(url,body)=>{calls.push([url,body]);return{total:1200,data:[{id:"id",transactionType:"PAYMENT",transactionAmount:25,reconciliationStatus:"OUTSTANDING",autoReconciled:false}]};}})("src/lib/accounting/daily-income/api.ts");
 const page=await api.fetchDailyIncomeJournals({incomeStatementId:42,page:4,limit:50});
 assert.equal(calls.length,1);
 assert.equal(calls[0][1].pagination.page,4);
 assert.equal(calls[0][1].pagination.limit,50);
 assert.equal(page.items.length,1);
 assert.equal(page.total,1200);
 assert.equal(page.items[0].reconciliationStatus,"OUTSTANDING");
});
test("summary, selection and reconciliation use canonical journal endpoints", async () => {
 const calls=[];
 const api=loader({post:async(url,body)=>{calls.push([url,body]);return{data:[],total:7};}})("src/lib/accounting/daily-income/reconciliation-api.ts");
 await api.fetchJournalSummary({ids:["one","two"]});
 const command={requestId:"6f1c2a0e-6c55-4c1e-9a3e-2d1f0b7c9e11",ids:["one","two"]};
 await api.reconcileJournals(command); await api.reconcileJournals(command);
 assert.equal(await api.fetchOutstandingJournalCount(),7);
 assert.deepEqual(calls.slice(0,3),[["/journals/summary",{ids:["one","two"]}],["/journals/reconcile",command],["/journals/reconcile",command]]);
 assert.equal(calls[3][1].pagination.limit,1);
 assert.deepEqual(calls[3][1].filters,[{field:"reconciliationStatus",operator:"eq",value:"OUTSTANDING"},{field:"transactionStatus",operator:"notIn",value:["VOIDED","REVERSED"]}]);
});
test("auto approval uses only the explicit journal permission for every transaction",()=>{
 const {getAutoClearPermission,isAutoClearEligible}=loader()("src/lib/accounting/daily-income/auto-clear.ts");
 for(const transactionType of ["INITIAL-PAYMENT","PAYMENT","SALES","EXPENSE","DISCOUNT","SURCHARGE","TRANSFER","INVENTORY","LOAN"]) {
  assert.equal(isAutoClearEligible({transactionType,amount:0,paymentMethodName:"CASH"}),true);
  assert.deepEqual(getAutoClearPermission("CASH"),{name:"canReconcileJournal",resourceType:"journal"});
 }
});

test("financial auto-clear uses the explicit clearance permission, independently of reconciliation", () => {
 const {getPaymentClearancePermission,isBankInvoicePayment}=loader()("src/lib/accounting/daily-income/auto-clear.ts");
 assert.deepEqual(getPaymentClearancePermission(),{name:"canClearJournal",resourceType:"journal"});
 assert.equal(isBankInvoicePayment({transactionType:"PAYMENT",paymentMethodName:"ZELLE"}),true);
 assert.equal(isBankInvoicePayment({transactionType:"INITIAL-PAYMENT",paymentMethodName:"CHECK"}),true);
 assert.equal(isBankInvoicePayment({transactionType:"PAYMENT",paymentMethodName:"CASH"}),false);
 assert.equal(isBankInvoicePayment({transactionType:"EXPENSE",paymentMethodName:"ZELLE"}),false);
});

test("bank invoice payments never auto-reconcile on save", () => {
 const {isAutoClearEligible}=loader()("src/lib/accounting/daily-income/auto-clear.ts");
 assert.equal(isAutoClearEligible({transactionType:"PAYMENT",paymentMethodName:"ZELLE",amount:20}),false);
 assert.equal(isAutoClearEligible({transactionType:"INITIAL-PAYMENT",paymentMethodName:"CHECK",amount:20}),false);
 assert.equal(isAutoClearEligible({transactionType:"PAYMENT",paymentMethodName:"CASH",amount:20}),true);
});

test("financial clearance stays off by default and follows creation only when explicitly requested", async () => {
 const {createJournalWithClearance}=loader()("src/lib/accounting/daily-income/create-journal-with-clearance.ts");
 const journal={id:"new-entry",clearanceStatus:"OUTSTANDING",reconciliationStatus:"OUTSTANDING"};
 const commands=[];
 const dependencies={canClear:true,canReconcile:true,newRequestId:()=>"fixed-request",create:async()=>{commands.push("create");return journal;},clear:async command=>{commands.push(["clear",command]);return {data:{cleared:["new-entry"],clearedAt:"2026-11-11T18:00:00Z"}};},reconcile:async command=>{commands.push(["reconcile",command]);return {data:{reconciled:["new-entry"],reconciledAt:"2026-11-11T18:00:01Z"}};}};
 const input={statement:{id:1},values:{transactionType:"PAYMENT",paymentMethodName:"ZELLE",amount:20,autoClear:true}};
 assert.equal(await createJournalWithClearance(input,dependencies),journal);
 assert.deepEqual(commands,["create"]);
 commands.length=0;
 const result=await createJournalWithClearance({...input,values:{...input.values,clearPaymentOnSave:true}},dependencies);
 assert.equal(result.clearanceStatus,"CLEARED");
 assert.equal(result.reconciliationStatus,"RECONCILED");
 assert.deepEqual(commands,["create",["clear",{requestId:"fixed-request",ids:["new-entry"]}]]);
});

test("confirmed bank clearance reconciles without a standalone grant or request", async () => {
 const {createJournalWithClearance}=loader()("src/lib/accounting/daily-income/create-journal-with-clearance.ts");
 const journal={id:"entry",clearanceStatus:"OUTSTANDING",reconciliationStatus:"OUTSTANDING"};
 const input={statement:{id:1},values:{transactionType:"PAYMENT",paymentMethodName:"ZELLE",amount:20,clearPaymentOnSave:true}};
 let reconciles=0;
 const base={canClear:true,canReconcile:true,newRequestId:()=>"id",create:async()=>journal,reconcile:async()=>{reconciles++;return {data:{reconciled:["entry"],reconciledAt:"t"}};}};
 const unconfirmed=await createJournalWithClearance(input,{...base,clear:async()=>({data:{cleared:[],clearedAt:"t"}})});
 assert.equal(unconfirmed.reconciliationStatus,"OUTSTANDING");
 assert.equal(reconciles,0);
 const withoutGrant=await createJournalWithClearance(input,{...base,canReconcile:false,clear:async()=>({data:{cleared:["entry"],clearedAt:"t"}})});
 assert.equal(withoutGrant.clearanceStatus,"CLEARED");
 assert.equal(withoutGrant.reconciliationStatus,"RECONCILED");
 assert.equal(reconciles,0);
 const failed=await createJournalWithClearance(input,{...base,clear:async()=>({data:{cleared:["entry"],clearedAt:"t"}}),reconcile:async()=>{throw new Error("Network failure");}});
 assert.equal(failed.clearanceStatus,"CLEARED");
 assert.equal(failed.reconciliationStatus,"RECONCILED");
 assert.equal(reconciles,0);
});

test("clearance failure keeps the saved journal and never retries creation", async () => {
 const {createJournalWithClearance}=loader()("src/lib/accounting/daily-income/create-journal-with-clearance.ts");
 let creates=0, clears=0;
 const journal={id:"saved-entry",clearanceStatus:"OUTSTANDING"};
 const input={statement:{id:1},values:{transactionType:"PAYMENT",paymentMethodName:"ZELLE",amount:20,clearPaymentOnSave:true}};
 const dependencies={canClear:true,canReconcile:true,newRequestId:()=>"fixed-request",create:async()=>{creates++;return journal;},clear:async()=>{clears++;throw new Error("Network failure");},reconcile:async()=>{throw new Error("Must not reconcile an uncleared payment");}};
 assert.equal(await createJournalWithClearance(input,dependencies),journal);
 assert.equal(creates,1);
 assert.equal(clears,1);
 await assert.rejects(createJournalWithClearance(input,{...dependencies,canClear:false}),/permission/);
 assert.equal(creates,1);
 await assert.rejects(createJournalWithClearance(input,{...dependencies,create:async()=>{throw new Error("Create failed");}}),/Create failed/);
 assert.equal(clears,1);
});

test("bank income and expenses clear instead of auto-reconciling on creation", async () => {
 const {isBankTransaction,isAutoClearEligible}=loader()("src/lib/accounting/daily-income/auto-clear.ts");
 const {createJournalWithClearance}=loader()("src/lib/accounting/daily-income/create-journal-with-clearance.ts");
 for (const transactionType of ["SALES","EXPENSE"]) {
  for (const paymentMethodName of ["ZELLE","CHECK","DEPOSIT","WIRE","DEBIT-CARD","CREDIT-CARD"]) {
   assert.equal(isBankTransaction({transactionType,paymentMethodName}),true);
   assert.equal(isAutoClearEligible({transactionType,paymentMethodName,amount:20}),false);
  }
  assert.equal(isAutoClearEligible({transactionType,paymentMethodName:"CASH",amount:20}),true);
  const calls=[];
  const journal={id:"bank-entry",clearanceStatus:"OUTSTANDING",reconciliationStatus:"OUTSTANDING"};
  const dependencies={canClear:true,canReconcile:true,newRequestId:()=>"id",create:async()=>{calls.push("create");return journal;},clear:async()=>{calls.push("clear");return {data:{cleared:[journal.id],clearedAt:"t"}};},reconcile:async()=>{calls.push("reconcile");return {data:{reconciled:[journal.id],reconciledAt:"t"}};}};
  const input={statement:{id:1},values:{transactionType,paymentMethodName:"ZELLE",amount:20}};
  await createJournalWithClearance(input,dependencies);
  assert.deepEqual(calls,["create"]);
  calls.length=0;
  const cleared=await createJournalWithClearance({...input,values:{...input.values,clearPaymentOnSave:true}},dependencies);
  assert.deepEqual(calls,["create","clear"]);
  assert.equal(cleared.clearanceStatus,"CLEARED");
 }
});

test("batch selection locks payment method only; mixed money accounts stay allowed", () => {
 const {
  getJournalBatchSelectionKey,
  getJournalBatchSelectionBlockReason,
  resolveJournalMoneyAccount,
 } = loader()("src/lib/accounting/daily-income/journal-batch-selection.ts");
 const cashLoanIssue = {
  transactionType: "LOAN",
  paymentMethod: { id: 1, name: "CASH" },
  sourceAccount: { id: 10, name: "Cash drawer A", type: "ASSET" },
  accounts: [
   { id: 7, name: "LOAN RECEIVABLE", type: "LOAN", debit: 100, credit: 0 },
   { id: 10, name: "Cash drawer A", type: "ASSET", debit: 0, credit: 100 },
  ],
 };
 const cashLoanPayment = {
  transactionType: "LOAN-PAYMENT",
  paymentMethod: { id: 1, name: "CASH" },
  sourceAccount: { id: 10, name: "Cash drawer A", type: "ASSET" },
  accounts: [
   { id: 10, name: "Cash drawer A", type: "ASSET", debit: 40, credit: 0 },
   { id: 7, name: "LOAN RECEIVABLE", type: "LOAN", debit: 0, credit: 40 },
  ],
 };
 const bankLoanPayment = {
  ...cashLoanPayment,
  sourceAccount: { id: 22, name: "Chase", type: "BANK" },
  accounts: [
   { id: 22, name: "Chase", type: "BANK", debit: 40, credit: 0 },
   { id: 7, name: "LOAN RECEIVABLE", type: "LOAN", debit: 0, credit: 40 },
  ],
 };
 const zelleReceipt = {
  transactionType: "PAYMENT",
  paymentMethod: { id: 4, name: "ZELLE" },
  paymentAccount: { id: 22, name: "Chase", type: "BANK" },
  accounts: [{ id: 22, name: "Chase", type: "BANK", debit: 50, credit: 0 }],
 };

 assert.equal(resolveJournalMoneyAccount(cashLoanIssue)?.id, 10);
 assert.equal(resolveJournalMoneyAccount(cashLoanPayment)?.id, 10);
 assert.equal(resolveJournalMoneyAccount(zelleReceipt)?.id, 22);

 const key = getJournalBatchSelectionKey(cashLoanIssue);
 assert.equal(getJournalBatchSelectionBlockReason(key, cashLoanPayment), null);
 assert.equal(getJournalBatchSelectionBlockReason(key, bankLoanPayment), null);
 assert.equal(getJournalBatchSelectionBlockReason(key, {...cashLoanPayment, sourceAccount:undefined}), null);
 assert.equal(getJournalBatchSelectionBlockReason(getJournalBatchSelectionKey({...cashLoanIssue, sourceAccount:undefined}), cashLoanPayment), null);
 assert.equal(getJournalBatchSelectionBlockReason(key, zelleReceipt), "paymentMethod");
});

test("reconciliation breakdown splits loan issues and loan payments under other", () => {
 const { summarizeJournalBreakdown } = loader()("src/lib/accounting/daily-income/journal-classification.ts");
 const t = (key) => key;
 const rows = summarizeJournalBreakdown([
  {
   id: "loan-1",
   date: "2026-11-17",
   transactionType: "LOAN",
   amount: 100,
   currency: "USD",
   refNumber: "L-1",
   sourceAccount: { id: 10, name: "Cash drawer A", type: "ASSET" },
   accounts: [
    { id: 7, name: "LOAN RECEIVABLE", type: "LOAN", debit: 100, credit: 0 },
    { id: 10, name: "Cash drawer A", type: "ASSET", debit: 0, credit: 100 },
   ],
  },
  {
   id: "loan-2",
   date: "2026-11-17",
   transactionType: "LOAN-PAYMENT",
   amount: 40,
   currency: "USD",
   refNumber: "LP-1",
   sourceAccount: { id: 10, name: "Cash drawer A", type: "ASSET" },
   accounts: [
    { id: 10, name: "Cash drawer A", type: "ASSET", debit: 40, credit: 0 },
    { id: 7, name: "LOAN RECEIVABLE", type: "LOAN", debit: 0, credit: 40 },
   ],
  },
 ], t);
 assert.equal(rows.length, 1);
 assert.equal(rows[0].income.amount, 0);
 assert.equal(rows[0].expenses.amount, 0);
 assert.equal(rows[0].other.amount, 140);
 assert.deepEqual(rows[0].netByAccount, []);
 const loans = rows[0].other.children.find((child) => child.id === "group:loans");
 assert.ok(loans);
 assert.deepEqual(
  loans.children.map((child) => [child.id, child.amount, child.entries[0]?.account]),
  [
   ["loan:issued", 100, "Cash drawer A"],
   ["loan:payment", 40, "Cash drawer A"],
  ],
 );
});

test("reconciliation breakdown nets income by money account within a payment method", () => {
 const { summarizeJournalBreakdown } = loader()("src/lib/accounting/daily-income/journal-classification.ts");
 const { rollupJournalSummary } = loader()("src/lib/accounting/daily-income/reconciliation-api.ts");
 const t = (key) => key;
 const rows = summarizeJournalBreakdown([
  {
   id: "pay-a",
   transactionType: "PAYMENT",
   amount: 80,
   currency: "USD",
   paymentMethod: { id: 1, name: "CASH" },
   paymentAccount: { id: 10, name: "Cash drawer A", type: "ASSET" },
   accounts: [{ id: 10, name: "Cash drawer A", type: "ASSET", debit: 80, credit: 0 }],
  },
  {
   id: "pay-b",
   transactionType: "PAYMENT",
   amount: 40,
   currency: "USD",
   paymentMethod: { id: 1, name: "CASH" },
   paymentAccount: { id: 11, name: "Cash drawer B", type: "ASSET" },
   accounts: [{ id: 11, name: "Cash drawer B", type: "ASSET", debit: 40, credit: 0 }],
  },
  {
   id: "exp-a",
   transactionType: "EXPENSE",
   amount: 15,
   currency: "USD",
   paymentMethod: { id: 1, name: "CASH" },
   sourceAccount: { id: 10, name: "Cash drawer A", type: "ASSET" },
   accounts: [{ id: 33, name: "Supplies", type: "EXPENSE", debit: 15, credit: 0 }],
  },
 ], t);
 assert.equal(rows[0].net, 105);
 assert.deepEqual(
  rows[0].netByAccount.map((row) => [row.accountId, row.accountName, row.income, row.expenses, row.net]),
  [
   [10, "Cash drawer A", 80, 15, 65],
   [11, "Cash drawer B", 40, 0, 40],
  ],
 );

 const rolled = rollupJournalSummary([
  { currency: "USD", accountId: 10, accountName: "Cash drawer A", income: 80, expenses: 15, net: 65, count: 2 },
  { currency: "USD", accountId: 10, accountName: "Renamed drawer A", income: 20, expenses: 0, net: 20, count: 1 },
  { currency: "USD", accountId: 11, accountName: "Cash drawer B", income: 40, expenses: 0, net: 40, count: 1 },
 ]);
 assert.deepEqual(rolled.totals, [{ currency: "USD", income: 140, expenses: 15, net: 125, count: 4 }]);
 assert.deepEqual(
  rolled.accountsByCurrency.get("USD").map((row) => [row.accountId, row.accountName, row.net]),
  [
   [10, "Cash drawer A", 85],
   [11, "Cash drawer B", 40],
  ],
 );
});


test("both queues and badges exclude inactive journals without filtering a downloaded page", async () => {
 const {buildJournalSearchBody,outstandingJournalQueueFilters}=loader()("src/lib/accounting/daily-income/journal-search.ts");
 for(const queue of ["reconciliation","clearance"]) {
  const body=buildJournalSearchBody({pending:queue==="reconciliation",pendingClearance:queue==="clearance",page:1,limit:40});
  assert.deepEqual(leaves(body.filters),outstandingJournalQueueFilters(queue));
  assert.equal(leaves(body.filters).some(f=>f.field==="transactionType"&&f.value==="REVERSAL"&&f.operator==="neq"),queue==="clearance");
 }
});

test("correction posts one atomic replacement and preserves identity after an uncertain failure", async () => {
 const calls=[];
 const api=loader({post:async(url,body)=>{
  calls.push({url,body});
  if(calls.length===1) throw new Error("connection lost after commit");
  return {success:true,data:{replacement:{id:"replacement",transactionType:"SALES",transactionAmount:105}}};
 }})("src/lib/accounting/daily-income/journal-correction-api.ts");
 const correct=api.createJournalCorrector();
 const input={journal:{id:"original",version:7},statement:{id:9,date:"2026-11-21",currency:"USD",rate:1},values:{transactionType:"SALES",amount:105,description:"Correct amount",paymentMethodName:"CASH",accountId:400,accountName:"Other income",autoClear:true,autoReconcile:true,clearPaymentOnSave:true}};
 await assert.rejects(correct(input,"Receipt amount"),/connection lost/);
 const result=await correct(input,"Receipt amount");
 assert.equal(result.id,"replacement");
 assert.equal(calls.length,2);
 assert.equal(calls[0].url,"/journals/original/correct");
 assert.deepEqual(calls[0],calls[1]);
 assert.equal(calls[0].body.expectedVersion,7);
 assert.equal(calls[0].body.reason,"Receipt amount");
 assert.ok(calls[0].body.requestId);
 assert.equal(calls[0].body.replacement.autoClear,undefined);
 assert.equal(calls[0].body.replacement.autoReconcile,undefined);
 assert.equal(calls[0].body.replacement.clearPaymentOnSave,undefined);
});

test("correction rejects missing acknowledgments instead of reporting a saved transaction", async () => {
 const {createJournalCorrector}=loader({post:async()=>({success:true,data:{}})})("src/lib/accounting/daily-income/journal-correction-api.ts");
 await assert.rejects(createJournalCorrector()({journal:{id:"j1",version:1},statement:{id:9,currency:"USD",rate:1},values:{transactionType:"SALES",amount:10,paymentMethodName:"CASH"}},"Fix amount"));
});

test("lifecycle writes refresh queues, badges, closeouts and the linked invoice without refreshing catalogs", async () => {
 const {invalidateJournalLifecycle}=loader()("src/lib/accounting/daily-income/journal-lifecycle-cache.ts");
 const keys=[
  ["accounting","journals",{},"company-a"],
  ["accounting","journal-summary","company-a"],
  ["accounting","outstanding-journal-count","company-a","clearance"],
  ["accounting","pending-journals","company-a"],
  ["accounting","journal","j1"],
  ["accounting","income-statement-summary-total",9],
  ["accounting","checks-outstanding"],
  ["accounting","accounts",{}],
  ["accounting","payment-methods"],
  ["accounting","pending-journals","company-b"],
  ["customers","list"],
 ];
 const refreshed=[];
 const requests=[];
 await invalidateJournalLifecycle({invalidateQueries:async input=>{
  requests.push(input);
  if(input.predicate) refreshed.push(...keys.filter(queryKey=>input.predicate({queryKey})));
 }},"company-a",{id:"j1",invoiceId:"invoice-1"});
 for(const key of keys.slice(0,7)) assert.ok(refreshed.includes(key),JSON.stringify(key));
 for(const key of keys.slice(7)) assert.ok(!refreshed.includes(key),JSON.stringify(key));
 assert.ok(requests.some(input=>JSON.stringify(input.queryKey)==='["invoices","detail","invoice-1"]'));
});

test("cancellation never hard-deletes and missing acknowledgment remains unconfirmed", async () => {
 const calls=[];
 const {applyJournalLifecycle}=loader({post:async(url,body)=>{calls.push({url,body});return {success:true,data:{id:"offset"}};}})("src/lib/accounting/daily-income/lifecycle-api.ts");
 for(const action of ["void","reverse"]) {
  await applyJournalLifecycle({id:"j1",action,requestId:"same-uuid",reason:"Duplicate",expectedVersion:2});
  assert.equal(calls.at(-1).url,`/journals/j1/${action}`);
  assert.equal(calls.at(-1).body.expectedVersion,2);
 }
 const missing=loader({post:async()=>({success:true})})("src/lib/accounting/daily-income/lifecycle-api.ts");
 await assert.rejects(missing.applyJournalLifecycle({id:"j1",action:"reverse",requestId:"same-uuid",reason:"Duplicate",expectedVersion:2}),/The cancellation could not be confirmed/);
});


test("active offsets stay actionable for reconciliation but never bank clearance", () => {
 const load=loader();
 const {getJournalQueueBlockReason}=load("src/lib/accounting/daily-income/journal-queue.ts");
 const {normalizeJournal}=load("src/lib/accounting/daily-income/api.ts");
 const offset=normalizeJournal({id:"offset",transactionType:"REVERSAL",reversalOf:"original",transactionStatus:"ACTIVE",transactionAmount:-80,reconciliationStatus:"OUTSTANDING",clearanceStatus:"NOT_REQUIRED",paymentMethod:{name:"CHECK"},allowedActions:{clear:false},currency:"USD"});
 assert.equal(getJournalQueueBlockReason(offset,"reconciliation"),null);
 assert.equal(getJournalQueueBlockReason(offset,"clearance"),"inactive");
 assert.equal(getJournalQueueBlockReason({...offset,reconciliationStatus:"RECONCILED"},"reconciliation"),"notOutstanding");
 assert.equal(getJournalQueueBlockReason({...offset,transactionStatus:"REVERSED"},"reconciliation"),"inactive");
 const {summarizeJournalTotals,summarizeJournalBreakdown}=load("src/lib/accounting/daily-income/journal-classification.ts");
 assert.deepEqual(summarizeJournalTotals([offset]),[{currency:"USD",income:0,expenses:0,net:0,count:1}]);
 const breakdown=summarizeJournalBreakdown([offset],key=>key)[0];
 assert.equal(breakdown.other.children[0].entries.length,1);
 assert.equal(breakdown.other.amount,-80);
 assert.equal(breakdown.income.amount,0);
 assert.equal(breakdown.expenses.amount,0);
});

test("reconciliation statement groups invoice, receipt, and expense rows", () => {
 const { buildReconciliationStatement } = loader()("src/lib/accounting/daily-income/reconciliation-statement.ts");
 const [statement] = buildReconciliationStatement([
  {
   id: "inv-1",
   date: "2026-12-01",
   transactionType: "INITIAL-PAYMENT",
   amount: 130,
   currency: "USD",
   refNumber: "R-1",
   paymentMethod: { id: 1, name: "CASH" },
   invoice: { number: "491061", cost: 130, payment: 130, balance: 0 },
   accounts: [],
  },
  {
   id: "pay-1",
   date: "2026-12-01",
   transactionType: "PAYMENT",
   amount: 200,
   currency: "USD",
   refNumber: "R-2",
   paymentMethod: { id: 1, name: "CASH" },
   invoice: {
    number: "490474",
    balance: 120,
    sender: { id: "c1", name: "JOSE ARIAS MECANICO (90-26)" },
   },
   accounts: [],
  },
  {
   id: "exp-1",
   date: "2026-12-01",
   transactionType: "EXPENSE",
   amount: 40,
   currency: "USD",
   refNumber: "R-3",
   paymentMethod: { id: 1, name: "CASH" },
   accounts: [{ id: 9, name: "OFFICE", type: "EXPENSE", debit: 40, credit: 0 }],
  },
 ]);
 assert.deepEqual(statement.sections.map((section) => section.id), [
  "invoiceIncome",
  "receiptIncome",
  "expenses",
 ]);
 assert.equal(statement.sections[0].rows[0].invoiceNumber, "491061");
 assert.equal(statement.sections[0].totalCost, 130);
 assert.equal(statement.sections[0].totalPayment, 130);
 assert.equal(statement.sections[1].rows[0].account, "JOSE ARIAS MECANICO (90-26)");
 assert.equal(statement.sections[1].totalPayment, 200);
 assert.equal(statement.sections[1].totalBalance, 120);
 assert.equal(statement.totalIncome, 330);
 assert.equal(statement.totalInvoiced, 130);
 assert.equal(statement.totalExpenses, 40);
 assert.equal(statement.net, 290);
 assert.ok(Array.isArray(statement.netByAccount));
});

test("reconcile method steps order cash then bank methods and chunk at 200", () => {
 const { buildReconcileMethodSteps, chunkReconcileIds, RECONCILE_BATCH_LIMIT } = loader()(
  "src/lib/accounting/daily-income/reconcile-method-steps.ts",
 );
 const steps = buildReconcileMethodSteps([
  { id: "z1", paymentMethod: { name: "ZELLE" } },
  { id: "c1", paymentMethod: { name: "CASH" } },
  { id: "k1", paymentMethod: { name: "CHECK" } },
  { id: "n1", paymentMethod: null },
  { id: "c2", paymentMethod: { name: "CASH" } },
 ]);
 assert.deepEqual(steps.map((step) => step.methodKey), ["CASH", "CHECK", "ZELLE", ""]);
 assert.deepEqual(steps.map((step) => step.group), ["cash", "bank", "bank", "other"]);
 assert.deepEqual(steps[0].ids, ["c1", "c2"]);
 assert.equal(RECONCILE_BATCH_LIMIT, 200);
 assert.deepEqual(chunkReconcileIds(Array.from({ length: 201 }, (_, index) => String(index))).map((chunk) => chunk.length), [200, 1]);
});
