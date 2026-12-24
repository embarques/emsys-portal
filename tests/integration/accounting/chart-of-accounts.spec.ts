import { expect, test } from "@playwright/test";

import {
  gotoWorkspace,
  waitForApiResponse,
  workspaceMain,
} from "../workspace.fixture";

async function skipIfChartAccountsApiUnavailable(
  page: import("@playwright/test").Page,
) {
  const main = workspaceMain(page);
  await expect(main.getByText("Loading accounts…")).toHaveCount(0, {
    timeout: 30_000,
  });

  if (await main.getByText("Route not found").isVisible()) {
    test.skip(
      true,
      "EMSYS API does not expose GET /chart-accounts yet (Route not found).",
    );
  }
}

test.beforeEach(async ({ page }) => {
  await gotoWorkspace(page, "/accounting/accounts");
});

test("renders the live paginated chart of accounts directory", async ({
  page,
}) => {
  await skipIfChartAccountsApiUnavailable(page);
  const main = workspaceMain(page);

  await expect(
    main.getByRole("heading", { name: "Chart of Accounts" }),
  ).toBeVisible();
  await main.getByRole("radio", { name: "List", exact: true }).click();
  await expect(main.getByText("Loading accounts…")).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect(main.getByText("Route not found")).toHaveCount(0);
  await expect(
    main.getByText(/Showing \d+ of \d+ accounts/).first(),
  ).toBeVisible();
  await expect(main.getByText(/Page \d+ of \d+/)).toBeVisible({
    timeout: 15_000,
  });
});

test("creates and deletes an account through the authenticated API", async ({
  page,
}) => {
  await skipIfChartAccountsApiUnavailable(page);
  const main = workspaceMain(page);
  const accountName = `Playwright Account ${Date.now()}`;

  await main.getByRole("button", { name: "New account" }).click();

  const dialog = page.getByRole("dialog", { name: "Create account" });
  await expect(dialog.locator("#account-name")).toHaveCount(0);
  await dialog.locator("#account-type").click();
  await page.getByRole("option", { name: "Revenue", exact: true }).click();
  await expect(dialog.locator('label[for="account-name"]')).toContainText("*");
  await expect(dialog.locator('label[for="account-code"]')).not.toContainText("*");
  await expect(dialog.locator('label[for="account-branch"]')).not.toContainText("*");
  await dialog.locator("#account-name").fill(accountName);
  await dialog
    .getByLabel("Description", { exact: true })
    .fill("Created by Playwright integration testing");

  const createResponse = waitForApiResponse(page, "/chart-accounts", "POST", {
    requireOk: false,
  });
  await dialog.getByRole("button", { name: "Create account" }).click();
  const response = await createResponse;
  expect(
    response.ok(),
    `Create account failed with HTTP ${response.status()}`,
  ).toBe(true);

  await expect(page.getByText("Account created.")).toBeVisible();

  await main.getByPlaceholder("Search accounts").fill(accountName);
  const row = main.getByRole("treeitem").filter({ hasText: accountName });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.getByRole("button", { name: "Delete", exact: true }).click();

  const deleteResponse = waitForApiResponse(
    page,
    "/chart-accounts/",
    "DELETE",
    { requireOk: false },
  );
  await page
    .getByRole("dialog", { name: "Delete account?" })
    .getByRole("button", { name: "Delete" })
    .click();
  const deleted = await deleteResponse;
  expect(
    deleted.ok(),
    `Delete account failed with HTTP ${deleted.status()}`,
  ).toBe(true);
  await expect(row).toHaveCount(0);
});

test("opens the route in a workspace tab", async ({ page }) => {
  await expect(page).toHaveURL(/\/accounting\/accounts\?.*tab=\d+/);
  await expect(
    workspaceMain(page)
      .locator("[data-tab-id]")
      .filter({ hasText: "Chart of Accounts" }),
  ).toBeVisible();
});

test("reveals loan requirements only after choosing the loan flow", async ({ page }) => {
  await skipIfChartAccountsApiUnavailable(page);
  await workspaceMain(page).getByRole("button", { name: "New account" }).click();
  const dialog = page.getByRole("dialog", { name: "Create account" });
  await expect(dialog.locator("#account-branch")).toHaveCount(0);
  await expect(dialog.locator("#account-code")).toHaveCount(0);
  await dialog.locator("#account-type").click();
  await page.getByRole("option", { name: "Loan", exact: true }).click();
  await expect(dialog.locator('label[for="account-branch"]')).toContainText("*");
  await expect(dialog.locator('label[for="account-code"]')).toContainText("*");
  await expect(dialog.locator("#account-code")).toHaveAttribute("placeholder", "1300-1399");
  await expect(dialog.locator("#parent-account")).toHaveCount(0);
});
