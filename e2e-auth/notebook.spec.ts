// The notebook: saving, two devices, locks, hostile text and roles. The offline
// test needs a production build, like the one in tools.spec.ts.
import { expect, test, type Browser, type Page } from "@playwright/test";

const PERSONAL = "/notebook/personal";
const MEMBER = "e2e/.auth/member-state.json";
const PASS = "correct horse battery";
const synced = (page: Page) => expect(page.getByTestId("note-sync")).toHaveText("Up to date", { timeout: 15_000 });
const open = async (page: Page, path = PERSONAL) => {
  await page.goto(path);
  await expect(page.getByRole("button", { name: "Add new" })).toBeVisible({ timeout: 20_000 });
  // The editor is fetched right after the page.
  await page.waitForLoadState("networkidle").catch(() => {});
};
const card = (page: Page, title: string) => page.getByRole("article").filter({ hasText: title });
const editor = (page: Page) => page.getByTestId("rich-note-content");
const save = async (page: Page) => {
  await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
};
const add = async (page: Page, title: string, body: string) => {
  await page.getByRole("button", { name: "Add new" }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await editor(page).fill(body);
  await save(page);
  await expect(card(page, title)).toBeVisible();
};
const edit = async (page: Page, title: string) => {
  await card(page, title).getByRole("button", { name: "Edit", exact: true }).click();
  await expect(editor(page)).toBeVisible();
};
const device = async (browser: Browser, state = "e2e/.auth/state.json") => (await browser.newContext({ storageState: state })).newPage();
const name = (what: string) => `${what} ${Date.now()}`;
/** Everything this browser keeps, as text. */
const stored = (page: Page) =>
  page.evaluate(async () => {
    const wait = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const parts = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })];
    for (const { name } of await indexedDB.databases()) {
      const database = await wait(indexedDB.open(name!));
      for (const table of database.objectStoreNames) parts.push(JSON.stringify(await wait(database.transaction(table).objectStore(table).getAll())));
      database.close();
    }
    for (const cache of await caches.keys()) {
      const kept = await caches.open(cache);
      for (const key of await kept.keys()) if (!key.url.includes("/_next/static/")) parts.push(await (await kept.match(key))!.text());
    }
    return parts.join("\n");
  });

test("two devices keep what they wrote offline", async ({ page, browser }) => {
  const title = name("Offline");
  await open(page);
  await add(page, title, "shop\ncall\nread");
  await synced(page);
  const other = await device(browser);
  await open(other);
  await expect(card(other, title)).toBeVisible();
  for (const each of [page, other]) await each.context().setOffline(true);
  await edit(page, title);
  await editor(page).fill("shop\ncall mum\nread");
  await save(page);
  await edit(other, title);
  await editor(other).fill("shop\ncall\nread\nsleep");
  await save(other);
  await expect(page.getByTestId("note-sync")).toContainText("Offline");
  for (const each of [page, other]) await each.context().setOffline(false);
  for (const each of [page, other, page]) { await each.getByTestId("note-sync").click(); await synced(each); }
  for (const each of [page, other]) await expect(card(each, title)).toContainText("shop\ncall mum\nread\nsleep");
  await other.context().close();
});

test("the same line written twice stays twice, and the member is told", async ({ page, browser }) => {
  const title = name("Twice");
  await open(page);
  await add(page, title, "noon");
  await synced(page);
  const other = await device(browser);
  await open(other);
  await expect(card(other, title)).toBeVisible();
  await page.context().setOffline(true);
  await edit(page, title);
  await editor(page).fill("one o'clock");
  await save(page);
  await edit(other, title);
  await editor(other).fill("two o'clock");
  await save(other);
  await synced(other);
  await page.context().setOffline(false);
  await page.getByTestId("note-sync").click();
  await synced(page);
  await expect(card(page, title)).toContainText("one o'clock");
  await expect(card(page, title)).toContainText("two o'clock");
  await expect(card(page, title)).toContainText("Changed on two devices.");
  await card(page, title).getByRole("button", { name: "Got it" }).click();
  await expect(card(page, title)).not.toContainText("Changed on two devices.");
  await other.context().close();
});

test("typing is never lost by a reload", async ({ page }) => {
  const title = name("Draft");
  await open(page);
  await add(page, title, "before");
  await edit(page, title);
  await editor(page).fill("half a sentence");
  // At once, without waiting for a timer.
  await page.keyboard.press("Escape");
  await expect(card(page, title)).toContainText("Has changes you did not save.");
  await page.reload();
  await expect(card(page, title)).toContainText("Has changes you did not save.", { timeout: 15_000 });
  await edit(page, title);
  await expect(editor(page)).toContainText("half a sentence");
  await page.getByRole("button", { name: "Discard it" }).click();
  await expect(editor(page)).toHaveText("before");
  await page.keyboard.press("Escape");
  await expect(card(page, title)).not.toContainText("Has changes you did not save.");
});

