// The personal tools: settings, sync between devices, offline use, signing out.
// The offline tests need a production build (the service worker is off in
// development); docs/personal-tools.md says how to run these on this machine.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const PAGE = "/tools/settings";
const surface = (page: Page) => page.locator(".suite");
const open = async (page: Page) => {
  await page.goto(PAGE);
  await expect(surface(page)).toBeVisible();
};
const saved = (page: Page) => expect(page.getByTitle("Up to date")).toBeVisible();
const theme = (page: Page, name: string) => page.locator("[data-setting=theme]").getByText(name, { exact: true }).click();
const sync = async (page: Page) => {
  await page.locator(".t-top button").first().click();
  await saved(page);
};
const device = async (browser: Browser, state = "e2e/.auth/state.json") => (await browser.newContext({ storageState: state })).newPage();
const production = (page: Page) => page.evaluate(async () => (await navigator.serviceWorker.getRegistration()) !== undefined);
const kept = (page: Page) =>
  expect.poll(() => page.evaluate(async (path) => Boolean(await caches.match(path)), PAGE), { timeout: 20_000 }).toBe(true);

test.beforeEach(async ({ page }) => {
  await open(page);
  await saved(page);
  // Start from the first profile with nothing changed.
  const picker = page.getByRole("combobox", { name: "Profile", exact: true });
  await picker.selectOption("00000000-0000-4000-8000-000000000001");
  await page.getByRole("button", { name: "Reset all settings" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Reset" }).click();
  await expect(surface(page)).toHaveAttribute("data-font", "tempo");
  await saved(page);
});

test("a setting shows at once, survives a reload and can be undone", async ({ page }) => {
  await theme(page, "Black (AMOLED)");
  await expect(surface(page)).toHaveAttribute("data-look", "amoled");
  await saved(page);
  await page.reload();
  await expect(surface(page)).toHaveAttribute("data-look", "amoled");
  await theme(page, "Light");
  await expect(surface(page)).toHaveAttribute("data-look", "light");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(surface(page)).toHaveAttribute("data-look", "amoled");
});

test("one drag of a slider is one undo", async ({ page }) => {
  const size = page.getByRole("slider", { name: "Text size" });
  await size.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
  await expect(size).toHaveValue("130");
  await page.waitForTimeout(500);
  await expect(size).toHaveValue("130");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(size).toHaveValue("100");
});

test("two devices keep each other's offline changes", async ({ page, browser }) => {
  const other = await device(browser);
  await open(other);
  await saved(other);
  await page.context().setOffline(true);
  await other.context().setOffline(true);
  await theme(page, "Dark");
  await other.locator("[data-setting=font]").getByText("Serif", { exact: true }).click();
  await expect(page.getByTitle(/^Offline/)).toBeVisible();
  await expect(other.getByTitle(/^Offline/)).toBeVisible();
  await page.context().setOffline(false);
  await other.context().setOffline(false);
  await sync(page);
  await sync(other);
  await sync(page);
  for (const each of [page, other]) {
    await expect(surface(each)).toHaveAttribute("data-look", "dark");
    await expect(surface(each)).toHaveAttribute("data-font", "serif");
  }
  await other.context().close();
});

test("two tabs follow each other", async ({ page, context }) => {
  const second = await context.newPage();
  await open(second);
  await theme(page, "High contrast");
  await expect(surface(second)).toHaveAttribute("data-look", "contrast");
});

test("profiles keep their own settings", async ({ page }) => {
  await theme(page, "Dark");
  await page.getByRole("button", { name: "New profile" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("<img src=x onerror=alert(1)>");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(surface(page)).toHaveAttribute("data-look", "light");
  await expect(page.getByRole("combobox", { name: "Profile", exact: true }).locator("option:checked")).toHaveText("<img src=x onerror=alert(1)>");
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(surface(page)).toHaveAttribute("data-look", "dark");
  await saved(page);
});

test("a backup brings everything back", async ({ page }) => {
  await theme(page, "Dark");
  await saved(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  const file = await (await download).path();
  expect(JSON.parse(await readFile(file, "utf8")).format).toBe("famora-tools");
  await theme(page, "Light");
  await expect(surface(page)).toHaveAttribute("data-look", "light");
  await page.locator("input[type=file][accept*=json]").setInputFiles(file);
  await page.getByRole("dialog").getByRole("button", { name: "Import" }).click();
  await expect(surface(page)).toHaveAttribute("data-look", "dark");
  await page.locator("input[type=file][accept*=json]").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{oops") });
  await expect(page.getByText("This file is not a Famora tools backup.")).toBeVisible();
});

test("search finds settings and says when there are none", async ({ page }) => {
  const search = page.getByRole("searchbox", { name: "Search settings" });
  await search.fill("dyslexia");
  await expect(page.locator("[data-setting]")).toHaveCount(1);
  await search.fill("qqqq");
  await expect(page.getByText("No setting matches your search.")).toBeVisible();
});

test("everything fits from 320px to 4K and is easy to hit", async ({ page }) => {
  for (const [width, height] of [[320, 568], [768, 1024], [1280, 800], [3840, 2160]]) {
    await page.setViewportSize({ width, height });
    for (const size of ["80", "150"]) {
      await page.getByRole("slider", { name: "Text size" }).fill(size);
      const problems = await page.evaluate(() => {
        const main = document.querySelector<HTMLElement>(".t-main")!;
        const wide = main.scrollWidth > main.clientWidth + 1 ? [`scrolls sideways: ${main.scrollWidth} > ${main.clientWidth}`] : [];
        const small = [...document.querySelectorAll<HTMLElement>(".suite :is(button, select, a, label, input[type=search])")]
          .map((element) => [element, element.getBoundingClientRect()] as const)
          .filter(([, box]) => box.width && (box.width < 43.5 || box.height < 43.5))
          .map(([element, box]) => `${element.outerHTML.slice(0, 80)} ${Math.round(box.width)}x${Math.round(box.height)}`);
        return [...wide, ...small];
      });
      expect(problems, `${width}px at ${size}%`).toEqual([]);
    }
  }
});

test("it works with the keyboard only", async ({ page }) => {
  await page.getByRole("radio", { name: "System" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(surface(page)).toHaveAttribute("data-look", "dark");
  await page.getByRole("button", { name: "Rename" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Name" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("button", { name: "Rename" })).toBeFocused();
});

test("animations can be switched off", async ({ page }) => {
  await page.locator("[data-setting=motion]").getByText("Off", { exact: true }).click();
  await expect(surface(page)).toHaveAttribute("data-motion", "off");
  expect(await page.evaluate(() => [...document.querySelectorAll(".suite *")].filter((e) => getComputedStyle(e).animationName !== "none").length)).toBe(0);
});

test("the server only answers the member who asks", async ({ page }) => {
  const ask = (headers: Record<string, string>) =>
    page.evaluate(async (extra) => (await fetch("/api/tools/sync", { method: "POST", headers: { "Content-Type": "application/json", ...extra }, body: '{"since":0,"changes":[]}' })).status, headers);
  expect(await ask({})).toBe(401);
  expect(await ask({ "X-Famora-User": "99999999-9999-4999-8999-999999999999" })).toBe(401);
});

test("it opens and saves without a connection", async ({ page }) => {
  await page.waitForTimeout(3000);
  test.skip(!(await production(page)), "Needs a production build.");
  await kept(page);
  await page.context().setOffline(true);
  await page.reload();
  await expect(surface(page)).toBeVisible();
  await theme(page, "Dark");
  await page.reload();
  await expect(surface(page)).toHaveAttribute("data-look", "dark");
  await page.goto("/");
  await expect(page).toHaveURL(PAGE);
  await page.context().setOffline(false);
  await sync(page);
});

test("signing out leaves nothing behind", async ({ browser }) => {
  // The other member, so the shared test session stays signed in.
  const page = await device(browser, "e2e/.auth/member-state.json");
  await open(page);
  await saved(page);
  await page.waitForTimeout(3000);
  if (await production(page)) await kept(page);
  await page.context().clearCookies();
  await page.goto("/login");
  await expect
    .poll(() => page.evaluate(async () => [...(await indexedDB.databases()).map((db) => db.name), ...(await caches.keys())].filter((name) => name?.startsWith("famora-tools"))))
    .toEqual([]);
  await page.context().close();
});
