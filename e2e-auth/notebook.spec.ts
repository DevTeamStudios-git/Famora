// The notebook: saving, two devices, locks, hostile text, roles, pages and the
// import. The offline tests need a production build, like the one in tools.spec.ts.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { NOTEPAD_KEYS, exportScript } from "../src/lib/notes/notepad-pro-export";

const PERSONAL = "/notebook/personal";
const MEMBER = "e2e/.auth/member-state.json";
const PASS = "correct horse battery";
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const synced = (page: Page) => expect(page.getByTestId("note-sync")).toHaveText("Up to date", { timeout: 15_000 });
const sync = async (page: Page) => { await page.getByTestId("note-sync").click(); await synced(page); };
const section = (page: Page, name: string) => page.getByRole("navigation", { name: "Notebook sections" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
const open = async (page: Page, path = PERSONAL) => {
  await page.goto(path);
  await expect(page.getByRole("navigation", { name: "Notebook sections" })).toBeVisible({ timeout: 20_000 });
  // The editor is fetched right after the page.
  await page.waitForLoadState("networkidle").catch(() => {});
  await section(page, "Quick notes");
};
const card = (page: Page, title: string) => page.getByRole("article").filter({ hasText: title });
const editor = (page: Page) => page.getByTestId("rich-note-content");
const saved = (page: Page) => expect(page.getByTestId("note-saved")).toHaveText("Saved");
const done = async (page: Page) => {
  await saved(page);
  await page.getByRole("dialog").getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
};
const add = async (page: Page, title: string, body: string) => {
  await page.getByRole("button", { name: "Take a note…" }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await editor(page).fill(body);
  await done(page);
  await expect(card(page, title)).toBeVisible();
};
const edit = async (page: Page, title: string) => {
  await card(page, title).getByRole("heading").getByRole("button").click();
  await expect(editor(page)).toBeVisible();
};
const rewrite = async (page: Page, title: string, body: string) => { await edit(page, title); await editor(page).fill(body); await done(page); };
const act = async (page: Page, title: string, what: string) => {
  await card(page, title).getByRole("button", { name: /^More for/ }).click();
  await page.getByRole("menuitem", { name: what }).click();
};
const newDocument = async (page: Page, title: string) => {
  await section(page, "Documents");
  await page.getByRole("button", { name: "New document" }).first().click();
  await page.getByLabel("Title", { exact: true }).fill(title);
};
const menu = async (page: Page, name: string, ...items: (string | RegExp)[]) => {
  await page.getByRole("navigation", { name: "Document menus" }).getByRole("button", { name, exact: true }).click();
  for (const item of items) {
    // A submenu closes when the mouse jumps past its edge, which no hand can do.
    await page.waitForTimeout(300);
    const entry = page.getByRole("menuitem", { name: item }).or(page.getByRole("menuitemcheckbox", { name: item })).first();
    await entry.scrollIntoViewIfNeeded();
    const box = (await entry.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 20 });
    await page.mouse.down();
    await page.mouse.up();
  }
};
const paste = (page: Page, html: string) => editor(page).evaluate((element, text) => {
  const data = new DataTransfer();
  data.setData("text/html", text);
  element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
}, html);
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
  await rewrite(page, title, "shop\ncall mum\nread");
  await rewrite(other, title, "shop\ncall\nread\nsleep");
  await expect(page.getByTestId("note-sync")).toContainText("Offline");
  for (const each of [page, other]) await each.context().setOffline(false);
  for (const each of [page, other, page]) { await each.getByTestId("note-sync").click(); await synced(each); }
  for (const each of [page, other]) await expect(card(each, title).locator(".n-cardbody p")).toHaveText(["shop", "call mum", "read", "sleep"]);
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
  await rewrite(page, title, "one o'clock");
  await rewrite(other, title, "two o'clock");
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

test("typing is never lost by a reload, also a moment after the last key", async ({ page }) => {
  const title = name("Draft");
  await open(page);
  await add(page, title, "before");
  await edit(page, title);
  await editor(page).fill("half a sentence");
  // At once, without waiting for a timer.
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Notebook sections" })).toBeVisible({ timeout: 20_000 });
  await edit(page, title);
  await expect(editor(page)).toContainText("half a sentence");
  await done(page);
});

test("with saving off, a note changes only when asked, and nothing typed is lost", async ({ page }) => {
  const title = name("Manual");
  await open(page);
  await add(page, title, "before");
  // The setting stays in this browser, or the tests beside this one would get it too.
  await page.route("**/api/tools/sync", (route) => route.abort());
  await page.goto("/tools/settings");
  await page.getByRole("switch", { name: "Save while typing" }).or(page.getByRole("checkbox", { name: "Save while typing" })).first().click();
  await page.waitForTimeout(800);
  await open(page);
  await edit(page, title);
  await editor(page).fill("not yet");
  await page.waitForTimeout(2500);
  await page.keyboard.press("Escape");
  await expect(card(page, title)).toContainText("before");
  await expect(card(page, title)).toContainText("Has changes you did not save.");
  await page.reload();
  await expect(card(page, title)).toContainText("Has changes you did not save.", { timeout: 15_000 });
  await edit(page, title);
  await expect(editor(page)).toHaveText("not yet");
  await page.getByRole("button", { name: "Discard it" }).click();
  await expect(editor(page)).toHaveText("before");
  await editor(page).fill("now");
  await page.keyboard.press("Control+s");
  await page.keyboard.press("Escape");
  await expect(card(page, title)).toContainText("now");
  await expect(card(page, title)).not.toContainText("Has changes you did not save.");
});

test("a locked note is nowhere to be found until it is unlocked", async ({ page, browser }) => {
  // Making a key from a passphrase is slow on purpose, and this needs many.
  test.slow();
  // One word of its own for each run: an earlier run leaves its note unlocked.
  const word = `Zebra${Date.now()}`;
  const title = `${word} title`;
  const answers: string[] = [];
  await open(page);
  await add(page, title, `${word} secret one`);
  await edit(page, title);
  await editor(page).fill(`${word} secret two`);
  await page.keyboard.press("Control+s");
  await done(page);
  await synced(page);
  expect(await stored(page)).toContain(word);

  await act(page, title, "Lock note");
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
  await card(page, label).getByRole("heading").getByRole("button").click();
  await dialog.getByLabel("Passphrase", { exact: true }).fill("not the passphrase");
  await dialog.getByRole("button", { name: "Unlock" }).click();
  await expect(dialog).toContainText("That passphrase does not open this note.");
  await dialog.getByLabel("Passphrase", { exact: true }).fill(PASS);
  await dialog.getByRole("button", { name: "Unlock" }).click();
  await expect(editor(page)).toHaveText(`${word} secret two`);
  await editor(page).fill(`${word} secret three`);
  await page.waitForTimeout(1500);
  expect(await stored(page)).not.toContain(word);
  await done(page);
  await synced(page);
  expect(await stored(page)).not.toContain(word);
  expect(await page.content()).not.toContain(word);
  expect(answers.join("\n")).not.toContain(word);

  await act(page, label, "History");
  await expect(dialog).toContainText("Encrypted");
  await dialog.getByLabel("Passphrase", { exact: true }).fill(PASS);
  await dialog.getByRole("button", { name: "Unlock earlier versions" }).click();
  await expect(page.getByRole("dialog")).toContainText(`${word} secret one`);
  await page.keyboard.press("Escape");
  await act(page, label, "Remove the lock");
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
  await page.getByRole("button", { name: "Take a note…" }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("dialog").getByRole("button", { name: "Labels" }).click();
  await page.getByLabel("New label").fill(`"><svg onload=alert(2)>`);
  await page.getByLabel("New label").press("Enter");
  await page.getByRole("dialog", { name: "Labels" }).getByRole("button", { name: "Done" }).click();
  await editor(page).click();
  await paste(page, `<p onclick="alert(3)">kept words <a href="javascript:alert(4)">bad link</a> <a href="https://good.test/">good link</a></p><img src="https://evil.test/x.png" onerror="alert(5)"><script>alert(6)</script><iframe src="https://evil.test/"></iframe><style>body{display:none}</style>`);
  await expect(editor(page)).toContainText("kept words bad link good link");
  // The picture is a link now: its website is not told.
  await expect(editor(page).locator("a")).toHaveCount(2);
  await expect(editor(page).locator("img")).toHaveCount(0);
  await expect(editor(page).locator("script, iframe, style, [onclick], [onerror]")).toHaveCount(0);
  await done(page);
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
    await act(page, title, "Share");
    const choice = page.getByRole("dialog").getByRole("combobox").first();
    await choice.selectOption(role);
    await expect(choice).toHaveValue(role);
    await page.keyboard.press("Escape");
    await other.getByTestId("note-sync").click();
  };
  await allow("viewer");
  await expect(card(other, title)).toBeVisible();
  await edit(other, title);
  await expect(editor(other)).toHaveAttribute("contenteditable", "false");
  await other.getByRole("dialog").getByRole("button", { name: "Done", exact: true }).click();
  await allow("commenter");
  await edit(other, title);
  await expect(editor(other)).toHaveAttribute("contenteditable", "false");
  await other.getByRole("dialog").getByRole("button", { name: "Comments" }).click();
  await other.getByPlaceholder("Write a comment…").fill("I agree");
  await other.getByRole("dialog").getByRole("button", { name: "Comment", exact: true }).click();
  await expect(other.getByRole("dialog")).toContainText("I agree");
  await other.getByRole("dialog").getByRole("button", { name: "Done", exact: true }).click();
  await sync(other);
  await allow("editor");
  await edit(other, title);
  // The new role arrives while the note is already open.
  await expect(editor(other)).toHaveAttribute("contenteditable", "true", { timeout: 15_000 });
  await editor(other).fill("ours and theirs");
  await saved(other);
  await synced(other);
  await sync(page);
  await edit(page, title);
  await expect(editor(page)).toHaveText("ours and theirs");
  await expect(page.getByTestId("note-here")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("dialog").getByRole("button", { name: "Comments" }).click();
  await expect(page.getByRole("dialog")).toContainText("I agree");
  // Both have it open: what one writes reaches the other without closing it.
  await editor(other).fill("ours and theirs, live");
  await expect(editor(page)).toHaveText("ours and theirs, live", { timeout: 20_000 });
  for (const each of [other, page]) await done(each);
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
  await rewrite(page, title, "in the air");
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

/** Lines of text that lie across the edge of a page or in its margin. */
const cutLines = (page: Page) => page.evaluate(() => {
  const paper = document.querySelector(".n-paper")!;
  const gaps = [...paper.querySelectorAll(".n-gap")].map((gap) => gap.getBoundingClientRect());
  let cut = 0;
  const walk = document.createTreeWalker(paper.querySelector(".tiptap")!, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    if (walk.currentNode.parentElement!.closest(".n-gap")) continue;
    const range = document.createRange();
    range.selectNodeContents(walk.currentNode);
    for (const line of range.getClientRects()) if (line.height && gaps.some((gap) => line.top < gap.bottom - 2 && line.bottom > gap.top + 2)) cut++;
  }
  return { gaps: gaps.length, cut };
});
test("a long document flows over pages and no line is cut", async ({ page }) => {
  await open(page);
  await newDocument(page, name("Pages"));
  const text = "The quick brown fox jumps over the lazy dog. ";
  await paste(page, `<h1>Report</h1>${Array.from({ length: 30 }, (_, at) => `<p>${at} ${text.repeat((at % 5) + 1)}</p>`).join("")}<p>${text.repeat(120)}</p><ul>${`<li>${text}</li>`.repeat(40)}</ul>`);
  await expect(page.getByTestId("page-count")).toContainText(/of [4-9]/);
  await expect.poll(async () => (await cutLines(page)).gaps).toBeGreaterThan(3);
  expect((await cutLines(page)).cut).toBe(0);
  // Typing at the top moves everything along; another layout does too.
  await editor(page).press("Control+Home");
  await page.keyboard.type("New start ");
  for (let at = 0; at < 6; at++) await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  expect((await cutLines(page)).cut).toBe(0);
  await menu(page, "Layout", "Orientation", "Landscape");
  await page.waitForTimeout(700);
  expect((await cutLines(page)).cut).toBe(0);
  // Kept with the document.
  await saved(page);
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Open documents" })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("navigation", { name: "Open documents" }).getByRole("button", { name: /^Pages/ }).last().click();
  await expect.poll(() => page.locator(".n-paper").evaluate((paper) => (paper as HTMLElement).offsetWidth > 1000)).toBe(true);
});

test("open documents keep their own text, also when one is closed", async ({ page }) => {
  const [first, second] = [name("First"), name("Second")];
  await open(page);
  await newDocument(page, first);
  await editor(page).fill("text of the first");
  await page.keyboard.press("Alt+n");
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("");
  await page.getByLabel("Title", { exact: true }).fill(second);
  await editor(page).fill("text of the second");
  const tabs = page.getByRole("navigation", { name: "Open documents" });
  await tabs.getByRole("button", { name: first, exact: true }).click();
  await expect(editor(page)).toHaveText("text of the first");
  await tabs.getByRole("button", { name: `Close ${first}` }).click();
  await expect(tabs).not.toContainText(first);
  await page.reload();
  await expect(tabs).toContainText(second, { timeout: 20_000 });
  await section(page, "Documents");
  await expect(card(page, first)).toContainText("text of the first");
  await expect(card(page, second)).toContainText("text of the second");
});

test("an earlier version comes back, and what it replaced stays in the history", async ({ page }) => {
  const title = name("History");
  await open(page);
  await newDocument(page, title);
  await editor(page).fill("version one");
  await saved(page);
  await page.keyboard.press("Control+s");
  await synced(page);
  await editor(page).fill("version two");
  await saved(page);
  await synced(page);
  await menu(page, "File", "History");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("listitem").filter({ hasText: "version one" }).first().getByRole("button", { name: "Restore this version" }).click();
  await expect(dialog).toBeHidden();
  await expect(editor(page)).toHaveText("version one");
  await synced(page);
  // The message about it lies over the lower part of the menu until it goes.
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 12_000 });
  await menu(page, "File", "History");
  await expect(dialog.getByRole("listitem").filter({ hasText: "version two" })).not.toHaveCount(0);
});

test("suggested changes wait until someone decides", async ({ page }) => {
  await open(page);
  await newDocument(page, name("Tracked"));
  await editor(page).fill("keep this word");
  await menu(page, "Review", "Track Changes");
  await editor(page).press("End");
  await page.keyboard.type(" added");
  for (let at = 0; at < 4; at++) await editor(page).press("Home");
  await page.keyboard.press("Control+Shift+ArrowRight");
  await page.keyboard.press("Delete");
  await expect(editor(page).locator("ins")).toHaveText(" added");
  await expect(editor(page).locator("del")).toContainText("keep");
  await menu(page, "Review", "Suggested changes");
  await page.getByRole("button", { name: "Accept all" }).click();
  await expect(editor(page)).toHaveText("this word added");
  await expect(editor(page).locator("ins, del")).toHaveCount(0);
});

test("find and replace puts in exactly what was typed", async ({ page }) => {
  await open(page);
  await newDocument(page, name("Replace"));
  await editor(page).fill("cost cost Cost");
  await page.keyboard.press("Control+f");
  await page.getByLabel("Find", { exact: true }).fill("cost");
  await page.getByLabel("Replace with").fill("$& $1 $$");
  await page.getByRole("button", { name: "Replace all" }).click();
  await expect(editor(page)).toHaveText("$& $1 $$ $& $1 $$ $& $1 $$");
});

test("what is exported can be opened again, and nothing in it runs", async ({ page }) => {
  await open(page);
  await newDocument(page, name("Export"));
  await paste(page, "<h2>Trip</h2><p><b>Bring</b> &lt;script&gt;alert(1)&lt;/script&gt;</p><table><tr><th>A</th><td>1</td></tr></table>");
  await page.keyboard.press("Control+e");
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("dialog").getByRole("button", { name: "Download" }).click()]);
  const path = await file.path();
  const html = (await import("node:fs")).readFileSync(path, "utf8");
  expect(html).toContain("&lt;script&gt;");
  expect(html).not.toMatch(/<script/i);
  await section(page, "Documents").catch(async () => { await page.getByRole("button", { name: "Back", exact: true }).click(); });
  await page.getByTestId("open-file").setInputFiles({ name: "trip.html", mimeType: "text/html", buffer: Buffer.from(html) });
  await expect(editor(page).locator("h2")).toHaveText("Trip");
  await expect(editor(page).locator("strong")).toHaveText("Bring");
  await expect(editor(page).locator("table")).toHaveCount(1);
});

test("a picture is stored once, shown again, and encrypted when its note is locked", async ({ page, browser }) => {
  const title = name("Picture");
  await open(page);
  await add(page, title, "with a picture");
  await edit(page, title);
  await editor(page).evaluate((element, data) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], "dot.png", { type: "image/png" }));
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
  }, PNG);
  await expect(editor(page).locator("img")).toHaveCount(1);
  await done(page);
  await synced(page);
  const other = await device(browser);
  await open(other);
  await expect(card(other, title).locator("img")).toBeVisible({ timeout: 15_000 });
  await other.context().close();
  await act(page, title, "Lock note");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Passphrase", { exact: true }).fill(PASS);
  await dialog.getByLabel("Repeat the passphrase").fill(PASS);
  const label = name("Sealed");
  await dialog.getByLabel("Name shown while locked").fill(label);
  await dialog.getByLabel("I have kept the passphrase somewhere safe.").check();
  await dialog.getByRole("button", { name: "Lock note" }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await synced(page);
  const readable = await page.evaluate(async () => {
    const wait = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    let count = 0;
    for (const { name: base } of await indexedDB.databases()) {
      const database = await wait(indexedDB.open(base!));
      for (const table of database.objectStoreNames) for (const row of (await wait(database.transaction(table).objectStore(table).getAll())) as { pageId?: string; lock?: unknown; bytes?: Uint8Array }[]) if (row?.bytes && row.lock && row.bytes[0] === 0x89 && row.bytes[1] === 0x50) count++;
      database.close();
    }
    return count;
  });
  expect(readable).toBe(0);
  await card(page, label).getByRole("heading").getByRole("button").click();
  await dialog.getByLabel("Passphrase", { exact: true }).fill(PASS);
  await dialog.getByRole("button", { name: "Unlock" }).click();
  await expect(editor(page).locator("img")).toHaveCount(1, { timeout: 15_000 });
});

