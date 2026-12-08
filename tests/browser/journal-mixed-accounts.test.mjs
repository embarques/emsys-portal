import assert from "node:assert/strict";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {chromium} from "@playwright/test";
import webpackPackage from "next/dist/compiled/webpack/webpack.js";

async function openFixture(page) {
 await page.route("http://emsys.test/**", route => route.fulfill({contentType:"text/html",body:'<div id="root"></div>'}));
 await page.goto("http://emsys.test/");
}

test("reconciliation stays single-select; clearance batches mixed accounts across pages",async()=>{
 const directory=await mkdtemp(path.join(tmpdir(),"emsys-journal-browser-"));
 let browser;
 try {
  const fixtures=path.resolve("tests/browser/fixtures");
  const compiler=webpackPackage.webpack({mode:"development",devtool:false,
   plugins:[new webpackPackage.webpack.DefinePlugin({"process.env":JSON.stringify({NODE_ENV:"development"})})],
   entry:path.join(fixtures,"journal-reconciliation.tsx"),output:{path:directory,filename:"fixture.js"},
   resolve:{extensions:[".tsx",".ts",".js"],alias:{
    "@/lib/accounting/daily-income/hooks$":path.join(fixtures,"journal-auth.ts"),
    "@/lib/auth/hooks/use-auth$":path.join(fixtures,"journal-auth.ts"),
    "@/lib/store/hooks$":path.join(fixtures,"journal-auth.ts"),
    "@/lib/api/client$":path.join(fixtures,"journal-api.ts"),
    "@/lib/i18n$":path.join(fixtures,"journal-i18n.ts"),
    "@/lib/layout/hooks/use-workspace-tabs$":path.join(fixtures,"journal-workspace-tabs.ts"),
    "@/components/app-shell/feedback-provider$":path.join(fixtures,"journal-feedback.ts"),
    "next/navigation$":path.join(fixtures,"journal-navigation.ts"),
    "@":path.resolve("src")}},
   module:{rules:[{test:/\.tsx?$/,exclude:/node_modules/,use:path.join(fixtures,"typescript-loader.cjs")}]}
  });
  await new Promise((resolve,reject)=>compiler.run((error,stats)=>error||stats?.hasErrors()?reject(error??new Error(stats.toString({all:false,errors:true}))):resolve()));
  await new Promise(resolve=>compiler.close(resolve));
  browser=await chromium.launch({headless:true});
  const script=await readFile(path.join(directory,"fixture.js"),"utf8");
  for(const width of [1280,390]) {
    const reconcilePage=await browser.newPage({viewport:{width,height:900}});
    await openFixture(reconcilePage);
    await reconcilePage.evaluate(()=>{window.failApproval=true;});
    await reconcilePage.addScriptTag({content:script});
    await reconcilePage.getByRole("checkbox",{name:"Select TXN-A1",exact:true}).check();
    await reconcilePage.getByRole("button",{name:"common.actions.next",exact:true}).click();
    const nextReconcile=reconcilePage.getByRole("checkbox",{name:"Select TXN-A2",exact:true});
    await nextReconcile.focus();
    await reconcilePage.keyboard.press("Space");
    assert.equal(await nextReconcile.isChecked(),true);
    assert.equal(await reconcilePage.getByRole("checkbox",{name:"Select TXN-A1",exact:true}).count(),0);
    await reconcilePage.waitForFunction(()=>window.journalCalls.some(call=>call.url==="/journals/summary"&&call.body.ids?.length===1&&call.body.ids[0]==="650000000000000000000003"));
    await reconcilePage.getByRole("button",{name:"common.actions.actions",exact:true}).click();
    await reconcilePage.getByRole("menuitem",{name:"accounting.journalReconciliation.reconcileSelected",exact:true}).click();
    await reconcilePage.getByRole("heading",{name:"accounting.journalReconciliation.confirmTitle",exact:true}).waitFor();
    await reconcilePage.getByRole("button",{name:"accounting.journalReconciliation.reconcileSelected",exact:true}).click();
    await reconcilePage.getByRole("alert").waitFor();
    await reconcilePage.getByRole("button",{name:"accounting.journalReconciliation.reconcileSelected",exact:true}).click();
    await reconcilePage.getByText("accounting.journalReconciliation.batchComplete",{exact:true}).waitFor();
    const reconcileCalls=await reconcilePage.evaluate(()=>window.journalCalls.filter(call=>call.url==="/journals/reconcile"));
    assert.equal(reconcileCalls.length,2);
    assert.deepEqual(reconcileCalls[0].body.ids,["650000000000000000000003"]);
    assert.deepEqual(reconcileCalls[0].body,reconcileCalls[1].body);
    await reconcilePage.close();

    const clearancePage=await browser.newPage({viewport:{width,height:900}});
    await openFixture(clearancePage);
    await clearancePage.evaluate(()=>{window.pendingClearance=true;window.failClearance=true;});
    await clearancePage.addScriptTag({content:script});
    await clearancePage.getByRole("checkbox",{name:"Select TXN-A1",exact:true}).check();
    assert.equal(await clearancePage.getByRole("checkbox",{name:"Select TXN-B1",exact:true}).isDisabled(),true);
    await clearancePage.getByRole("button",{name:"common.actions.next",exact:true}).click();
    // Same method, different persisted money account, on another server page.
    const nextClear=clearancePage.getByRole("checkbox",{name:"Select TXN-A2",exact:true});
    await nextClear.focus();
    await clearancePage.keyboard.press("Space");
    assert.equal(await nextClear.isChecked(),true);
    await clearancePage.waitForFunction(()=>window.journalCalls.some(call=>call.url==="/journals/summary"&&call.body.ids?.length===2));
    await clearancePage.getByRole("button",{name:"common.actions.actions",exact:true}).click();
    await clearancePage.getByRole("menuitem",{name:"accounting.journalClearance.clearSelected",exact:true}).click();
    await clearancePage.getByRole("heading",{name:"accounting.journalClearance.confirmTitle",exact:true}).waitFor();
    await clearancePage.getByRole("button",{name:"accounting.journalClearance.clearSelected",exact:true}).click();
    await clearancePage.getByRole("alert").waitFor();
    await clearancePage.getByRole("button",{name:"accounting.journalClearance.clearSelected",exact:true}).click();
    await clearancePage.getByText("accounting.journalClearance.batchComplete",{exact:true}).waitFor();
    const clearanceCalls=await clearancePage.evaluate(()=>window.journalCalls.filter(call=>call.url==="/journals/clear"));
    assert.equal(clearanceCalls.length,2);
    assert.deepEqual(clearanceCalls[0].body,clearanceCalls[1].body,"retry preserves the request ID and full mixed-account selection");
    assert.deepEqual(clearanceCalls[0].body.ids,["650000000000000000000001","650000000000000000000003"]);
    assert.ok(!clearanceCalls.some(call=>/^\/journals\/[0-9a-f]{24}/.test(call.url)),"no per-row detail waterfall");
    await clearancePage.close();
  }
 } finally {await browser?.close();await rm(directory,{recursive:true,force:true});}
});
