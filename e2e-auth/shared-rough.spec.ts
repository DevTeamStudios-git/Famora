import { writeFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { compoundFile, ooxml, WORD, zip } from "./sample-files";

// The Shared section when things aren't smooth: drag and drop, lost
// connections, cancelled uploads and files at the size limits.

const LIVE = { timeout: 30_000 };
const MB = 1024 * 1024;
const run = Date.now();
type Sample = { name: string; content: string | Buffer };

const buffer = ({ name, content }: Sample) => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from(content) });
const card = (page: Page, title: string) => page.getByRole("listitem").filter({ hasText: title });
const pickFiles = async (page: Page, ...files: Sample[]) => {
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await page.getByRole("menuitem", { name: "Upload file" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("shared-files").setInputFiles(files.map(buffer));
  return dialog;
};
/** Back to the list the way a person goes there. */
const openList = async (page: Page) => {
  const back = page.getByRole("main").getByRole("link", { name: "Shared", exact: true });
  if (await back.isVisible()) await back.click();
  await expect(page.getByRole("heading", { name: "Shared", level: 1 })).toBeVisible(LIVE);
};
const share = async (dialog: Locator) => {
  await dialog.getByRole("button", { name: /^Share/ }).click();
  await expect(dialog).toBeHidden(LIVE);
};

/** Drags files over a point. Chromium gets a real drag; the others an imitation. */
async function drag(page: Page, info: TestInfo, files: Sample[], at: { x: number; y: number }, steps: string[]) {
  if (info.project.name === "chromium") {
    const paths = files.map((file) => path.resolve(info.outputPath(file.name)));
    await Promise.all(files.map((file, i) => writeFile(paths[i], file.content)));
    const session = await page.context().newCDPSession(page);
    const data = { items: [], files: paths, dragOperationsMask: 1 };
    for (const type of steps)
      await session.send("Input.dispatchDragEvent", { type: type as "dragEnter", ...at, data });
    await session.detach();
    return;
  }
  await page.evaluate(
    ({ files, at, steps }) => {
      const dataTransfer = new DataTransfer();
      for (const file of files) dataTransfer.items.add(new File([file.content], file.name));
      const target = document.elementFromPoint(at.x, at.y) ?? document.body;
      for (const step of steps)
        target.dispatchEvent(
          new DragEvent(step.toLowerCase(), { bubbles: true, cancelable: true, composed: true, dataTransfer, clientX: at.x, clientY: at.y }),
        );
    },
    { files: files.map((file) => ({ name: file.name, content: String(file.content) })), at, steps },
  );
}

/** Files this test family has in storage. */
async function storedFiles(): Promise<number> {
  const database = new Client({ connectionString: process.env.DIRECT_URL });
  await database.connect();
  try {
    const { rows } = await database.query(
      "SELECT count(*)::int AS n FROM storage.objects WHERE bucket_id = 'shared' AND name LIKE $1 || '/%'",
      [process.env.FAMORA_FAMILY_ID],
    );
    return rows[0].n;
  } finally {
    await database.end();
  }
}

test("dropping files anywhere on the page starts sharing them", async ({ page }, info) => {
  await page.goto("/shared");
  const files = [
    { name: "dropped one.txt", content: "First" },
    { name: "dropped two.md", content: "# Second" },
  ];
  const middle = { x: 640, y: 400 };
  const hint = page.getByText("Drop files to share them");
  // The page takes a moment to come alive, so drag until it answers.
  await expect(async () => {
    await drag(page, info, files, middle, ["dragEnter", "dragOver"]);
    await expect(hint).toBeVisible({ timeout: 500 });
  }).toPass(LIVE);
  await expect(hint).toBeHidden(); // nothing more heard: the drag left

  await drag(page, info, files, middle, ["dragEnter", "dragOver", "drop"]);
  await expect(hint).toBeHidden();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Title of dropped one.txt")).toBeVisible(LIVE);
  await expect(dialog.getByLabel("Title of dropped two.md")).toBeVisible(LIVE);

  // A drop inside the dialog's box adds a file...
  const box = (await dialog.getByRole("button", { name: /Choose files/ }).boundingBox())!;
  await drag(page, info, [{ name: "third.txt", content: "Third" }], { x: box.x + 20, y: box.y + 20 }, ["dragEnter", "dragOver", "drop"]);
  await expect(dialog.getByLabel("Title of third.txt")).toBeVisible(LIVE);
  // ...and one that misses it must not open the file and lose everything.
  await drag(page, info, [{ name: "missed.txt", content: "Missed" }], { x: 5, y: 5 }, ["dragEnter", "dragOver", "drop"]);
  await page.waitForTimeout(1000);
  await expect(page).toHaveURL(/\/shared$/);
  await expect(dialog.getByRole("listitem")).toHaveCount(3);

  await dialog.getByLabel("Title of dropped one.txt").fill(`Dropped ${run}`);
  await share(dialog);
  await expect(card(page, `Dropped ${run}`)).toBeVisible(LIVE);
});

test("says when it is offline, and recovers", async ({ page, context }) => {
  test.setTimeout(120_000);
  const title = `Connection ${Date.now()}`;
  const content = `Still here ${title}`;
  await page.goto("/shared");
  const dialog = await pickFiles(page, { name: "connection.txt", content });
  await dialog.getByLabel("Title of connection.txt").fill(title, LIVE);

  // The connection drops just before sharing: nothing typed is lost.
  await context.setOffline(true);
  await dialog.getByRole("button", { name: "Share", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("This could not be shared. Please try again.", LIVE);
  await expect(dialog.getByLabel("Title of connection.txt")).toHaveValue(title);
  // A file added now fails by itself, then works once back online.
  await dialog.getByTestId("shared-files").setInputFiles(buffer({ name: "later.txt", content: "Later" }));
  await expect(dialog.getByText("The file could not be uploaded. Please try again.")).toBeVisible(LIVE);
  await context.setOffline(false);
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(dialog.getByLabel("Title of later.txt")).toBeVisible(LIVE);
  await share(dialog);
  await expect(card(page, title)).toBeVisible(LIVE);

  await context.setOffline(true);
  await expect(page.getByRole("status").filter({ hasText: "You're offline" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Share", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: `More actions for ${title}` }).click();
  await page.getByRole("menuitem", { name: "Download" }).click();
  await expect(page.getByText("The file could not be opened. Please try again.")).toBeVisible(LIVE);
  // Nothing here may replace the app with the browser's error page.
  await expect(page.getByRole("button", { name: "Documents", exact: true })).toBeDisabled();
  await page.getByRole("searchbox").fill("Connection");
  await card(page, title).getByRole("link", { name: title }).click();
  await expect(page.getByText("Check your connection, then try again.")).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.getByRole("heading", { name: "Shared", level: 1 })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole("status").filter({ hasText: "You're offline" })).toHaveCount(0);
  await expect(page).toHaveURL(/q=Connection/, LIVE); // the search typed offline runs now
  await card(page, title).getByRole("link", { name: title }).click();
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible(LIVE);
  await expect(page.getByRole("main").getByText(content)).toBeVisible(LIVE);
  await expect(page.getByText("Loading…")).toHaveCount(0, LIVE);
  // Opening and closing the editor needs no connection; saving says so.
  await context.setOffline(true);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Your changes could not be saved. Please try again.", LIVE);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("main").getByText(content)).toBeVisible();
  await context.setOffline(false);
});

test("an upload can be cancelled partway, leaving nothing behind", async ({ page }) => {
  // Hold the transfer so there is time to cancel it.
  let started = 0;
  await page.route("**/storage/v1/object/upload/sign/**", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    started++;
    await new Promise((resolve) => setTimeout(resolve, 4000));
    await route.continue().catch(() => {});
  });
  await page.goto("/shared");
  const before = await storedFiles();
  const dialog = await pickFiles(page, { name: "slow.txt", content: "x".repeat(5 * MB) }, { name: "kept.txt", content: "kept" });
  await expect(dialog.getByRole("progressbar", { name: "Uploading slow.txt" })).toBeVisible(LIVE);
  await expect.poll(() => started, LIVE).toBe(2);
  await dialog.getByRole("button", { name: "Remove slow.txt" }).click();
  await expect(dialog.getByRole("listitem")).toHaveCount(1);
  await expect(dialog.getByLabel("Title of kept.txt")).toBeVisible(LIVE);
  await expect.poll(storedFiles, LIVE).toBe(before + 1);
  page.once("dialog", (question) => void question.accept());
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(storedFiles, LIVE).toBe(before);
});

test("files at the limit work, and larger ones are refused", async ({ page }) => {
  test.setTimeout(180_000);
  const line = "All work and no play makes for a long text file. ";
  const text = (line.repeat(20) + "\n").repeat(Math.ceil((10 * MB) / (line.length * 20 + 1))).slice(0, 10 * MB);
  const minified = "var a=1;".repeat((2 * MB) / 8); // one line of 2 MB
  const lines = "const value = 1;\n".repeat(Math.floor((2 * MB) / 17));
  await page.goto("/shared");
  const dialog = await pickFiles(
    page,
    { name: "big.txt", content: text },
    { name: "minified.js", content: minified },
    { name: "lines.js", content: lines },
    { name: "too-big.txt", content: text + "x" },
    { name: "too-big.js", content: minified + ";" },
  );
  for (const name of ["big.txt", "minified.js", "lines.js"])
    await dialog.getByLabel(`Title of ${name}`).fill(`Large ${name} ${run}`, { timeout: 90_000 });
  await expect(dialog.getByRole("alert")).toHaveCount(2, LIVE);
  await dialog.getByRole("button", { name: "Remove too-big.txt" }).click();
  await dialog.getByRole("button", { name: "Remove too-big.js" }).click();
  await share(dialog);

  /** The longest time the page couldn't respond while doing something. */
  const freeze = async (action: () => Promise<void>) => {
    await page.evaluate(() => {
      const w = window as unknown as { gap: number; last: number };
      w.gap = 0;
      w.last = performance.now();
      const tick = () => {
        const now = performance.now();
        w.gap = Math.max(w.gap, now - w.last);
        w.last = now;
        setTimeout(tick, 10);
      };
      tick();
    });
    await action();
    return page.evaluate(() => (window as unknown as { gap: number }).gap);
  };
  const report: Record<string, number> = {};
  for (const name of ["big.txt", "minified.js", "lines.js"]) {
    await openList(page);
    await expect(card(page, `Large ${name}`)).toBeVisible(LIVE);
    report[name] = Math.round(
      await freeze(async () => {
        await card(page, `Large ${name}`).getByRole("link").click();
        await expect(page.getByRole("button", { name: "Show more" })).toBeVisible({ timeout: 60_000 });
      }),
    );
    if (name !== "big.txt")
      report[`${name} wrapped`] = Math.round(
        await freeze(async () => {
          await page.getByRole("button", { name: "Wrap lines" }).click();
          await page.waitForTimeout(500);
        }),
      );
    report[`${name} more`] = Math.round(
      await freeze(async () => {
        await page.getByRole("button", { name: "Show more" }).click();
        await page.waitForTimeout(500);
      }),
    );
  }
  console.log("longest freeze, ms:", JSON.stringify(report));
  for (const [what, ms] of Object.entries(report)) expect.soft(ms, what).toBeLessThan(1500);
});

test("office files can be shared and downloaded intact", async ({ page }) => {
  const samples: Sample[] = [
    { name: "letter.docx", content: Buffer.from(ooxml(WORD)) },
    { name: "letter.odt", content: Buffer.from(zip({ mimetype: "application/vnd.oasis.opendocument.text", "content.xml": "<x/>" })) },
    { name: "letter.doc", content: Buffer.from(compoundFile("WordDocument")) },
    { name: "letter.rtf", content: "{\\rtf1\\ansi Hello}" },
  ];
  await page.goto("/shared");
  const dialog = await pickFiles(page, ...samples);
  for (const { name } of samples) await dialog.getByLabel(`Title of ${name}`, { exact: true }).fill(`Office ${name} ${run}`, LIVE);
  await share(dialog);
  for (const { name, content } of samples) {
    await openList(page);
    await card(page, `Office ${name} ${run}`).getByRole("link").click();
    await expect(page.getByText("This kind of file opens in an app on your device.")).toBeVisible(LIVE);
    const [download] = await Promise.all([page.waitForEvent("download", LIVE), page.getByRole("button", { name: "Download" }).last().click()]);
    expect(download.suggestedFilename()).toBe(name);
    const chunks: Buffer[] = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).equals(Buffer.from(content))).toBe(true);
  }
});
