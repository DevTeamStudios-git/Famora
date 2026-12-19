import { expect, test, type Browser, type Page } from "@playwright/test";

// Two people in the automated test family: the Chief (default session) owns
// and hosts a quiz; the Member checks sharing rules, then joins and plays.

const MEMBER_STATE = "e2e/.auth/member-state.json";
const LIVE = { timeout: 30_000 };

async function memberPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ storageState: MEMBER_STATE, baseURL: "http://localhost:3100" });
  return context.newPage();
}

async function createPublishedQuiz(page: Page, title: string): Promise<string> {
  await page.goto("/games/create");
  await page.getByLabel(/^question 1/i).fill("Which planet is closest to the sun?");
  for (const [letter, text] of [["A", "Mercury"], ["B", "Venus"], ["C", "Mars"], ["D", "Earth"]])
    await page.getByLabel(`Answer ${letter}`, { exact: true }).fill(text);
  await page.getByRole("button", { name: /quiz details/i }).click();
  await page.getByLabel(/^title/i).fill(title);
  await page.getByRole("button", { name: /^publish$/i }).click();
  await page.waitForURL(/\/games\/[0-9a-f-]{36}\/edit$/, LIVE);
  return page.url().split("/").at(-2)!;
}

test.describe.serial("Famora Play with two family members", () => {
  let quizId = "";
  const title = `E2E Space Night ${Date.now()}`;

  test("the owner decides who can host, copy and preview a quiz", async ({ page, browser }) => {
    quizId = await createPublishedQuiz(page, title);

    // Owner: keep hosting to themself.
    await page.goto(`/games/${quizId}`);
    await page.getByRole("button", { name: `More actions for ${title}` }).click();
    await page.getByRole("menuitem", { name: /sharing/i }).click();
    const dialog = page.getByRole("dialog", { name: /sharing & permissions/i });
    await dialog
      .getByRole("radiogroup", { name: "Host games" })
      .getByRole("radio", { name: "Only the owner" })
      .click();
    await dialog.getByRole("button", { name: "Save sharing" }).click();
    await expect(dialog).toBeHidden();

    // Member: sees and can copy the quiz, but has no Host button.
    const member = await memberPage(browser);
    await member.goto(`/games/${quizId}`);
    await expect(member.getByRole("heading", { name: title })).toBeVisible();
    await expect(member.getByRole("button", { name: /host a game/i })).toHaveCount(0);
    await expect(member.getByText("Which planet is closest to the sun?")).toBeVisible();
    await member.getByRole("button", { name: `More actions for ${title}` }).click();
    await expect(member.getByRole("menuitem", { name: "Duplicate" })).toBeVisible();
    await expect(member.getByRole("menuitem", { name: /sharing/i })).toHaveCount(0);
    await expect(member.getByRole("menuitem", { name: "Delete" })).toHaveCount(0);
    await member.keyboard.press("Escape");

    // Owner hides the questions: the member then sees the card only.
    await page.reload();
    await page.getByRole("button", { name: `More actions for ${title}` }).click();
    await page.getByRole("menuitem", { name: /sharing/i }).click();
    for (const action of ["Preview questions", "Make a copy"])
      await dialog
        .getByRole("radiogroup", { name: action })
        .getByRole("radio", { name: "Only the owner" })
        .click();
    await dialog.getByRole("button", { name: "Save sharing" }).click();
    await expect(dialog).toBeHidden();
    await member.reload();
    await expect(member.getByText("Which planet is closest to the sun?")).toHaveCount(0);
    await expect(member.getByText(/keeps the questions private/i)).toBeVisible();
    await member.context().close();
  });

  test("hosts a live game that the member joins, plays and finishes", async ({ page, browser }) => {
    test.skip(!quizId, "needs the quiz from the previous test");
    await page.goto(`/games/${quizId}`);
    const [host] = await Promise.all([
      page.context().waitForEvent("page"),
      page.getByRole("button", { name: /host a game/i }).click(),
    ]);
    await host.waitForURL(/\/games\/host\/[0-9a-f-]{36}$/, LIVE);
    const codeLabel = await host.getByLabel(/^Game code /).getAttribute("aria-label");
    const code = codeLabel!.replace("Game code", "").replace(/\s+/g, "");
    expect(code).toMatch(/^[A-Z0-9]{6}$/);

    const member = await memberPage(browser);
    await member.goto(`/games/join?code=${code}`);
    await member.waitForURL(/\/games\/play\/[0-9a-f-]{36}$/, LIVE);
    await expect(member.getByRole("heading", { name: /You.re in!/ })).toBeVisible();

    // The host sees the player and starts.
    await expect(host.getByRole("button", { name: /start game/i })).toBeEnabled(LIVE);
    await host.getByRole("button", { name: /start game/i }).click();

    // Member answers. With everyone answered, the reveal comes right away.
    await member.getByRole("button", { name: /Mercury/ }).click(LIVE);
    await expect(member.getByText("Correct!")).toBeVisible(LIVE);
    await expect(host.getByText("Correct", { exact: true })).toBeVisible(LIVE);
    // Reconnect: a reload brings the player back to the same moment.
    await member.reload();
    await expect(member.getByText("Correct!")).toBeVisible(LIVE);

    // Last question: final standings, then finish.
    await host.getByRole("button", { name: "Final standings" }).click();
    await host.getByRole("button", { name: "Finish game" }).click(LIVE);
    await host.waitForURL(/\/games\/results\//, LIVE);
    await expect(host.getByRole("heading", { name: /wins!/ })).toBeVisible(LIVE);
    await member.waitForURL(/\/games\/results\//, LIVE);
    await expect(member.getByText(/Final rankings/i)).toBeVisible(LIVE);
    await member.context().close();
  });
});
