import { readFile } from "node:fs/promises";
import { Client } from "pg";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

// Two people in the automated test family: the Chief (default session) owns
// and hosts a quiz; the Member checks sharing rules, then joins and plays.

const MEMBER_STATE = "e2e/.auth/member-state.json";
const GUEST_STATE = "e2e/.auth/guest-state.json";
const LIVE = { timeout: 30_000 };

async function memberPage(browser: Browser, state = MEMBER_STATE): Promise<Page> {
  const context = await browser.newContext({ storageState: state, baseURL: test.info().project.use.baseURL });
  return context.newPage();
}

/** Bearer tokens from setup, for the app's API (/api/mobile). */
async function tokens() {
  const saved = JSON.parse(await readFile("e2e/.auth/native-session.json", "utf8"));
  return { member: saved.memberSession.access_token as string, guest: saved.guestSession.access_token as string };
}
function api(request: APIRequestContext, token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  return {
    get: (path: string) => request.get(`/api/mobile/${path}`, { headers }),
    action: (action: string, data: Record<string, unknown>) =>
      request.post("/api/mobile/action", { headers, data: { action, data } }),
  };
}

/** Opens the host screen for the quiz and reads its join code. */
async function hostGame(page: Page, quizId: string) {
  await page.goto(`/games/${quizId}`);
  const [host] = await Promise.all([
    page.context().waitForEvent("page"),
    page.getByRole("button", { name: /host a game/i }).click(),
  ]);
  await host.waitForURL(/\/games\/host\/[0-9a-f-]{36}$/, LIVE);
  const codeLabel = await host.getByLabel(/^Game code /).getAttribute("aria-label");
  return { host, code: codeLabel!.replace("Game code", "").replace(/\s+/g, "") };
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
    // Characters are on by default: keep the saved one, or take the suggestion.
    await member.getByRole("button", { name: /^(Use my avatar|Save & join)$/ }).first().click(LIVE);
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

  test("players bring their own characters and the host can lock the lobby", async ({ page, browser, request }) => {
    test.skip(!quizId, "needs the quiz from the first test");
    const { host, code } = await hostGame(page, quizId);
    const { member: memberToken, guest: guestToken } = await tokens();

    // The member builds a character on the way in, and keeps it for later.
    const member = await memberPage(browser);
    await member.goto(`/games/join?code=${code}`);
    await expect(member.getByRole("heading", { name: "Create your character" })).toBeVisible(LIVE);
    await member.getByRole("button", { name: "Side view" }).click();
    await expect(member.getByRole("button", { name: "Front view" })).toBeVisible();
    await member.getByRole("tab", { name: "Accessories" }).click();
    await member.getByRole("button", { name: "Glasses", exact: true }).click();
    await expect(member.getByRole("button", { name: "Glasses", exact: true })).toHaveAttribute("aria-pressed", "true");
    await member.screenshot({ path: "test-results/web-avatar-turned.png" });
    // Saving is off by default when a character is already saved: turn it on.
    await member.getByRole("switch", { name: /save as my avatar/i }).check();
    await member.getByRole("button", { name: "Save & join" }).click();
    await member.waitForURL(/\/games\/play\/[0-9a-f-]{36}$/, LIVE);
    await expect(member.getByRole("img", { name: "Your character" })).toBeVisible();
    const saved = await (await api(request, memberToken).get("games/avatar")).json();
    expect(saved.avatar).toMatchObject({ accessory: "glasses" });

    // The host sees them and locks the lobby.
    await expect(host.getByText("Test Member")).toBeVisible(LIVE);
    await host.getByRole("button", { name: /lock the lobby/i }).click();
    await expect(host.getByText("Locked: new players can't join.")).toBeVisible(LIVE);

    // Someone new is turned away, on the web and through the app's API,
    // without learning anything about the game.
    const guest = await memberPage(browser, GUEST_STATE);
    await guest.goto(`/games/join?code=${code}`);
    await expect(guest.getByRole("heading", { name: "This lobby is locked" })).toBeVisible(LIVE);
    await expect(guest.getByText(title)).toHaveCount(0);
    await expect(guest.getByText("Test Member")).toHaveCount(0);
    const guestApi = api(request, guestToken);
    expect(await (await guestApi.get(`games/check/${code}`)).json()).toEqual({ status: "locked", game: null });
    const refused = await guestApi.action("game-session-join", { code });
    expect(refused.status()).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: "Sorry, this game is no longer accepting players.",
      reason: "LOCKED",
    });

    // The member is already in, so a reload keeps them in; they can still
    // change their character while the game hasn't started.
    await member.reload();
    await expect(member.getByRole("heading", { name: /You.re in!/ })).toBeVisible(LIVE);
    await member.getByRole("button", { name: "Change my character" }).click();
    const editor = member.getByRole("dialog", { name: "Change my character" });
    await editor.getByRole("tab", { name: "Hair" }).click();
    await editor.getByRole("button", { name: "Afro", exact: true }).click();
    await editor.getByRole("button", { name: "Save character" }).click();
    await expect(editor).toBeHidden(LIVE);

    // Unlocked, the guest gets as far as the character step.
    await host.getByRole("button", { name: /unlock the lobby/i }).click();
    await expect(host.getByText("Open: anyone in your family can join with the code.")).toBeVisible(LIVE);
    await guest.getByRole("button", { name: "Try again" }).click();
    await expect(guest.getByRole("heading", { name: "Create your character" })).toBeVisible(LIVE);
    await guest.context().close();

    // Starting the game locks the lobby again (on by default).
    await host.getByRole("button", { name: /start game/i }).click();
    await member.getByRole("button", { name: /Mercury/ }).click(LIVE);
    await expect(member.getByText("Correct!")).toBeVisible(LIVE);
    expect(await (await guestApi.action("game-session-join", { code })).json()).toMatchObject({ reason: "LOCKED" });
    const late = await api(request, memberToken).action("game-session-avatar", {
      sessionId: member.url().split("/").at(-1),
      avatar: saved.avatar,
    });
    expect(await late.json()).toMatchObject({ error: "Characters are locked once the game starts." });

    // The winner's character stands on the results podium.
    await host.getByRole("button", { name: "Final standings" }).click();
    await host.getByRole("button", { name: "Finish game" }).click(LIVE);
    await member.waitForURL(/\/games\/results\//, LIVE);
    await expect(member.getByRole("img", { name: "Test Member" })).toBeVisible(LIVE);
    await member.context().close();
  });
});