test("folders, archive and trash keep a note until it is deleted for good", async ({ page }) => {
  const [title, folder] = [name("Filed"), name("Folder")];
  await open(page);
  await add(page, title, "somewhere");
  await act(page, title, "Move to folder");
  await page.getByLabel("New folder").fill(folder);
  await page.getByLabel("New folder").press("Enter");
  await expect(card(page, title)).toContainText(folder);
  await section(page, folder);
  await expect(card(page, title)).toBeVisible();
  await act(page, title, "Archive");
  await expect(card(page, title)).toHaveCount(0);
  await section(page, "Archive");
  await act(page, title, "Move to trash");
  await section(page, "Trash");
  await act(page, title, "Delete for good");
  await page.getByRole("dialog").getByRole("button", { name: "Delete for good" }).click();
  await expect(card(page, title)).toHaveCount(0);
  await synced(page);
  await page.reload();
  await section(page, "Trash");
  await synced(page);
  await expect(card(page, title)).toHaveCount(0);
});

test("a reminder shows once its time has come, and only until it is put away", async ({ page }) => {
  const title = name("Reminder");
  await open(page);
  await add(page, title, "call");
  await page.clock.install();
  await page.reload();
  await expect(card(page, title)).toBeVisible({ timeout: 20_000 });
  await act(page, title, "Reminder");
  await page.getByRole("button", { name: "In an hour" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  const due = page.getByTestId("due-reminders").getByRole("alert").filter({ hasText: title });
  await expect(due).toHaveCount(0);
  await page.clock.fastForward("01:01:00");
  await expect(due).toBeVisible();
  await due.getByRole("button", { name: "Done" }).click();
  await expect(due).toHaveCount(0);
  await page.reload();
  await expect(card(page, title)).toBeVisible({ timeout: 20_000 });
  await expect(due).toHaveCount(0);
});

test("notes from NotePad Pro arrive whole, once, and without the secret key", async ({ page }) => {
  test.slow();
  const [doc, shop, secret] = [name("Old document"), name("Old list"), `wizard${Date.now()}`];
  // The export runs on a page of the old address that does not exist.
  await page.route("http://old.test/**", (route) => route.fulfill({ status: 404, contentType: "text/html", body: "<title>404</title>Not found" }));
  await page.goto("http://old.test/notepad/famora-export-no-such-page");
  await page.evaluate(([titles, png]) => {
    localStorage.setItem("notepad-all-documents", JSON.stringify([{ id: 0, title: "Untitled Document", pages: [""] }, { id: 3, title: titles[0], pages: ["<h1>Plan</h1>Line <b>two</b><img src=x onerror=alert(1)>", "second page"] }]));
    localStorage.setItem("np-quick-notes", JSON.stringify([
      { id: `n_${titles[2]}`, title: titles[1], body: "[ ] milk\n[x] bread", color: "nc-red", pinned: true, labels: [], image: `data:image/png;base64,${png}`, createdAt: 1700000000000, updatedAt: 1700000100000 },
      { id: `m_${titles[2]}`, title: "Bank", body: titles[2], lockedBody: titles[2], encrypted: true, pinHash: "7c9e", labels: [], createdAt: 1700000000000, updatedAt: 1700000000000 },
    ]));
    localStorage.setItem("np-ai-key", "never-leaves");
  }, [[doc, shop, secret], PNG] as const);
  const before = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  const say = { title: "", intro: "", button: "Save", done: "{documents} {notes}", none: "none", blank: "", running: "" };
  page.on("dialog", (dialog) => void dialog.dismiss());
  const [file] = await Promise.all([page.waitForEvent("download"), page.evaluate(exportScript(say))]);
  const text = (await import("node:fs")).readFileSync(await file.path(), "utf8");
  expect(text).not.toContain("never-leaves");
  expect(NOTEPAD_KEYS as readonly string[]).not.toContain("np-ai-key");
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).toBe(before);

  const bring = async (pass: string) => {
    await section(page, "Import from NotePad Pro");
    await page.getByTestId("import-file").setInputFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from(text) });
    const plan = page.getByTestId("import-plan");
    await expect(plan).toContainText("Your first document is empty in this file");
    if (pass) { await page.getByLabel("Passphrase", { exact: true }).fill(pass); await page.getByLabel("Repeat the passphrase").fill(pass); }
    await page.getByRole("button", { name: "Add to my notebook" }).click();
    await expect(page.getByTestId("import-result")).toBeVisible({ timeout: 30_000 });
    const said = await page.getByTestId("import-result").innerText();
    await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
    return said;
  };
  await open(page);
  expect(await bring("")).toContain("Locked notes left out because no passphrase was given: 1");
  await expect(card(page, shop)).toContainText("milk");
  await expect(card(page, shop).locator("img")).toBeVisible();
  await section(page, "Documents");
  await expect(card(page, doc)).toContainText("second page");
  const again = await bring(PASS);
  expect(again).toContain("Notes added: 1.");
  await synced(page);
  expect(await stored(page)).not.toContain(secret);
  await expect(card(page, doc)).toHaveCount(1);
});

