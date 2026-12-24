import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Browser, type Page, type Request } from "@playwright/test";
import { LOCALE_COOKIE } from "../src/lib/i18n/config";
import { HOSTILE } from "./hostile-page";

// The Shared section with two people: the Chief (default session) and a Member.

const LIVE = { timeout: 30_000 };
const run = Date.now();
const titles = { page: `Hostile page ${run}`, note: `Trip notes ${run}`, chief: `House rules ${run}`, link: `Useful link ${run}` };

async function member(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const context = await browser.newContext({ storageState: "e2e/.auth/member-state.json", baseURL });
  return context.newPage();
}
const file = (name: string, content: string | Buffer) => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from(content) });
const PDF =
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF";

async function startSharing(page: Page, how: "Upload file" | "Add link") {
  await page.goto("/shared");
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await page.getByRole("menuitem", { name: how }).click();
  return page.getByRole("dialog");
}
const card = (page: Page, title: string) => page.getByRole("listitem").filter({ hasText: title });
const menu = async (page: Page, title: string) => {
  await page.getByRole("button", { name: `More actions for ${title}` }).click();
  return page.getByRole("menu");
};

test.describe.serial("Shared section", () => {
  let evil: Server;
  let host: string;
  let connections = 0;
  test.beforeAll(async () => {
    evil = createServer((_, response) => response.end("x"));
    evil.on("connection", () => connections++);
    await new Promise<void>((resolve) => evil.listen(0, "127.0.0.1", resolve));
    host = `http://127.0.0.1:${(evil.address() as AddressInfo).port}`;
  });
  test.afterAll(() => {
    evil.closeAllConnections();
    evil.close();
  });

  test("a batch keeps going when one file is refused", async ({ browser, baseURL }) => {
    const page = await member(browser, baseURL);
    const dialog = await startSharing(page, "Upload file");
    await dialog.getByTestId("shared-files").setInputFiles([
      file("page.html", HOSTILE(host)),
      file("notes.md", `# Packing\n\n- **Tent**\n- <img src="${host}/md.png">\n\n![x](${host}/md2.png)`),
      file("virus.js", Buffer.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0])),
    ]);
    await expect(dialog.getByText("This file's content doesn't match its name.")).toBeVisible(LIVE);
    await dialog.getByLabel("Title of page.html").fill(titles.page, LIVE);
    await dialog.getByLabel("Title of notes.md").fill(titles.note, LIVE);
    await dialog.getByLabel("Tags").fill("Holiday, camping");
    await dialog.getByRole("button", { name: "Share 2 items" }).click();
    // The refused file stays, with its error, until it is removed.
    await expect(dialog.getByLabel("Title of page.html")).toHaveCount(0, LIVE);
    await expect(dialog.getByRole("listitem")).toHaveCount(1, LIVE);
    await dialog.getByRole("button", { name: "Remove virus.js" }).click();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(card(page, titles.page)).toBeVisible(LIVE);
    await expect(card(page, titles.note)).toBeVisible();
    await expect(page.getByText("virus")).toHaveCount(0);
    await page.context().close();
  });

  test("a hostile page runs nothing and contacts nobody", async ({ page }) => {
    const requests: Request[] = [];
    let alerts = 0;
    page.on("request", (request) => requests.push(request));
    page.on("dialog", (dialog) => {
      alerts++;
      void dialog.dismiss();
    });
    await page.goto("/shared");
    await card(page, titles.page).getByRole("link", { name: titles.page }).click();
    await expect(page.getByRole("region", { name: "Source" })).toContainText("<script>fetch(", LIVE);
    await page.getByRole("tab", { name: "Rendered preview" }).click();
    const preview = page.frameLocator('iframe[title^="Rendered preview"]');
    await expect(preview.getByRole("heading", { name: "Hello family" })).toBeVisible(LIVE);
    await expect(preview.locator("h1")).toHaveCSS("color", "rgb(1, 2, 3)"); // inline styles still work
    await preview.getByText("Click me").click();
    await preview.getByRole("button", { name: "Send" }).click();
    await preview.locator("#js").click();
    await page.waitForTimeout(2500); // time for a refresh, animation or late load
    await expect(preview.getByRole("heading", { name: "Hello family" })).toBeVisible();

    await page.goto("/shared");
    await card(page, titles.note).getByRole("link", { name: titles.note }).click();
    await expect(page.getByRole("heading", { name: "Packing" })).toBeVisible(LIVE);
    await expect(page.locator("strong", { hasText: "Tent" })).toBeVisible();

    expect(connections).toBe(0);
    // Playwright also lists what the browser refused to send. Only the file's
    // inline CSS gets that far, and the preview's policy stops it.
    const attempts = requests.filter((request) => request.url().startsWith(host));
    expect(attempts.filter((request) => request.failure()?.errorText !== "csp").map((request) => request.url())).toEqual([]);
    expect(alerts).toBe(0);
    await expect(page).not.toHaveTitle(/owned/);
  });

  test("a chief's post can't be deleted by a member, and a restricted one is hidden", async ({ page, browser, baseURL }) => {
    let dialog = await startSharing(page, "Upload file");
    await dialog.getByTestId("shared-files").setInputFiles(file("rules.pdf", PDF));
    await dialog.getByLabel("Title of rules.pdf").fill(titles.chief, LIVE);
    await dialog.getByRole("button", { name: "Share", exact: true }).click();
    await expect(card(page, titles.chief)).toBeVisible(LIVE);

    dialog = await startSharing(page, "Upload file");
    await dialog.getByTestId("shared-files").setInputFiles(file("gift.txt", "A surprise"));
    await dialog.getByLabel("Title of gift.txt").fill(`Surprise ${run}`, LIVE);
    await dialog.getByLabel("Only people I choose").check();
    await dialog.getByLabel("Test Guest").check();
    await dialog.getByRole("button", { name: "Share", exact: true }).click();
    await expect(card(page, `Surprise ${run}`)).toBeVisible(LIVE);
    const secret = await card(page, `Surprise ${run}`).getByRole("link").getAttribute("href");

    const other = await member(browser, baseURL);
    await other.goto("/shared");
    await expect(card(other, titles.chief)).toBeVisible(LIVE);
    await expect((await menu(other, titles.chief)).getByRole("menuitem")).toHaveText(["Open", "Download", "Copy link"]);
    await other.keyboard.press("Escape");
    await expect(other.getByText(`Surprise ${run}`)).toHaveCount(0);
    await other.goto(secret!);
    await expect(other.getByRole("heading", { name: "This post isn't available." })).toBeVisible(LIVE);
    await other.goto(`/search?q=Surprise`);
    await expect(other.getByText("0 results")).toBeVisible(LIVE);
    await other.goto(`/search?q=${encodeURIComponent(titles.chief)}`);
    await expect(other.getByRole("link", { name: titles.chief })).toHaveAttribute("href", /\/shared\/[0-9a-f-]{36}$/, LIVE);
    await other.goto("/notifications");
    await expect(other.getByText(titles.chief)).toBeVisible(LIVE);
    await expect(other.getByText(`Surprise ${run}`)).toHaveCount(0);
    await other.context().close();
  });

  test("a chief pins, removes and restores a member's post without being named", async ({ page, browser, baseURL }) => {
    await page.goto("/shared");
    await (await menu(page, titles.note)).getByRole("menuitem", { name: "Pin" }).click();
    await expect(page.getByRole("main").getByRole("listitem").first()).toContainText(titles.note, LIVE);
    await expect(page.getByRole("menuitem")).toHaveCount(0);
    await (await menu(page, titles.note)).getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText(`“${titles.note}” was deleted.`)).toBeVisible(LIVE);
    await expect(card(page, titles.note)).toHaveCount(0, LIVE);

    const other = await member(browser, baseURL);
    await other.goto("/shared/deleted");
    await expect(other.getByRole("listitem").filter({ hasText: titles.note })).toContainText("Removed by a family administrator", LIVE);
    await expect(other.getByRole("button", { name: /^Restore/ })).toHaveCount(0);
    await expect(other.getByRole("main")).not.toContainText("Test Chief");

    // The member's open page follows along without a reload.
    await other.goto("/shared");
    await expect(card(other, titles.page)).toBeVisible(LIVE);
    await expect(card(other, titles.note)).toHaveCount(0);
    await other.waitForTimeout(3000); // the live connection opens after the page
    await page.goto("/shared/deleted");
    await page.getByRole("button", { name: `Restore ${titles.note}` }).click();
    await expect(page.getByRole("listitem").filter({ hasText: titles.note })).toHaveCount(0, LIVE);
    await expect(card(other, titles.note)).toBeVisible(LIVE);
    await other.context().close();
  });

  test("the author edits a post and replaces its file", async ({ browser, baseURL }) => {
    const page = await member(browser, baseURL);
    await page.goto("/shared");
    await (await menu(page, titles.note)).getByRole("menuitem", { name: "Edit" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Description").fill("For the lake", LIVE);
    await dialog.getByTestId("replacement-file").setInputFiles(file("notes2.md", "# Second list"));
    await expect(page.getByText("File replaced.")).toBeVisible(LIVE);
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog).toBeHidden(LIVE);
    await expect(page.getByText("For the lake")).toBeVisible(LIVE);
    await expect(page.getByRole("heading", { name: "Second list" })).toBeVisible(LIVE);
    await expect(page.getByRole("region", { name: "Earlier versions" })).toContainText("notes.md");
    const [download] = await Promise.all([
      page.waitForEvent("download", LIVE),
      page.getByRole("button", { name: "Download notes.md" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("notes.md");
    // Its card shows the new file as it reads, not as it is typed.
    await page.goto("/shared");
    await expect(card(page, titles.note).locator("pre")).toHaveText("Second list", LIVE);
    await page.context().close();
  });

  test("a video plays inside the app and filters narrow the list", async ({ page }) => {
    const dialog = await startSharing(page, "Add link");
    await dialog.getByLabel("Link").fill("https://youtu.be/dQw4w9WgXcQ");
    await dialog.getByRole("button", { name: "Add" }).click();
    await dialog.getByLabel(/^Title of/).fill(titles.link, LIVE);
    await dialog.getByRole("button", { name: "Share", exact: true }).click();
    await expect(card(page, titles.link)).toBeVisible(LIVE);
    await page.getByRole("button", { name: "Links", exact: true }).click();
    await expect(card(page, titles.chief)).toHaveCount(0, LIVE);
    await card(page, titles.link).getByRole("link", { name: titles.link }).click();
    const player = page.locator("iframe");
    await expect(player).toHaveAttribute("src", /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?/, LIVE);
    expect(await player.getAttribute("src")).not.toContain("autoplay");
  });

  test("fits a phone and works in the dark", async ({ page }, info) => {
    await page.goto("/shared");
    await expect(card(page, titles.chief)).toBeVisible(LIVE);
    await page.screenshot({ path: info.outputPath("desktop.png"), fullPage: true });
    await page.setViewportSize({ width: 375, height: 780 });
    for (const [name, path] of [["list", "/shared"], ["detail", (await card(page, titles.page).getByRole("link").getAttribute("href"))!]]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible(LIVE);
      await expect(page.getByText("Loading…")).toHaveCount(0, LIVE);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: info.outputPath(`phone-${name}.png`), fullPage: true });
    }
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.getByRole("dialog").getByRole("link", { name: "Shared", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    // Opening a page applies the saved theme again, so switch after it loads.
    await page.goto("/shared");
    await expect(card(page, titles.chief)).toBeVisible(LIVE);
    await page.getByRole("button", { name: "Toggle color theme" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.screenshot({ path: info.outputPath("phone-dark.png"), fullPage: true });
    await page.getByRole("button", { name: "Share", exact: true }).click();
    await page.getByRole("menuitem", { name: "Add link" }).click();
    await page.getByRole("dialog").getByLabel("Link").fill("http://example.com/");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("dialog").getByLabel(/^Title of/)).toBeVisible(LIVE);
    await page.screenshot({ path: info.outputPath("phone-dark-share.png") });
    page.once("dialog", (question) => void question.accept());
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("shows a PDF in the page, and speaks French", async ({ baseURL, playwright }, info) => {
    // The headless shell has no PDF viewer. Edge has one and comes with Windows.
    const browser = await playwright.chromium.launch({ channel: "msedge" });
    const context = await browser.newContext({ storageState: "e2e/.auth/state.json", baseURL });
    await context.addCookies([{ name: LOCALE_COOKIE, value: "fr", url: baseURL! }]);
    const page = await context.newPage();
    const responses: number[] = [];
    page.on("response", (response) => {
      if (response.url().includes("/storage/v1/object/sign/shared/")) responses.push(response.status());
    });
    await page.goto("/shared");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible(LIVE);
    await expect(page.getByText("Des documents, du code et des liens pour toute la famille.")).toBeVisible(LIVE);
    await page.screenshot({ path: info.outputPath("french.png") });
    await card(page, titles.chief).getByRole("link", { name: titles.chief }).click();
    await expect(page.locator(`iframe[title="${titles.chief}"]`)).toBeVisible(LIVE);
    await expect.poll(() => responses, LIVE).toContain(200);
    await page.waitForTimeout(2000); // the viewer draws after the file arrives
    await page.screenshot({ path: info.outputPath("french-pdf.png") });
    await browser.close();
  });
});
