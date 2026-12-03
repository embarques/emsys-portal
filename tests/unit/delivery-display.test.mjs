import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require=createRequire(import.meta.url);
const root=path.resolve(import.meta.dirname,"../..");
const invoiceId="68f800000000000000000001";
const row={id:1,barcodeId:"65f000000000000000000001",number:"BARCODE-1",invoiceId,invoiceNumber:"000123",description:"Box",routeRate:61.25,tripNumber:1,status:{id:6,name:"CONDUCE"},container:{name:"64-26"},route:{id:"route-1",name:"2026-12-02_Truck 1_Supervisor"},receiver:{name:"Receiver",province:"Santiago",address1:"Calle 1",apartment:"",city:"Santiago",zipcode:"",phones:[]}};
function tableCells(html) {
 return Array.from(html.matchAll(/<td\b[^>]*>(.*?)<\/td>/gs), match => match[1].replace(/<[^>]+>/g, "").trim());
}
function loadComponent(relative){
 const cache=new Map();
 const block=({children})=>React.createElement("div",null,children);
 const stubs={
  "@/components/pickup-delivery-routes/route-worklist":{RouteWorklist:({children})=>children("me")},
  "@/components/deliveries/delivery-balance-amount":{DeliveryRowBalance:()=>null},
  "@/components/phones/table-phone-cell":{TablePhoneCell:()=>null},
  "@/lib/i18n":{useTranslation:()=>({t:(key)=>({"deliveries.columns.city":"City","deliveries.columns.invoice":"Invoice #","deliveries.columns.status":"Status"}[key]??key)})},
  "@/lib/deliveries/hooks/use-deliver-invoice":{useDeliveryAccess:()=>({canList:true,canDeliver:false,canPrint:false,companyId:"company",actorId:"actor"})},
  "@/lib/table/hooks/use-catalog-table":{useCatalogTable:({defaultSort})=>({items:[row],total:1,isLoading:false,isError:false,hasActiveFilters:false,sort:defaultSort,pagination:{page:1},onSortChange:()=>{},selection:{selectedIds:[],selectedRows:[],pageRowIds:[],allPageSelected:false,setSelectedIds:()=>{},toggle:()=>{},toggleAll:()=>{}}})},
  "@/components/app-shell/catalog-table-toolbar":{CatalogTablePagination:()=>null,CatalogTableToolbar:()=>null},
  "@/components/app-shell/page-header":{PageHeader:()=>null},
  "@/components/ui/card":{Card:block,CardHeader:block,CardContent:block},
  "@/components/ui/button":{Button:({children,...props})=>React.createElement("button",props,children)},
  "@/lib/api/axios":{normalizeApiError:()=>({message:"error"})},
  "@/lib/deliveries/api/assigned-deliveries-api":{fetchAssignedDeliveryBarcodesPage:()=>{}},
  "@/lib/query/query-keys":{queryKeys:{deliveries:{assignedPage:()=>[]}}},
  "@/components/deliveries/delivery-action-notice":{DeliveryActionNotice:()=>null},
  "@/components/deliveries/deliver-dialog":{DeliverDialog:()=>null},
  "@/components/deliveries/delivery-view-sheet":{DeliveryViewSheet:()=>null},
  "@/components/invoices/invoice-print-signatures-dialog":{InvoicePrintSignaturesDialog:()=>null},
  "@/lib/barcodes/display":{formatBarcodeDeliveryRoute:(route)=>route?.name||"—",formatBarcodeTripNumber:(trip,container)=>trip&&container?.name?`${String(trip).padStart(2,"0")}-${container.name}`:"—"},
 };
 function load(filename){
  if(cache.has(filename))return cache.get(filename).exports;
  const loadedModule={exports:{}};cache.set(filename,loadedModule);
  const output=ts.transpileModule(fs.readFileSync(filename,"utf8"),{fileName:filename,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
  function resolve(name) {
    if (name === "@/components/app-shell/catalog-table-toolbar") {
      return { ...load(path.join(root, "src/components/app-shell/catalog-table-toolbar.tsx")), ...stubs[name] };
    }
    if (stubs[name]) return stubs[name];
    if (name.startsWith("@/") || name.startsWith(".")) {
      const base = name.startsWith("@/") ? path.join(root, "src", name.slice(2)) : path.resolve(path.dirname(filename), name);
      if (base.endsWith(".json")) return require(base);
      return load(fs.existsSync(base + ".ts") ? base + ".ts" : base + ".tsx");
    }
    return require(name);
  }
  new Function("require","module","exports",output)(resolve,loadedModule,loadedModule.exports);return loadedModule.exports;
 }
 return load(path.join(root,relative));
}

test("desktop and mobile delivery rows show the business invoice number and omit redundant status",()=>{
 const {DeliveriesWorkspace}=loadComponent("src/components/deliveries/deliveries-workspace.tsx");
 const html=renderToStaticMarkup(React.createElement(DeliveriesWorkspace));
 assert.match(html,/Invoice #/);
 assert.match(html,/>000123</);
 assert.ok(tableCells(html).some(text => /^61[.,]25$/.test(text)));
 assert.match(html,/<dd[^>]*>61[.,]25<\/dd>/);
 assert.match(html,/deliveries\.columns\.route/);
 assert.ok(tableCells(html).includes("2026-12-02_Truck 1_Supervisor"));
 assert.match(html,/<dd[^>]*>2026-12-02_Truck 1_Supervisor<\/dd>/);
 assert.ok(tableCells(html).includes("01-64-26"));
 assert.match(html,/<dd[^>]*>01-64-26<\/dd>/);
 assert.doesNotMatch(html,/CONDUCE|>Status</);
 assert.doesNotMatch(html,new RegExp(invoiceId));
});

test("a missing invoice number never displays the technical ObjectID instead",()=>{
 const {DeliveryMobileRow}=loadComponent("src/components/deliveries/delivery-mobile-row.tsx");
 const html=renderToStaticMarkup(React.createElement(DeliveryMobileRow,{row:{...row,invoiceNumber:undefined},canDeliver:false,onDeliver:()=>{}}));
 assert.doesNotMatch(html,new RegExp(invoiceId));
 assert.doesNotMatch(html,/CONDUCE/);
});

test("delivery filters use the invoice number and do not offer the fixed status",()=>{
 const {ASSIGNED_DELIVERY_TABLE_FILTER_FIELDS}=loadComponent("src/lib/deliveries/filter-fields.ts");
 assert.ok(ASSIGNED_DELIVERY_TABLE_FILTER_FIELDS.some(({field})=>field==="invoice.number"));
 assert.ok(!ASSIGNED_DELIVERY_TABLE_FILTER_FIELDS.some(({field})=>field==="status.name"||field==="invoice.id"));
});

test("an unavailable route rate displays a dash rather than zero",()=>{
 const {formatDeliveryRate}=loadComponent("src/lib/deliveries/types.ts");
 for(const value of [undefined,NaN,Infinity,0,-1])assert.equal(formatDeliveryRate(value),"—");
 assert.match(formatDeliveryRate(61.25),/^61[.,]25$/);
});

test("deliveries default to city sorting and render city rather than province in the list", () => {
 const {DEFAULT_ASSIGNED_DELIVERY_SORT}=loadComponent("src/lib/deliveries/types.ts");
 assert.equal(DEFAULT_ASSIGNED_DELIVERY_SORT,"receiver.address.city:asc,invoice.number:asc,number:asc");
 const original=row.receiver;
 row.receiver={...original,city:"CITY ONLY",province:"PROVINCE ONLY"};
 try {
  const {DeliveriesWorkspace}=loadComponent("src/components/deliveries/deliveries-workspace.tsx");
  const html=renderToStaticMarkup(React.createElement(DeliveriesWorkspace));
  assert.ok(tableCells(html).includes("CITY ONLY"));
  assert.match(html,/>CITY ONLY<\/h3>/);
  assert.ok(!tableCells(html).includes("PROVINCE ONLY"));
  assert.doesNotMatch(html,/<select/);
  assert.match(html, /<th\b[^>]*aria-sort="ascending"[^>]*>(?:(?!<\/th>)[\s\S])*?>City</);
  assert.equal(html.match(/aria-sort="/g)?.length,14,"every Deliveries column is sortable");
 } finally {row.receiver=original;}
});