test("everything fits and can be reached on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(PERSONAL);
  await page.getByRole("button", { name: "New document" }).first().click({ timeout: 20_000 });
  await page.getByLabel("Title", { exact: true }).fill(name("Phone"));
  await editor(page).fill("small");
  await saved(page);
  const small = () => page.evaluate(async () => { await Promise.all(document.getAnimations().filter((one) => one.effect?.getTiming().iterations !== Infinity).map((one) => one.finished.catch(() => {}))); return {
    wide: document.documentElement.scrollWidth,
    tiny: [...document.querySelectorAll<HTMLElement>(".suite button, .suite a, .suite input:not([type=file]):not([type=checkbox])")].filter((item) => item.offsetParent && !item.closest(".n-text"))
      // The whole card is what opens a note.
      .map((item) => (item.classList.contains("n-open") ? item.closest<HTMLElement>(".n-card")! : item)).map((item) => [item.getAttribute("aria-label") ?? item.textContent, Math.round(item.getBoundingClientRect().height)] as const).filter(([, height]) => height < 43.5),
  }; });
  expect(await small()).toEqual({ wide: 320, tiny: [] });
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("article").first()).toBeVisible();
  expect(await small()).toEqual({ wide: 320, tiny: [] });
});

test("menus and dialogs work with the keyboard and give the focus back", async ({ page }) => {
  await open(page);
  await newDocument(page, name("Keys"));
  await editor(page).fill("words");
  await saved(page);
  const view = page.getByRole("navigation", { name: "Document menus" }).getByRole("button", { name: "View", exact: true });
  await view.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemcheckbox", { name: "Outline" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(view).toBeFocused();
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(view).toBeFocused();
});

test("printing gives only the note, on its own paper, and cannot run anything", async ({ page }) => {
  await open(page);
  await newDocument(page, name("Print"));
  await editor(page).fill("<script>alert(1)</script> on paper");
  await saved(page);
  await page.evaluate(() => {
    const seen = window as unknown as { printed?: [string | null, string] };
    new MutationObserver((changes) => { for (const { addedNodes } of changes) for (const node of addedNodes) if (node instanceof HTMLIFrameElement) seen.printed = [node.getAttribute("sandbox"), node.srcdoc]; }).observe(document.body, { childList: true });
  });
  await page.keyboard.press("Control+p");
  await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { printed?: unknown }).printed))).toBe(true);
  const [sandbox, html] = await page.evaluate(() => (window as unknown as { printed: [string, string] }).printed);
  expect(sandbox).not.toContain("allow-scripts");
  expect(html).toContain("&lt;script&gt;alert(1)");
  expect(html).toMatch(/@page\{size:A4/);
});
