import { test, expect, type Page } from "@playwright/test";
async function navigate(page: Page, name: string) {
  if (await page.getByRole("button", { name: "Open navigation" }).isVisible())
    await page.getByRole("button", { name: "Open navigation" }).click();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name, exact: true })
    .click();
}
test("full simulation confirms destinations and persists the incident history", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/dashboard/");
  await expect(
    page.getByRole("heading", { name: "Overview", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Simulate incident" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Run simulation" }).click();
  await expect(
    page.getByText("Every required destination acknowledged its action."),
  ).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("Filter execution events").selectOption("receipts");
  await expect(page.locator(".event-entry")).toHaveCount(4);
  await page.getByLabel("Filter execution events").selectOption("all");
  await expect(page.locator(".event-entry")).toHaveCount(14);
  await page.getByRole("button", { name: "Inspect Market E" }).click();
  await expect(
    page.getByText("No intervention required", { exact: true }),
  ).toBeVisible();
  await navigate(page, "Incidents");
  await expect(
    page.getByRole("cell", { name: "contained", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Filter incidents by status").selectOption("blocked");
  await expect(page.getByText("No blocked incidents.")).toBeVisible();
  await page.getByLabel("Filter incidents by status").selectOption("all");
  await page.reload();
  await navigate(page, "Incidents");
  await expect(
    page.getByRole("cell", { name: "contained", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("a failed branch can be retried without falsely advancing downstream", async ({
  page,
}) => {
  await page.goto("/dashboard/");
  await page.getByRole("button", { name: "Simulate incident" }).click();
  await page.getByLabel("Execution scenario").selectOption("revert");
  await page.getByRole("button", { name: "Run simulation" }).click();
  await expect(
    page.getByRole("button", { name: "Retry Market B" }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(
    page.getByRole("button", { name: "Inspect Market C" }),
  ).toContainText("Ready");
  await page.getByRole("button", { name: "Retry Market B" }).click();
  await expect(
    page.getByText("Every required destination acknowledged its action."),
  ).toBeVisible({ timeout: 20_000 });
});

test("configuration, evaluation exports and honest deployment state work", async ({
  page,
}) => {
  await page.goto("/dashboard/");
  await navigate(page, "Dependencies");
  await page.getByLabel("A to B weight").fill("50");
  await expect(page.getByLabel("A to B weight")).toHaveValue("50");
  await navigate(page, "Evaluation");
  await expect(
    page.getByRole("heading", { name: "Intervention comparison" }),
  ).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export results" }).click();
  expect((await download).suggestedFilename()).toBe("cascadra-evaluation.json");
  await navigate(page, "Network setup");
  await expect(
    page.getByRole("heading", { name: "No deployments configured" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Refresh live evidence" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Submit 90% testnet risk event" }),
  ).toBeDisabled();
});

test("mobile layout contains overflow and damaged browser history is recoverable", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("cascadra.v1", "{bad-json"),
  );
  await page.goto("/dashboard/");
  await expect(
    page.getByRole("heading", { name: "Overview", exact: true }),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
  await page.getByRole("button", { name: "Simulate incident" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
});

test("market search and network filtering select actual registry rows", async ({
  page,
}) => {
  await page.goto("/dashboard/");
  const rows = page.locator(".market-table tbody tr");
  await expect(rows).toHaveCount(6);
  await page.getByLabel("Search markets").fill("guardian");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Guardian Vault");
  await page.getByLabel("Filter markets by network").selectOption("Unichain");
  await expect(rows).toHaveCount(0);
  await page.getByRole("button", { name: "Clear market search" }).click();
  await expect(rows).toHaveCount(3);
  await page.getByRole("button", { name: "View details for Market C" }).click();
  await expect(page.locator(".inspector h3")).toHaveText("Governance Escalator");
});

test("the initial view is server-rendered, so it works without JavaScript", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/dashboard/");
  await expect(
    page.getByRole("heading", { name: "Overview", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Response tiers" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Dependency topology" }),
  ).toBeVisible();
  await context.close();
});

test("command palette navigation and appearance choices persist", async ({
  page,
}) => {
  await page.goto("/dashboard/");

  await page.keyboard.press("Control+K");
  await expect(
    page.getByRole("dialog", { name: "Search Cascadra" }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: /Search pages/ })
    .fill("evaluation");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Evaluation", exact: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Light", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe("light");
  await page.getByRole("radio", { name: "Blue accent" }).click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.accent))
    .toBe("blue");

  await page.reload();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe("light");
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.accent))
    .toBe("blue");
});
