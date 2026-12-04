import { test, expect, type Page } from "@playwright/test";

const ACCOUNT = "0x8ba1f109551bD432803012645Ac136ddd64DBA72";

/** A minimal MetaMask provider that is already connected, so the dashboard opens. */
async function withWallet(page: Page, chainId = "0x14a34") {
  await page.addInitScript(({ account, chainId }) => {
    let current = chainId;
    const listeners: Record<string, ((v: unknown) => void)[]> = {};
    (window as unknown as { ethereum: unknown }).ethereum = {
      isMetaMask: true,
      request: async ({
        method,
        params,
      }: {
        method: string;
        params: { chainId: string }[];
      }) => {
        if (method === "eth_accounts" || method === "eth_requestAccounts")
          return [account];
        if (method === "eth_chainId") return current;
        if (method === "wallet_switchEthereumChain") {
          current = params[0].chainId;
          (listeners.chainChanged ?? []).forEach((f) => f(current));
          return null;
        }
        if (method.endsWith("Permissions"))
          return [{ parentCapability: "eth_accounts" }];
        return null;
      },
      on(event: string, f: (v: unknown) => void) {
        (listeners[event] ??= []).push(f);
      },
      removeListener() {},
    };
    localStorage.setItem("wagmi.recentConnectorId", '"metaMask"');
  }, { account: ACCOUNT, chainId });
}

// Every test runs with a connected wallet unless its title says otherwise.
test.beforeEach(async ({ page }, info) => {
  if (info.title.startsWith("without a wallet")) return;
  await withWallet(page, info.title.startsWith("on mainnet") ? "0x1" : "0x14a34");
});

async function navigate(page: Page, name: string) {
  // The dashboard renders once the wallet gate passes.
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .waitFor({ state: "attached" });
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

test("without a wallet, the dashboard sends visitors to the landing page", async ({
  page,
}) => {
  await page.goto("/dashboard/");
  await expect(page).toHaveURL(/\/$/, { timeout: 10_000 });
  await expect(
    page.getByRole("button", { name: "Connect wallet" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Contain risk before it cascades." }),
  ).toBeVisible();
});

test("without a wallet, the landing page renders without JavaScript and fits the screen", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Contain risk before it cascades." }),
  ).toBeVisible();
  const scrolls = await page.evaluate(
    () => document.documentElement.scrollHeight > window.innerHeight,
  );
  expect(scrolls).toBe(false);
  await context.close();
});

test("the sidebar collapses to a rail and remembers it", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) <= 1000, "desktop only");
  await page.goto("/dashboard/");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.sidebar))
    .toBe("collapsed");
  await page.reload();
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
  await page.keyboard.press("Control+b");
  await expect(
    page.getByRole("button", { name: "Collapse sidebar" }),
  ).toBeVisible();
});

test("wallet, profile and settings pages show the connected account", async ({
  page,
}) => {
  await page.goto("/dashboard/");
  await navigate(page, "Wallet");
  await expect(page.getByRole("heading", { name: "Wallet", exact: true })).toBeVisible();
  await expect(page.locator(".account-address")).toHaveText(ACCOUNT);
  await expect(page.getByRole("button", { name: "Switch" })).toBeVisible();

  await navigate(page, "Profile");
  await page.getByRole("button", { name: "Edit display name" }).click();
  await page.getByLabel("Display name").fill("Ada");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Ada" })).toBeVisible();

  await navigate(page, "Settings");
  await page.getByRole("switch", { name: /Reduce motion/ }).click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.motion))
    .toBe("reduce");
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.motion))
    .toBe("reduce");
});

test("vault, governance and on-chain incidents explain undeployed contracts", async ({
  page,
}) => {
  await page.goto("/dashboard/");
  await navigate(page, "Vault");
  await expect(
    page.getByRole("heading", { name: "Guardian Vault is not deployed yet" }),
  ).toBeVisible();
  await navigate(page, "Governance");
  await expect(
    page.getByRole("heading", { name: "Governance Escalator is not deployed yet" }),
  ).toBeVisible();
  await navigate(page, "Incidents");
  await expect(
    page.getByText("Real incidents appear here once CascadraReactive is deployed."),
  ).toBeVisible();
});

test("on mainnet, the dashboard asks to switch networks", async ({ page }) => {
  await page.goto("/dashboard/");
  const banner = page.getByRole("alert").filter({
    hasText: "MetaMask is on an unsupported network",
  });
  await expect(banner).toBeVisible();
  await banner.getByRole("button", { name: "Switch to Base Sepolia" }).click();
  await expect(banner).toBeHidden();
});

test("disconnecting returns to the landing page", async ({ page }) => {
  await page.goto("/dashboard/");
  await navigate(page, "Wallet");
  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 10_000 });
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
