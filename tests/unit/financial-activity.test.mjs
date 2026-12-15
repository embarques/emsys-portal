import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../..");

// Compile the feature modules with only the central HTTP boundary replaced.
function loadFeature(relative, apiClient) {
  const cache = new Map();
  function load(filename) {
    if (cache.has(filename)) return cache.get(filename).exports;
    const loadedModule = { exports: {} };
    cache.set(filename, loadedModule);
    const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    function localRequire(specifier) {
      if (specifier === "@/lib/api/axios") return { axiosInstance: {} };
      if (specifier === "@/lib/api/client") return { apiClient };
      if (specifier.startsWith("@/") || specifier.startsWith(".")) {
        const target = specifier.startsWith("@/") ? path.join(root, "src", specifier.slice(2)) : path.resolve(path.dirname(filename), specifier);
        if (target.endsWith(".json")) return JSON.parse(fs.readFileSync(target, "utf8"));
        return load(fs.existsSync(`${target}.ts`) ? `${target}.ts` : path.join(target, "index.ts"));
      }
      return require(specifier);
    }
    new Function("require", "module", "exports", source)(localRequire, loadedModule, loadedModule.exports);
    return loadedModule.exports;
  }
  return load(path.join(root, relative));
}


test("pending activity defaults to all dates and keeps filters on the server",()=>{
 const api=loadFeature("src/lib/accounting/financial-activity/api.ts",{});
 const empty={employee:"",branch:"",method:"",from:"",through:"",minimum:"",age:""};const base=api.buildActivitySearch(empty,2);
 assert.deepEqual(base.filters,[]);assert.deepEqual(base.pagination,{page:2,limit:40});
 const filtered=api.buildActivitySearch({...empty,employee:"12",branch:"3",method:"CHECK",minimum:"0",age:"7"},1);
 assert.ok(filtered.filters.some(filter=>filter.field==="employee.id"&&filter.operator==="eq"&&filter.value===12));
 assert.ok(filtered.filters.some(filter=>filter.field==="branch.id"&&filter.operator==="eq"&&filter.value===3));
 assert.ok(filtered.filters.some(filter=>filter.field==="outstandingAmount"&&filter.value===0));
 assert.ok(filtered.filters.some(filter=>filter.field==="ageDays"&&filter.value===7));
});
test("payment methods and employees get stable color codes", () => {
 const display=loadFeature("src/lib/accounting/financial-activity/display.ts",{});
 assert.match(display.getPaymentMethodBadgeClass("CASH"),/emerald/);
 assert.equal(display.getPaymentMethodBadgeClass("credit_card"),display.getPaymentMethodBadgeClass("CREDIT-CARD"));
 assert.equal(display.getPaymentMethodBadgeClass("CHEQUE"),display.getPaymentMethodBadgeClass("CHECK"));
 assert.match(display.getPaymentMethodBadgeClass("UNKNOWN"),/muted/);
 assert.equal(display.getEmployeeBadgeClass(7),display.getEmployeeBadgeClass(7));
 assert.notEqual(display.getEmployeeBadgeClass(7),display.getEmployeeBadgeClass(8));
 assert.match(display.getEmployeeBadgeClass(undefined),/muted/);
});
test("ordinary new journal omits historical period selection and its date",async()=>{
 const calls=[];const api=loadFeature("src/lib/accounting/daily-income/api.ts",{post:async(url,body)=>{calls.push([url,body]);return{success:true,data:{id:"68f800000000000000000001",transactionType:"SALES",transactionAmount:10}};}});
 await api.createDailyIncomeJournal({id:123,date:"2020-01-01",status:"CLOSED",branch:{id:3},currency:"USD",rate:1},{transactionType:"SALES",amount:"10",accountId:4,accountName:"Income",accountType:"REVENUE",paymentMethodName:"CASH",refNumberMode:"system"});
 assert.equal(calls[0][0],"/journals");assert.equal("incomeStatementId" in calls[0][1],false);assert.equal("incomeStatement" in calls[0][1],false);assert.equal("date" in calls[0][1],false);assert.deepEqual(calls[0][1].branch,{id:3});
});
test("central clearing retains method-specific endpoint and immutable status direction",async()=>{
 const calls=[];const api=loadFeature("src/lib/accounting/financial-activity/api.ts",{put:async(...args)=>{calls.push(args);return{success:true};}});
 await api.clearFinancialPayment({id:"journal",paymentId:"payment",paymentMethod:{name:"CHECK"},clearingStatus:"OUTSTANDING"});
 assert.deepEqual(calls,[["/checks/payment",{status:"CLEARED"}]]);
 assert.equal(api.clearingAction({paymentId:"payment",paymentMethod:{name:"CHECK"},clearingStatus:"CLEARED"}),undefined);
});


