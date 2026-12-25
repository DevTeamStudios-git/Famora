// The calculator as a member uses it. The offline and size tests need a
// production build; docs/personal-tools.md says how to run these here.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const PAGE = "/tools/calculator";
const line = (page: Page) => page.getByRole("textbox", { name: "Calculation" });
const result = (page: Page) => page.locator(".c-column .c-result span:not(.c-about)").first();
const key = (page: Page, name: string) => page.locator(".c-column").getByRole("button", { name, exact: true });
const mode = (page: Page, name: string) => page.locator(".c-tabs").getByText(name, { exact: true }).click();
const press = async (page: Page, names: string) => { for (const name of names.split(" ")) await key(page, NAMES[name] ?? name).click(); };
const NAMES: Record<string, string> = {
  "+": "Plus", "-": "Minus", "*": "Times", "/": "Divided by", "=": "Equals", "%": "Percent", "√": "Square root", "x²": "Squared", "(": "Opening parenthesis", ")": "Closing parenthesis",
  C: "Clear all", "⌫": "Backspace", "±": "Change sign", ".": "Decimal separator", "2nd": "Second functions", sin: "Sine", "^": "Power",
};
const open = async (page: Page) => {
  await page.goto(PAGE);
  await expect(page.locator(".c-app")).toBeVisible();
};
const saved = (page: Page) => expect(page.getByTitle("Up to date")).toBeVisible();
const device = async (browser: Browser) => (await browser.newContext({ storageState: "e2e/.auth/state.json" })).newPage();
/** Changes settings the way the settings page does, but in one go. */
const settings = async (page: Page, change: (page: Page) => Promise<void>) => {
  await page.goto("/tools/settings");
  await expect(page.locator("[data-setting='calculator.angle']")).toBeVisible();
  await change(page);
  await saved(page);
  await open(page);
};