test("a locked note is nowhere to be found until it is unlocked", async ({ page, browser }) => {
  // One word of its own for each run: an earlier run leaves its note unlocked.
  const word = `Zebra${Date.now()}`;
  const title = `${word} title`;
  const answers: string[] = [];
  await open(page);
  await add(page, title, `${word} secret one`);
  await edit(page, title);
  await editor(page).fill(`${word} secret two`);
  await save(page);
  await synced(page);
  await page.waitForTimeout(3500);
  expect(await stored(page)).toContain(word);

  await card(page, title).getByRole("button", { name: "Lock note" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("If you lose the passphrase, nobody can open this note again.");
  await dialog.getByLabel("Passphrase", { exact: true }).fill(PASS);
  await dialog.getByLabel("Repeat the passphrase").fill(PASS);
  const label = name("Locked");
  await dialog.getByLabel("Name shown while locked").fill(label);
  await expect(dialog.getByRole("button", { name: "Lock note" })).toBeDisabled();
  await dialog.getByLabel("I have kept the passphrase somewhere safe.").check();
  await dialog.getByRole("button", { name: "Lock note" }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await expect(card(page, label)).toContainText("This note is locked.");

  page.on("response", async (response) => { if (response.url().includes("/notebook")) answers.push(await response.text().catch(() => "")); });
  await page.reload();
  await synced(page);
  await expect(card(page, label)).toBeVisible();
  expect(await stored(page)).not.toContain(word);
  expect(await page.content()).not.toContain(word);
  await page.goto(`/search?q=${word}`);
  expect(await page.locator("main").innerText()).not.toContain(title);
  await open(page);

  // Unlocked: readable on the screen, still not in storage.
  await card(page, label).getByRole("button", { name: "Unlock", exact: true }).click();
  await dialog.getByLabel("Passphrase", { exact: true }).fill("not the passphrase");
  await dialog.getByRole("button", { name: "Unlock" }).click();
  await expect(dialog).toContainText("That passphrase does not open this note.");
  await dialog.getByLabel("Passphrase", { exact: true }).fill(PASS);
  await dialog.getByRole("button", { name: "Unlock" }).click();
  await expect(editor(page)).toHaveText(`${word} secret two`);
  await editor(page).fill(`${word} secret three`);
  await page.waitForTimeout(1500);
  expect(await stored(page)).not.toContain(word);
  await save(page);
  await synced(page);
  expect(await stored(page)).not.toContain(word);
  expect(await page.content()).not.toContain(word);
  expect(answers.join("\n")).not.toContain(word);

  await card(page, label).getByRole("button", { name: "History" }).click();
  await expect(dialog).toContainText("Encrypted");
  await dialog.getByRole("button", { name: "Unlock earlier versions" }).click();
  await page.getByLabel("Passphrase", { exact: true }).fill(PASS);
  await page.getByRole("button", { name: "Unlock", exact: true }).last().click();
  await expect(page.getByRole("dialog")).toContainText(`${word} secret one`);
  await page.keyboard.press("Escape");
  await card(page, label).getByRole("button", { name: "Remove the lock" }).click();
  await dialog.getByLabel("Passphrase", { exact: true }).fill(PASS);
  await dialog.getByRole("button", { name: "Unlock" }).click();
  await expect(card(page, title)).toContainText(`${word} secret three`);
  await synced(page);
  const other = await device(browser);
  await open(other);
  await expect(card(other, title)).toContainText(`${word} secret three`);
  await other.context().close();
});

test("nothing in a title, tag, link or paste can run", async ({ page }) => {
  const ran: string[] = [];
  page.on("dialog", (dialog) => { ran.push(dialog.message()); void dialog.dismiss(); });
  const outside: string[] = [];
  page.on("request", (request) => { if (request.url().includes("evil.test")) outside.push(request.url()); });
  await open(page);
  const title = `<img src=x onerror=alert(1)> ${Date.now()}`;
  await page.getByRole("button", { name: "Add new" }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Tags").fill(`"><svg onload=alert(2)>`);
  await editor(page).click();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData("text/html", `<p onclick="alert(3)">kept words <a href="javascript:alert(4)">bad link</a> <a href="https://good.test/">good link</a></p><img src="https://evil.test/x.png" onerror="alert(5)"><script>alert(6)</script><iframe src="https://evil.test/"></iframe><style>body{display:none}</style>`);
    document.querySelector("[data-testid=rich-note-content]")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(editor(page)).toContainText("kept words bad link good link");
  await expect(editor(page).locator("a")).toHaveCount(1);
  await expect(editor(page).locator("img, script, iframe, style")).toHaveCount(0);
  await save(page);
  await synced(page);
  await page.reload();
  await expect(card(page, title)).toBeVisible();
  await page.goto(`/search?q=${encodeURIComponent("<img src=x")}`);
  await page.waitForTimeout(500);
  expect(ran).toEqual([]);
  expect(outside).toEqual([]);
});

test("the page's policy stops scripts that are not Famora's", async ({ page }) => {
  const response = await page.goto(PERSONAL);
  const policy = response!.headers()["content-security-policy"];
  expect(policy).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  const again = (await page.goto(PERSONAL))!.headers()["content-security-policy"];
  expect(again).not.toBe(policy);
  const ran = await page.evaluate(async () => {
    const holder = document.createElement("div");
    holder.innerHTML = `<img src="data:," onerror="window.hacked = 1"><a id="bad" href="javascript:window.hacked = 2">x</a>`;
    document.body.append(holder);
    holder.querySelector<HTMLElement>("#bad")!.click();
    document.body.insertAdjacentHTML("beforeend", `<iframe srcdoc="<script>parent.hacked = 3</script>"></iframe>`);
    await new Promise((resolve) => setTimeout(resolve, 800));
    return (window as { hacked?: number }).hacked ?? 0;
  });
  expect(ran).toBe(0);
});

test("a shared note can be read or edited as its owner decided", async ({ page, browser }) => {
  const title = name("Shared");
  await open(page);
  await add(page, title, "ours");
  await synced(page);
  const other = await device(browser, MEMBER);
  await open(other);
  await expect(card(other, title)).toHaveCount(0);
  const allow = async (role: string) => {
    await card(page, title).getByRole("button", { name: "Share note" }).click();
    const choice = page.getByRole("dialog").getByRole("combobox").first();
    await choice.selectOption(role);
    await expect(choice).toHaveValue(role);
    await page.keyboard.press("Escape");
    await other.getByTestId("note-sync").click();
  };
  await allow("viewer");
  await expect(card(other, title)).toBeVisible();
  await expect(card(other, title).getByRole("button")).toHaveCount(0);
  await allow("editor");
  await edit(other, title);
  await editor(other).fill("ours and theirs");
  await save(other);
  await synced(other);
  await page.getByTestId("note-sync").click();
  await expect(card(page, title)).toContainText("ours and theirs");
  await allow("none");
  await expect(card(other, title)).toHaveCount(0);
  await other.context().close();
});

test("the server only answers the member who asks", async ({ page }) => {
  await open(page);
  const ask = (headers: Record<string, string>, body = '{"known":{},"changes":[]}') =>
    page.evaluate(async ([extra, text]) => (await fetch("/api/notebook/sync", { method: "POST", headers: { "Content-Type": "application/json", ...(extra as object) }, body: text as string })).status, [headers, body] as const);
  expect(await ask({})).toBe(401);
  expect(await ask({ "X-Famora-User": "99999999-9999-4999-8999-999999999999" })).toBe(401);
});

test("it opens, edits and saves without a connection", async ({ page }) => {
  const title = name("Plane");
  await open(page);
  await add(page, title, "on the ground");
  await synced(page);
  await page.waitForTimeout(3500);
  test.skip(!(await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()) !== undefined)), "Needs a production build.");
  await expect.poll(() => page.evaluate(async (path) => Boolean(await caches.match(path)), PERSONAL), { timeout: 20_000 }).toBe(true);
  // Files fetched after the page was kept, like the editor, are kept on the next visit.
  await page.reload();
  await page.waitForTimeout(4000);
  await page.context().setOffline(true);
  await page.reload();
  await expect(card(page, title)).toBeVisible({ timeout: 20_000 });
  await edit(page, title);
  await editor(page).fill("in the air");
  await save(page);
  await page.reload();
  await expect(card(page, title)).toContainText("in the air", { timeout: 20_000 });
  await page.context().setOffline(false);
  await page.getByTestId("note-sync").click();
  await synced(page);
});

test("signing out leaves no note behind", async ({ browser }) => {
  const page = await device(browser, MEMBER);
  await open(page);
  await synced(page);
  await page.context().clearCookies();
  await page.goto("/login");
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).map((db) => db.name).filter((item) => item?.startsWith("famora-notes")))).toEqual([]);
  await page.context().close();
});
