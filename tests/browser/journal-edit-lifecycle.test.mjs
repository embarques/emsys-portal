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

test("Posted transactions expose only Reverse and preserve cancellation retry identity",{timeout:60000},async()=>{
 const directory=await mkdtemp(path.join(tmpdir(),"emsys-journal-browser-"));
 let browser;
 try {
  const fixtures=path.resolve("tests/browser/fixtures");
  const compiler=webpackPackage.webpack({mode:"development",devtool:false,
   plugins:[new webpackPackage.webpack.DefinePlugin({"process.env":JSON.stringify({NODE_ENV:"development"})})],
   entry:path.join(fixtures,"journal-edit.tsx"),output:{path:directory,filename:"fixture.js"},
   resolve:{extensions:[".tsx",".ts",".js"],alias:{
    "@/lib/accounting/daily-income/hooks$":path.join(fixtures,"journal-auth.ts"),
    "@/lib/auth/hooks/use-auth$":path.join(fixtures,"journal-auth.ts"),
    "@/lib/store/hooks$":path.join(fixtures,"journal-auth.ts"),
    "@/lib/api/client$":path.join(fixtures,"journal-edit-api.ts"),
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
    const page=await browser.newPage({viewport:{width,height:900}});
    page.setDefaultTimeout(10000);
    page.on("pageerror",error=>console.error(error));
    await openFixture(page);
    await page.evaluate(() => { window.failCancellation = true; });
    await page.addScriptTag({ content: script });
    const action = name => page.getByRole("button", { name: `accounting.journalLifecycle.${name}`, exact: true });
    const reason = page.getByRole("textbox", { name: "accounting.journalLifecycle.reason", exact: true });
    const calls = () => page.evaluate(() => window.lifecycleCalls ?? []);
    await action("reverse").first().waitFor();
    assert.equal(await action("void").count(), 0);
    assert.equal(await page.getByRole("button").count(), 2, "only authorized cancellation actions are visible");

    await action("reverse").first().click();
    await action("confirm").click();
    await page.getByText("accounting.journalLifecycle.reasonRequired", { exact: true }).waitFor();
    assert.equal(await reason.getAttribute("aria-invalid"), "true");
    assert.deepEqual(await calls(), []);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });

    await action("reverse").first().click();
    await reason.fill("Correct posted amount");
    await action("confirm").click();
    await page.getByRole("alert").waitFor();
    assert.equal(await page.getByRole("alert").textContent(), "Temporary cancellation failure");
    await action("confirm").click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    const [failed, retry] = await calls();
    assert.deepEqual(failed, retry);
    assert.equal(retry.url, "/journals/original/reverse");
    assert.equal(retry.body.expectedVersion, 7);
    assert.equal(retry.body.reason, "Correct posted amount");

    await action("reverse").nth(1).click();
    await page.getByText("accounting.journalLifecycle.reverseDescription", { exact: true }).waitFor();
    await reason.fill("Duplicate entry");
    await action("confirm").click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    const writes = await calls();
    assert.equal(writes.length, 3);
    assert.equal(writes.at(-1).url, "/journals/outstanding/reverse");
    for (const write of writes) {
      assert.equal(write.method, "POST");
      assert.deepEqual(Object.keys(write.body).sort(), ["expectedVersion", "reason", "requestId"]);
    }
    await page.close();
  }
 } finally {await browser?.close();await rm(directory,{recursive:true,force:true});}
});