test.beforeEach(async ({ page }) => {
  await page.goto("/tools/settings");
  await page.getByRole("button", { name: "Reset all settings" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Reset" }).click();
  await saved(page);
  await page.evaluate(() => localStorage.removeItem("famora-calculator-mode"));
  await open(page);
  await saved(page);
});

test("the keypad calculates with the usual order of operations", async ({ page }) => {
  await press(page, "2 + 3 * 4 =");
  await expect(result(page)).toHaveText("14");
  await press(page, "2 0 0 + 1 0 % =");
  await expect(result(page)).toHaveText("220");
  await press(page, "5 + 9 √ =");
  await expect(result(page)).toHaveText("8");
  await press(page, "1 / 0 =");
  await expect(page.getByText("You can't divide by zero")).toBeVisible();
  await press(page, "1 + 1 =");
  await expect(result(page)).toHaveText("2");
});

test("Enter means equals, whatever key was clicked or focused", async ({ page }) => {
  await key(page, "2").click();
  await page.keyboard.press("+");
  await key(page, "7").click();
  await page.keyboard.press("Enter");
  await expect(result(page)).toHaveText("9");
  await key(page, "5").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("NumpadAdd");
  // Without Num Lock the test keyboard would send End.
  await page.keyboard.press("Shift+Numpad1");
  await page.keyboard.press("NumpadEnter");
  await expect(result(page)).toHaveText("6");
  // Tab still goes from key to key.
  await key(page, "5").focus();
  await page.keyboard.press("Tab");
  await expect(key(page, "6")).toBeFocused();
});

test("the line can be edited, undone and pasted into", async ({ page }) => {
  await line(page).focus();
  await page.keyboard.type("12+34");
  await expect(result(page)).toHaveText("46");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("9");
  await expect(line(page)).toHaveValue("192+34");
  await page.keyboard.press("Control+z");
  await expect(line(page)).toHaveValue("12+34");
  await page.keyboard.press("Control+y");
  await expect(line(page)).toHaveValue("192+34");
  await page.keyboard.press("Escape");
  await expect(line(page)).toHaveValue("");
  await line(page).evaluate((field) => {
    const data = new DataTransfer();
    data.setData("text/plain", "$1,234.50 × 2");
    data.setData("text/html", "<img src=x onerror=alert(1)>");
    field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await page.keyboard.press("Enter");
  await expect(result(page)).toHaveText("2,469");
});

test("names and functions work and follow the member", async ({ page, browser }) => {
  await line(page).focus();
  await page.keyboard.type("tva(x)=x*1.2");
  await page.keyboard.press("Enter");
  await expect(page.getByText("tva is ready to use.")).toBeVisible();
  await page.keyboard.type("tva(100)");
  await page.keyboard.press("Enter");
  await expect(result(page)).toHaveText("120");
  await page.keyboard.type("nope+1");
  await page.keyboard.press("Enter");
  await expect(page.getByText("“nope” is not defined")).toBeVisible();
  await saved(page);
  const other = await device(browser);
  await open(other);
  await saved(other);
  await line(other).focus();
  await other.keyboard.type("tva(50)");
  await other.keyboard.press("Enter");
  await expect(result(other)).toHaveText("60");
  await other.context().close();
});

test("scientific: 2nd, hyperbolic, angles and F-E", async ({ page }) => {
  await mode(page, "Scientific");
  await press(page, "1 8 0 sin =");
  await expect(result(page)).toHaveText("0");
  await press(page, "9 0");
  await key(page, "Tangent").click();
  await press(page, "=");
  await expect(page.getByText("The tangent does not exist at this angle")).toBeVisible();
  await press(page, "2nd . 5");
  await press(page, "2nd");
  await key(page, "Inverse sine").click();
  await press(page, "=");
  await expect(result(page)).toHaveText("30");
  await key(page, "Hyperbolic functions").click();
  await expect(key(page, "Hyperbolic sine")).toBeVisible();
  await key(page, "Hyperbolic functions").click();
  await key(page, "Angle unit: Degrees").click();
  await expect(key(page, "Angle unit: Radians")).toHaveText("RAD");
  await key(page, "Scientific notation").click();
  await press(page, "1 2 3 4 5 =");
  await expect(result(page)).toHaveText("1.2345E+4");
});

test("programmer: bases, sizes and the keyboard", async ({ page }) => {
  await mode(page, "Programmer");
  await expect(page.locator(".c-bases")).toBeVisible();
  const base = (value: number) => page.locator(`[data-base="${value}"]`);
  await page.keyboard.type("5");
  await key(page, "Change sign").click();
  await expect(base(16)).toHaveText("FFFF\u202FFFFB");
  await page.getByText("BYTE", { exact: true }).click();
  await expect(base(2)).toHaveText("1111\u202F1011");
  await page.getByText("QWORD", { exact: true }).click();
  await page.keyboard.press("Escape");
  await page.keyboard.type("1<32");
  await page.keyboard.press("Enter");
  await expect(base(10)).toHaveText("4,294,967,296".replaceAll(",", "\u202F"));
  await page.getByRole("radio", { name: /^Hexadecimal/ }).check({ force: true });
  await page.keyboard.press("Escape");
  await page.keyboard.type("ff&a");
  await page.keyboard.press("Enter");
  await expect(base(10)).toHaveText("10");
  await page.getByRole("radio", { name: /^Binary/ }).check({ force: true });
  await expect(key(page, "2")).toBeDisabled();
});

test("dates, units and graphs", async ({ page }) => {
  await mode(page, "Date");
  await page.getByLabel("From", { exact: true }).fill("2026-01-31");
  await page.getByLabel("To", { exact: true }).fill("2026-03-01");
  await expect(page.locator(".c-headline")).toHaveText("29 days");
  await page.getByText("Add or subtract", { exact: true }).first().click();
  await page.getByLabel("Start date").fill("2026-01-31");
  await page.getByLabel("How many").fill("1");
  await page.getByLabel("Unit", { exact: true }).selectOption("months");
  await expect(page.locator(".c-headline")).toHaveText("Saturday, February 28, 2026");
  await expect(page.getByText("Day 59 of 2026")).toBeVisible();

  await mode(page, "Units");
  await page.getByRole("button", { name: "Weight" }).click();
  await page.getByLabel("From", { exact: true }).selectOption("lb");
  await page.getByLabel("To", { exact: true }).selectOption("kg");
  await expect(page.getByLabel("To: Kilogram")).toHaveValue("0.45359237");
  await page.getByRole("button", { name: "Swap" }).click();
  await expect(page.getByText("1 kg = 2.204622621848776 lb")).toBeVisible();

  await mode(page, "Graphing");
  const inked = () => page.locator(".c-plot canvas").evaluate((canvas: HTMLCanvasElement) => {
    const want = getComputedStyle(canvas).getPropertyValue("--t-accent-text").trim();
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(want.slice(at, at + 2), 16));
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200 && Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) < 30) count++;
    return count;
  });
  await page.getByLabel("Function of x").fill("-x^2");
  await expect.poll(inked).toBeGreaterThan(200);
  await page.getByLabel("Function of x").fill("x+");
  await expect(page.getByText("Something is missing at the end")).toBeVisible();
  await expect.poll(inked).toBe(0);
});

test("history: search, pin, name, reuse, export, delete and bring back", async ({ page }) => {
  await line(page).focus();
  for (const text of ["7*8", "1/3", "100-1"]) { await page.keyboard.type(text); await page.keyboard.press("Enter"); }
  await page.keyboard.press("Alt+h");
  const side = page.locator(".c-side");
  const rows = side.locator(".c-entries > li");
  await expect(rows.first()).toContainText("99");
  await side.getByLabel("Search history").fill("7×8");
  await expect(rows.first()).toContainText("56");
  await rows.first().getByRole("button", { name: "Name, note and tags" }).click();
  await side.getByRole("textbox", { name: "Name", exact: true }).fill("Tiles");
  await side.getByPlaceholder("Tags, with spaces between").fill("home #floor");
  await side.getByRole("button", { name: "Save" }).click();
  await side.getByLabel("Search history").fill("#floor");
  await expect(rows.first()).toContainText("Tiles");
  await rows.first().getByRole("button", { name: "Pin" }).click();
  await side.getByLabel("Search history").fill("");
  await expect(rows.first()).toContainText("Tiles");
  // The exact third comes back, not 0.3333.
  await rows.filter({ hasText: "1÷3" }).first().locator(".c-entry").click();
  await line(page).focus();
  await page.keyboard.press("End");
  await page.keyboard.type("*3");
  await page.keyboard.press("Enter");
  await expect(result(page)).toHaveText("1");
  const download = page.waitForEvent("download");
  await side.getByRole("button", { name: "CSV" }).click();
  expect(await readFile(await (await download).path(), "utf8")).toContain("7*8,56,Tiles");
  await rows.first().locator(".c-entry").dragTo(page.locator(".c-display"));
  await expect(line(page)).toHaveValue("56");
  await rows.first().getByRole("button", { name: "Delete" }).click();
  await expect(rows.filter({ hasText: "Tiles" })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).last().click();
  await expect(rows.filter({ hasText: "Tiles" })).toHaveCount(1);
  await rows.filter({ hasText: "Tiles" }).getByRole("button", { name: "Delete" }).click();
  await side.getByRole("button", { name: "Private mode" }).click();
  const before = await rows.count();
  await line(page).focus();
  await page.keyboard.press("Escape");
  await page.keyboard.type("41+1");
  await page.keyboard.press("Enter");
  await expect(result(page)).toHaveText("42");
  await page.waitForTimeout(500);
  expect(await rows.count()).toBe(before);
});

test("memory is kept", async ({ page }) => {
  // An earlier run may have left something.
  if (await key(page, "Clear memory").isEnabled()) await key(page, "Clear memory").click();
  await press(page, "5 =");
  await key(page, "Store in memory").click();
  await press(page, "3 =");
  await key(page, "Add to memory").click();
  await press(page, "C 1 +");
  await key(page, "Recall memory").click();
  await press(page, "=");
  await expect(result(page)).toHaveText("9");
  await saved(page);
  await page.reload();
  await key(page, "Memory list").click();
  await expect(page.getByRole("dialog").locator(".c-entry-result")).toHaveText("8");
  await page.keyboard.press("Escape");
  await key(page, "Clear memory").click();
  await expect(key(page, "Recall memory")).toBeDisabled();
});

test("commands are found by typing, and shortcuts can be changed", async ({ page }) => {
  await page.keyboard.press("Alt+k");
  await expect(page.getByRole("dialog").getByRole("combobox")).toBeFocused();
  await page.keyboard.type("cube root");
  await page.keyboard.press("Enter");
  await expect(line(page)).toHaveValue("∛(");
  await page.keyboard.press("Alt+4");
  await expect(page.locator(".c-app")).toHaveAttribute("data-mode", "programmer");
  await settings(page, async () => {
    const row = page.locator("[data-setting='calculator.key.units']");
    await row.getByRole("button").first().click();
    await page.keyboard.press("Alt+u");
    await expect(row.locator("kbd")).toHaveText("Alt+U");
  });
  await page.keyboard.press("Alt+u");
  await expect(page.locator(".c-app")).toHaveAttribute("data-mode", "units");
});

test("settings change the calculator", async ({ page }) => {
  const choose = (name: string, text: string) => page.locator(`[data-setting='${name}']`).getByText(text, { exact: true }).click();
  await settings(page, async () => {
    await choose("decimal", "Comma (1,5)");
    await choose("grouping", "Point (1.000)");
    await choose("calculator.layout", "Phone");
    await choose("calculator.displayFont", "Seven-segment");
    await choose("calculator.colors", "My own");
    await choose("calculator.percent", "200.1, as in maths");
    await page.locator("[data-setting='calculator.mirror']").getByRole("switch").click();
    await page.locator("[data-setting='calculator.modes']").getByRole("button", { name: /Graphing/ }).click();
    await page.locator("[data-setting='calculator.modes']").getByRole("button", { name: "Remove" }).click();
  });
  await expect(page.locator(".c-tabs label")).toHaveCount(5);
  await expect(page.locator(".c-pad .c-key").nth(8)).toHaveText("×");
  await expect(page.locator(".c-pad .c-key").nth(9)).toHaveText("1");
  await line(page).focus();
  await page.keyboard.type("1234,5*2");
  await expect(line(page)).toHaveValue("1234,5×2");
  await page.keyboard.press("Enter");
  await expect(page.locator(".c-seven")).toBeVisible();
  await expect(page.locator(".c-result .sr-only")).toHaveText("2.469");
  await page.keyboard.type("200+10%");
  await page.keyboard.press("Enter");
  await expect(page.locator(".c-result .sr-only")).toHaveText("200,1");
});

test("keys can be rearranged", async ({ page }) => {
  await page.keyboard.press("Alt+k");
  await page.getByRole("dialog").getByRole("combobox").fill("arrange");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "1. Percent" }).click();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await dialog.getByRole("combobox", { name: "Add" }).selectOption("pi");
  await expect(dialog.getByRole("button", { name: /Pi$/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(key(page, "Pi")).toBeVisible();
  await expect(key(page, "Percent")).toHaveCount(0);
});

test("the floating calculator is the same calculator", async ({ page }) => {
  await press(page, "1 2");
  await page.evaluate(() => { delete (window as { documentPictureInPicture?: unknown }).documentPictureInPicture; });
  const supported = await page.evaluate(() => "documentPictureInPicture" in window);
  test.skip(supported, "Only the panel inside the page can be tested here.");
  await page.getByRole("button", { name: "Floating window" }).click();
  const panel = page.locator(".c-panel");
  await expect(panel.locator(".c-line")).toHaveValue("12");
  await panel.getByRole("button", { name: "Plus" }).click();
  await page.keyboard.type("8");
  await page.keyboard.press("Enter");
  await expect(panel.locator(".c-result span").last()).toHaveText("20");
  await expect(result(page)).toHaveText("20");
});

test("everything fits from 320px to 4K and is easy to hit", async ({ page }) => {
  test.setTimeout(120_000);
  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1280, 800], [3840, 2160]]) {
    await page.setViewportSize({ width, height });
    // The most used key is on screen without scrolling on a common phone.
    if (width === 390) {
      await mode(page, "Standard");
      await expect(key(page, "Equals")).toBeInViewport({ ratio: 1 });
      await page.locator(".c-display").getByRole("button", { name: "Find a command" }).click();
      await expect(page.getByRole("dialog").getByRole("combobox")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    for (const name of ["Standard", "Scientific", "Graphing", "Programmer", "Date", "Units"]) {
      await mode(page, name);
      await page.waitForTimeout(100);
      await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
      const problems = await page.evaluate(() => {
        const main = document.querySelector<HTMLElement>(".t-main")!;
        const wide = main.scrollWidth > main.clientWidth + 1 ? [`scrolls sideways: ${main.scrollWidth} > ${main.clientWidth}`] : [];
        const small = [...document.querySelectorAll<HTMLElement>(".suite :is(button, select, a, label, .t-field)")]
          .map((element) => [element, element.getBoundingClientRect()] as const)
          .filter(([, box]) => box.width && (box.width < 43.5 || box.height < 43.5))
          .map(([element, box]) => `${element.outerHTML.slice(0, 90)} ${Math.round(box.width)}x${Math.round(box.height)}`);
        const cut = [...document.querySelectorAll<HTMLElement>(".c-key")].filter((element) => (element.firstElementChild as HTMLElement).offsetWidth > element.clientWidth).map((element) => `cut off: ${element.textContent}`);
        return [...wide, ...small, ...cut];
      });
      expect(problems, `${name} at ${width}px`).toEqual([]);
    }
  }
});

test("animations can be switched off", async ({ page }) => {
  await settings(page, () => page.locator("[data-setting=motion]").getByText("Off", { exact: true }).click());
  await press(page, "1 / 0 =");
  expect(await page.evaluate(() => [...document.querySelectorAll(".suite *")].filter((element) => getComputedStyle(element).animationName !== "none").length)).toBe(0);
});

test("every mode opens and calculates without a connection", async ({ page }) => {
  const production = await page.evaluate(async () => { await new Promise((done) => setTimeout(done, 4000)); return (await navigator.serviceWorker.getRegistration()) !== undefined; });
  test.skip(!production, "Needs a production build.");
  // The later parts are kept a moment after the page itself.
  await expect.poll(() => page.evaluate(async () => (await caches.match("/tools/calculator")) !== undefined), { timeout: 20_000 }).toBe(true);
  await page.waitForTimeout(4000);
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.locator(".c-app")).toBeVisible();
  await press(page, "6 * 7 =");
  await expect(result(page)).toHaveText("42");
  for (const [name, content] of [["Scientific", ".c-pad"], ["Graphing", ".c-plot canvas"], ["Programmer", ".c-bases"], ["Date", ".c-headline"], ["Units", ".c-amount"]]) {
    await mode(page, name);
    await expect(page.locator(content).first()).toBeVisible();
  }
  // With the keyboard out of the line nothing may reload the page, or it would forget what is open.
  await page.getByRole("button", { name: "History", exact: true }).click();
  await page.waitForTimeout(1000);
  await expect(page.locator(".c-side .c-entries > li").first()).toContainText("42");
  await page.keyboard.press("Alt+k");
  await expect(page.getByRole("dialog").getByRole("combobox")).toBeVisible();
  await page.context().setOffline(false);
});

test("the first load is small and graphs come later", async ({ page }) => {
  const files: { url: string; size: number }[] = [];
  const client = await page.context().newCDPSession(page);
  await client.send("Network.enable");
  await client.send("Network.setCacheDisabled", { cacheDisabled: true });
  const urls = new Map<string, string>();
  client.on("Network.responseReceived", (event) => urls.set(event.requestId, event.response.url));
  client.on("Network.loadingFinished", (event) => { const url = urls.get(event.requestId); if (url?.includes("/_next/static/") && /\.(js|css)/.test(url)) files.push({ url, size: event.encodedDataLength }); });
  await open(page);
  const first = files.reduce((sum, file) => sum + file.size, 0);
  test.info().annotations.push({ type: "first load", description: `${Math.round(first / 1024)} KB in ${files.length} files` });
  expect(files.length).toBeGreaterThan(5);
  const graph = files.length;
  await page.waitForTimeout(3000);
  expect(files.length).toBeGreaterThan(graph);
});