test("invoice list requests have a deadline and propagate cancellation on both endpoints", async () => {
 const calls=[];
 const api=loadFeature("src/lib/invoices/api/invoices-api.ts", {
   get:async (...args)=>{calls.push(args);return {success:true,data:[],total:0};},
   post:async (...args)=>{calls.push(args);return {success:true,data:[],total:0};},
 });
 const controller=new AbortController();
 await api.fetchInvoices({},controller.signal);
 await api.fetchInvoices({search:{field:"invoice",value:"123"}},controller.signal);
 assert.equal(calls.length,2);
 for(const args of calls){const config=args.at(-1);assert.equal(config.timeout,60000);assert.equal(config.signal,controller.signal);}
});

function loadWorkspaceRegistry(inventoryEnabled, complaintsEnabled = false){
 const filename=path.join(root,"src/lib/layout/workspace-registry.ts");
 const source=ts.transpileModule(fs.readFileSync(filename,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
 const components=new Map();
 function boundary(specifier){
   if(specifier==="@/lib/inventory/feature") return {isInventoryEnabled:()=>inventoryEnabled};
   if(specifier==="@/lib/complaints/feature") return {isComplaintsEnabled:()=>complaintsEnabled};
   if(specifier.includes("-workspace")){if(!components.has(specifier)) components.set(specifier,new Proxy({}, {get:(target,name)=>target[name]??(target[name]=function Workspace(){return String(name);})}));return components.get(specifier);}
   return {};
 }
 const loaded={exports:{}};
 new Function("require","module","exports",source)(boundary,loaded,loaded.exports);
 return {registry:loaded.exports,components};
}

test("the Complaints flag controls desktop workspace registration", () => {
  const href = "/complaints?view=12";
  const disabled = loadWorkspaceRegistry(false).registry;
  assert.equal(disabled.isWorkspaceRoute(href), false);
  assert.equal(disabled.resolveWorkspaceComponent(href), null);

  const { registry: enabled, components } = loadWorkspaceRegistry(false, true);
  assert.equal(enabled.isWorkspaceRoute(href), true);
  assert.equal(enabled.resolveWorkspaceComponent(href), components.get("@/components/complaints/complaints-workspace").ComplaintsWorkspace);
});

test("inventory workspace tabs are unregistered while inventory is hidden", () => {
 const {registry}=loadWorkspaceRegistry(false);
 for(const href of ["/inventory/items","/inventory/receipts","/inventory/dispatches","/inventory/pending-transactions","/inventory/suppliers","/inventory/workflow"]){
   assert.equal(registry.isWorkspaceRoute(href),false);
   assert.equal(registry.resolveWorkspaceComponent(href),null);
 }
 assert.equal(registry.isWorkspaceRoute("/accounting/pending-financial-activity"),true);
});

test("accounting and inventory pending transactions open separate desktop workspace tabs", () => {
 const {registry,components}=loadWorkspaceRegistry(true);
 assert.equal(registry.isWorkspaceRoute("/accounting/pending-financial-activity"),true);
 assert.equal(registry.isWorkspaceRoute("/inventory/pending-transactions"),true);
 assert.equal(registry.resolveWorkspaceComponent("/inventory/pending-transactions?tab=9"),components.get("@/components/inventory/pending-inventory-workspace").PendingInventoryWorkspace);
 assert.equal(registry.resolveWorkspaceComponent("/accounting/pending-financial-activity?tab=8"),components.get("@/components/accounting/financial-activity-workspace").FinancialActivityWorkspace);
});

test("reconciliation keeps expense verification separate from cash handovers and clearing", () => {
 const workflow=loadFeature("src/lib/accounting/financial-activity/workflow.ts",{});
 const cash={id:"activity",journalId:"journal",transactionType:"PAYMENT",paymentMethod:{name:"CASH"}};
 const handover={id:"handover",type:"HANDED_OVER",amount:10};
 assert.deepEqual(workflow.reconciliationActions(cash,[]),["HANDED_OVER"]);
 assert.deepEqual(workflow.reconciliationActions(cash,[handover]),["HANDED_OVER","VERIFIED","REJECTED"]);
 assert.deepEqual(workflow.pendingHandovers([handover,{type:"VERIFIED",handoverId:"handover"}]),[]);
 assert.deepEqual(workflow.reconciliationActions({...cash,transactionType:"EXPENSE"},[handover]),["VERIFIED"]);
 assert.deepEqual(workflow.reconciliationActions({...cash,paymentMethod:{name:"CHECK"}},[]),[]);
 assert.deepEqual(workflow.reconciliationActions({...cash,journalId:undefined},[]),[]);
 assert.deepEqual(workflow.reconciliationActions(cash,[{type:"REVERSED"}]),[]);
});

test("generic reversals exclude invoice lifecycle, inventory, loans and unlinked payments", () => {
 const workflow=loadFeature("src/lib/accounting/financial-activity/workflow.ts",{});
 for(const transactionType of ["INITIAL-PAYMENT","VOID","INVENTORY","LOAN","LOAN-PAYMENT","UNKNOWN"])
  assert.equal(workflow.canReverseFinancialActivity({journalId:"journal",transactionType}),false);
 assert.equal(workflow.canReverseFinancialActivity({journalId:"journal",transactionType:"PAYMENT"}),true);
 assert.equal(workflow.canReverseFinancialActivity({transactionType:"PAYMENT"}),false);
});

test("current period lookup uses branch scope and cancellation without a browser date",async()=>{
 const calls=[];
 const api=loadFeature("src/lib/accounting/daily-income/api.ts",{get:async(...args)=>{calls.push(args);return{data:{id:9,status:"ACTIVE",businessDate:"2026-11-01",periodStart:"2026-11-01T04:00:00Z",periodEnd:"2026-11-02T05:00:00Z",timezone:"America/New_York"}};}});
 const controller=new AbortController();
 const statement=await api.fetchCurrentIncomeStatement(3,controller.signal);
 assert.equal(calls[0][0],"/income-statements/current?branchId=3");
 assert.equal(calls[0][1].signal,controller.signal);
 assert.equal(statement.date,"2026-11-01");
 assert.equal(statement.periodEnd,"2026-11-02T05:00:00Z");
 assert.equal(statement.status,"OPEN");
});

test("handover and reversal forms reject missing recipients, nonpositive amounts and empty reasons", () => {
 const {activityFormSchema}=loadFeature("src/lib/accounting/financial-activity/schemas.ts",{});
 const values={type:"HANDED_OVER",amount:"10",from:[{id:1,name:"Sender"}],to:[{id:2,name:"Receiver"}],reference:"",handover:""};
 assert.equal(activityFormSchema.safeParse(values).success,true);
 assert.equal(activityFormSchema.safeParse({...values,to:values.from}).success,false);
 assert.equal(activityFormSchema.safeParse({...values,to:[]}).success,false);
 assert.equal(activityFormSchema.safeParse({...values,amount:"0"}).success,false);
 assert.equal(activityFormSchema.safeParse({...values,type:"REVERSED"}).success,false);
 assert.equal(activityFormSchema.safeParse({...values,type:"REVERSED",reference:"Duplicate receipt"}).success,true);
});


test("pending transaction routes require their own section permissions", () => {
 const { permissionForPath } = loadFeature("src/lib/auth/page-permissions.ts", {});
 assert.deepEqual(permissionForPath("/inventory/pending-transactions"), { name: "canListInventoryDispatch", resourceType: "inventory_dispatch" });
 assert.deepEqual(permissionForPath("/accounting/pending-financial-activity"), { name: "canViewJournal", resourceType: "journal" });
});