test.describe("changing who hosts, and game names", () => {
  /** Joins with whatever character is offered. */
  async function join(page: Page, code: string) {
    await page.goto(`/games/join?code=${code}`);
    await page.getByRole("button", { name: /^(Use my avatar|Save & join)$/ }).first().click(LIVE);
    await page.waitForURL(/\/games\/play\/[0-9a-f-]{36}$/, LIVE);
    await expect(page.getByRole("heading", { name: /You.re in!/ })).toBeVisible(LIVE);
  }

  test("the host re-rolls random names and everyone sees the new one", async ({ page, browser, request }) => {
    const quizId = await createPublishedQuiz(page, `E2E Names ${Date.now()}`);
    const { host, code } = await hostGame(page, quizId);
    const sessionId = host.url().split("/").at(-1)!;
    const chief = JSON.parse(await readFile("e2e/.auth/native-session.json", "utf8")).session.access_token as string;
    const changed = await api(request, chief).action("game-session-settings", { sessionId, settings: { nameMode: "RANDOM" } });
    expect(changed.ok(), await changed.text()).toBe(true);
    await host.reload();

    const member = await memberPage(browser);
    await join(member, code);
    const { member: token } = await tokens();
    const gameName = async () => (await (await api(request, token).get(`games/session/${sessionId}`)).json()).me.name as string;
    const before = await gameName();
    expect(before).not.toBe("Test Member");
    await expect(member.getByText(before).first()).toBeVisible();

    await host.getByRole("button", { name: "Re-roll names" }).click(LIVE);
    await expect.poll(gameName, LIVE).not.toBe(before);
    const after = await gameName();
    // Both screens follow without a reload; only the host sees who is who.
    await expect(member.getByText(after).first()).toBeVisible(LIVE);
    await expect(member.getByText(before)).toHaveCount(0);
    await expect(host.getByText(after).first()).toBeVisible(LIVE);
    await expect(host.getByText("Test Member").first()).toBeVisible();

    await host.getByRole("button", { name: /start game/i }).click();
    await expect(member.getByRole("button", { name: /Mercury/ })).toBeVisible(LIVE);
    await expect(host.getByRole("button", { name: "Re-roll names" })).toHaveCount(0);
    const late = await api(request, chief).action("game-session-reroll", { sessionId });
    expect(await late.json()).toMatchObject({ error: "Names are locked once the game starts." });
    await member.context().close();
  });

  test("a player takes over from a host who left, and a moderator takes it back", async ({ page, browser, request }) => {
    const quizId = await createPublishedQuiz(page, `E2E Takeover ${Date.now()}`);
    const { host, code } = await hostGame(page, quizId);
    const sessionId = host.url().split("/").at(-1)!;
    const member = await memberPage(browser);
    await join(member, code);
    const { member: token } = await tokens();
    const crashes: string[] = [];
    for (const screen of [page, member]) screen.on("pageerror", (error) => crashes.push(error.message));

    // While the host is there, nobody can take the game from them.
    await expect(member.getByRole("button", { name: "Take over hosting" })).toHaveCount(0);
    const early = await api(request, token).action("game-session-takeover", { sessionId });
    expect(await early.json()).toMatchObject({ error: "The host is still connected." });

    // The host's screen closes, and more than three minutes go by.
    await host.close();
    const database = new Client({ connectionString: process.env.DIRECT_URL, connectionTimeoutMillis: 15_000 });
    await database.connect();
    try {
      const aged = await database.query(
        `update quiz_sessions set "hostLastSeenAt" = now() - interval '4 minutes' where id = $1 and "familyId" = $2`,
        [sessionId, process.env.FAMORA_FAMILY_ID],
      );
      expect(aged.rowCount).toBe(1);
    } finally {
      await database.end();
    }
    await member.reload();
    await expect(member.getByText("Test Chief seems to be away.")).toBeVisible(LIVE);
    await member.getByRole("button", { name: "Take over hosting" }).click();
    await member.waitForURL(`**/games/host/${sessionId}`, LIVE);
    await expect(member.getByRole("button", { name: /start game/i })).toBeEnabled(LIVE);

    // The first host comes back as a moderator: watching, not in control.
    await page.goto(`/games/host/${sessionId}`);
    await expect(page.getByText("You're watching Test Member's game as a moderator.")).toBeVisible(LIVE);
    await expect(page.getByRole("button", { name: /start game/i })).toHaveCount(0);
    await page.getByRole("button", { name: "Take over hosting" }).click();
    await expect(page.getByText("You're now hosting this game.")).toBeVisible(LIVE);
    await expect(page.getByRole("button", { name: /start game/i })).toBeEnabled(LIVE);

    // The member's open host screen becomes the player screen by itself, and
    // they can no longer run the game.
    await member.waitForURL(`**/games/play/${sessionId}`, LIVE);
    await expect(member.getByRole("heading", { name: /You.re in!/ })).toBeVisible(LIVE);
    const refused = await api(request, token).action("game-session-start", { sessionId, expectedVersion: 0 });
    expect(refused.ok()).toBe(false);
    expect(crashes).toEqual([]);
    await member.context().close();
  });
});
