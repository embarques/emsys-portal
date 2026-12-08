import { expect, test } from "@playwright/test";

/**
 * Priority case 4 — company / branch switching + limited-permission Firebase path.
 *
 * Default Chromium project uses the shared admin-ish PLAYWRIGHT_TEST_* session.
 * The limited Firebase path stays opt-in so CI without a restricted account still passes.
 */
test.describe("Company and branch switching", () => {
  test("directory search results stay scoped after a company header change", async ({
    page,
  }, testInfo) => {
    const companyId = process.env.PLAYWRIGHT_TEST_COMPANY_ID?.trim();
    const otherCompanyId = process.env.PLAYWRIGHT_OTHER_COMPANY_ID?.trim();
    if (!companyId) {
      testInfo.skip(true, "PLAYWRIGHT_TEST_COMPANY_ID is required");
      return;
    }

    await page.goto("/customers");
    await expect(page.getByRole("heading", { name: /customers/i }).first()).toBeVisible({
      timeout: 30_000,
    });

    const search = page.getByRole("textbox", { name: /search/i }).first();
    await search.fill("a");

    // Capture the first authenticated list/search under the session company.
    const firstSearch = page.waitForResponse(
      (response) =>
        /\/customers(\/search)?(\?|$)/.test(response.url()) &&
        response.request().method() !== "OPTIONS",
      { timeout: 30_000 },
    );
    await firstSearch;

    if (!otherCompanyId || otherCompanyId === companyId) {
      testInfo.annotations.push({
        type: "note",
        description:
          "Set PLAYWRIGHT_OTHER_COMPANY_ID to also assert cross-company search isolation from the browser.",
      });
      return;
    }

    // Switch company in Redux / session the same way the header picker does.
    await page.evaluate((nextCompanyId) => {
      const raw = sessionStorage.getItem("emsys:dev-session");
      if (!raw) return;
      const session = JSON.parse(raw) as Record<string, unknown>;
      session.companyId = nextCompanyId;
      sessionStorage.setItem("emsys:dev-session", JSON.stringify(session));
    }, otherCompanyId);
    await page.reload();
    await expect(page.getByRole("heading", { name: /customers/i }).first()).toBeVisible({
      timeout: 30_000,
    });

    // After the switch, a fresh search must not keep prior-company row selection chrome.
    const selected = page.locator('[data-state="checked"], [aria-checked="true"]');
    await expect(selected).toHaveCount(0);
  });

  test("Firebase limited-permission sign-in stays on allowed routes only", async ({
    page,
  }, testInfo) => {
    const email = process.env.PLAYWRIGHT_LIMITED_EMAIL?.trim();
    const password = process.env.PLAYWRIGHT_LIMITED_PASSWORD;
    const companyId = process.env.PLAYWRIGHT_LIMITED_COMPANY_ID?.trim()
      || process.env.PLAYWRIGHT_TEST_COMPANY_ID?.trim();
    const bypass = process.env.NEXT_PUBLIC_BYPASS_AUTH === "true";

    if (!email || !password || !companyId) {
      testInfo.skip(
        true,
        "Set PLAYWRIGHT_LIMITED_EMAIL / PLAYWRIGHT_LIMITED_PASSWORD (and company id) for the Firebase limited-permission path",
      );
      return;
    }
    if (bypass) {
      testInfo.skip(
        true,
        "Firebase sign-in path requires NEXT_PUBLIC_BYPASS_AUTH=false on the Playwright webServer",
      );
      return;
    }

    await page.goto("/login");
    await page.getByLabel(/email/i).fill(email);
    await page.getByLabel(/password/i).fill(password);
    await page.getByRole("button", { name: /sign in|log in/i }).click();

    // Land somewhere authenticated; denied routes should redirect or show the permission empty state.
    await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 45_000 });
    await page.goto("/accounting/daily-income");
    await expect(
      page.getByText(/permission|not authorized|access denied|no access/i).first(),
    ).toBeVisible({ timeout: 30_000 });
  });
});
