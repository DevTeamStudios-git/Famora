import { readFile } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";

// A complete presentation with all eight slide types, built in the editor and
// played by a host and two players (the automated test family's Chief, Member
// and Guest). Screenshots land in test-results/slides for a visual check.

const LIVE = { timeout: 30_000 };
const SHOTS = "test-results/slides";
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png` });
/** The same screen on a tablet and a large display. */
const sizes = async (page: Page, name: string) => {
  const before = page.viewportSize()!;
  for (const [width, height] of [[768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await shot(page, `${name}-${width}`);
  }
  await page.setViewportSize(before);
};
const player = async (browser: Browser, who: "member" | "guest") =>
  (await browser.newContext({ storageState: `e2e/.auth/${who}-state.json`, baseURL: test.info().project.use.baseURL, viewport: { width: 390, height: 844 } })).newPage();

/** A real picture and a real (3 second) WebM, made in the browser. */
async function media(page: Page) {
  await page.setContent(
    `<div id="p" style="width:900px;height:600px;background:linear-gradient(#7db4e8,#f2d7a0);position:relative"><div style="position:absolute;left:120px;bottom:0;border:200px solid transparent;border-bottom-color:#3f6b2f"></div></div>`,
  );
  const picture = await page.locator("#p").screenshot();
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    const g = canvas.getContext("2d")!;
    const recorder = new MediaRecorder(canvas.captureStream(15), { mimeType: "video/webm" });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.start(200);
    const from = performance.now();
    while (performance.now() - from < 3000) {
      g.fillStyle = `hsl(${(performance.now() - from) / 10} 70% 50%)`;
      g.fillRect(0, 0, 320, 180);
      await new Promise((r) => setTimeout(r, 60));
    }
    await new Promise((r) => {
      recorder.onstop = r;
      recorder.stop();
    });
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
  });
  return { picture, video: Buffer.from(base64, "base64") };
}

test.describe.serial("Quizora slides", () => {
  test.setTimeout(240_000);
  const title = `E2E slides ${Date.now()}`;
  let quizId = "";

  test("builds, previews and publishes a quiz with every slide type", async ({ page, browser }) => {
    const scratch = await (await browser.newContext({ storageState: undefined })).newPage();
    const { picture, video } = await media(scratch);
    await scratch.context().close();

    await page.goto("/games/create");
    const add = async (name: RegExp) => {
      await page.getByRole("button", { name: "Add a slide" }).click();
      const dialog = page.getByRole("dialog", { name: "Add a slide" });
      if (name.source === "^Title") await shot(page, "editor-add-menu");
      await dialog.getByRole("button", { name }).click();
      await expect(dialog).toBeHidden();
    };
    const slides = page.getByRole("navigation", { name: "Slides" }).getByRole("listitem");

    // The first slide is a question already.
    await page.getByLabel(/^question 1/i).fill("Which planet is closest to the sun?");
    for (const [letter, text] of [["A", "Mercury"], ["B", "Venus"], ["C", "Mars"], ["D", "Earth"]])
      await page.getByLabel(`Answer ${letter}`, { exact: true }).fill(text);

    await add(/^Title/);
    await page.getByRole("radio", { name: "Science challenge" }).click();
    await page.getByLabel("Title", { exact: true }).fill("Space night");
    await page.getByLabel("Subtitle").fill("Planets, moons and one tricky puzzle");
    await page.getByRole("radiogroup", { name: "Countdown before the next slide" }).getByRole("radio", { name: "3s" }).click();
    await shot(page, "editor-title");
    // Title first: move it with the keyboard.
    await page.getByRole("button", { name: "Reorder question 2" }).focus();
    await page.keyboard.press("Space");
    await expect(page.getByText("Question 2 is over position 2.")).toBeAttached();
    await page.waitForTimeout(300);
    await page.keyboard.press("ArrowUp");
    await expect(page.getByText("Question 2 is over position 1.")).toBeAttached();
    await page.keyboard.press("Space");
    await expect(slides.first()).toContainText("Space night");

    await add(/^Image/);
    await page.getByLabel("Image", { exact: true }).setInputFiles({ name: "hill.png", mimeType: "image/png", buffer: picture });
    await expect(page.getByRole("button", { name: "Replace" })).toBeVisible(LIVE);
    await page.getByLabel("Caption", { exact: true }).fill("Our hill at sunset");
    await page.getByRole("switch", { name: "Start with the caption hidden" }).click();

    await add(/^True or false/);
    await page.getByLabel(/^question 4/i).fill("The Sun is a star.");

    await add(/^Poll/);
    await page.getByLabel("Poll question").fill("Where should we go next?");
    for (const [i, text] of ["Moon", "Mars"].entries()) await page.getByRole("textbox", { name: `Choice ${"AB"[i]}` }).fill(text);
    for (const letter of ["D", "C"]) await page.getByRole("button", { name: `Remove Choice ${letter}` }).click();
    await shot(page, "editor-poll");

    await add(/^Video/);
    await page.getByLabel("Upload a video").setInputFiles({ name: "clip.webm", mimeType: "video/webm", buffer: video });
    await expect(page.getByText("Uploaded video, private to your family")).toBeVisible(LIVE);
    await shot(page, "editor-video");
    // A second video that no longer exists, to see the fallback.
    await add(/^Video/);
    await page.getByLabel("Video link").fill("https://www.youtube.com/watch?v=aaaaaaaaaaa");
    await page.getByRole("button", { name: "Use link" }).click();
    await page.getByLabel("Title", { exact: true }).fill("A video that is gone");

    await add(/^Puzzle/);
    await page.getByLabel("Question", { exact: true }).fill("Nearest to the Sun first");
    for (const [i, text] of ["Mercury", "Venus", "Earth", "Mars"].entries()) await page.getByRole("textbox", { name: `Item ${i + 1}`, exact: true }).fill(text);
    await shot(page, "editor-puzzle");
    await page.getByRole("button", { name: "Preview" }).click();
    const preview = page.getByRole("dialog", { name: "Preview" });
    await expect(preview.frameLocator("iframe").getByText("Nearest to the Sun first")).toBeVisible();
    await shot(page, "preview-host");
    await preview.getByRole("radio", { name: "Player's screen" }).click();
    await preview.getByRole("radio", { name: "Phone" }).click();
    await expect(preview.frameLocator("iframe").getByRole("button", { name: "Submit my order" })).toBeVisible();
    await shot(page, "preview-player-phone");
    await page.keyboard.press("Escape");

    await add(/^Final leaderboard/);

    // Duplicate and delete one, and check nothing else moved.
    await slides.nth(4).getByRole("button", { name: /Where should we go/ }).click();
    await page.getByRole("button", { name: "Duplicate" }).click();
    await expect(slides).toHaveCount(10);
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(slides).toHaveCount(9);
    await expect(slides.last()).toContainText("Final leaderboard");

    // Still missing: the quiz's own title.
    await page.getByRole("button", { name: /^publish$/i }).click();
    await expect(page.getByRole("alert").getByText("Give the quiz a title.")).toBeVisible();
    await page.getByRole("button", { name: /quiz details/i }).click();
    await page.getByLabel(/^title/i).fill(title);
    await page.getByRole("button", { name: /^publish$/i }).click();
    await page.waitForURL(/\/games\/[0-9a-f-]{36}\/edit$/, LIVE);
    quizId = page.url().split("/").at(-2)!;

    // Everything survives a reload.
    await page.reload();
    await expect(slides).toHaveCount(9);
    await slides.nth(6).getByRole("button", { name: /A video that is gone/ }).click();
    await expect(page.getByText("https://www.youtube.com/watch?v=aaaaaaaaaaa")).toBeVisible();
  });

  test("presents it to two players, in step and with the same scores", async ({ page, browser, request }) => {
    test.skip(!quizId, "needs the quiz from the previous test");
    await page.goto(`/games/${quizId}`);
    await expect(page.getByRole("heading", { name: "Slides", exact: true })).toBeVisible();
    const [host] = await Promise.all([page.context().waitForEvent("page"), page.getByRole("button", { name: /host a game/i }).click()]);
    await host.waitForURL(/\/games\/host\/[0-9a-f-]{36}$/, LIVE);
    const sessionId = host.url().split("/").at(-1)!;
    const code = (await host.getByLabel(/^Game code /).getAttribute("aria-label"))!.replace("Game code", "").replace(/\s+/g, "");
    const button = (name: string | RegExp) => host.getByRole("button", { name });

    const [member, guest] = [await player(browser, "member"), await player(browser, "guest")];
    for (const p of [member, guest]) {
      await p.goto(`/games/join?code=${code}`);
      await p.getByRole("button", { name: /^(Use my avatar|Save & join)$/ }).first().click(LIVE);
      await p.waitForURL(/\/games\/play\//, LIVE);
    }
    await expect(host.getByText("Test Guest")).toBeVisible(LIVE);
    await button(/start game/i).click();

    // An app from before slides is asked to update instead of breaking.
    const { guestSession } = JSON.parse(await readFile("e2e/.auth/native-session.json", "utf8"));
    const headers = { Authorization: `Bearer ${guestSession.access_token}` };
    const old = await request.post("/api/mobile/action", { headers, data: { action: "game-session-join", data: { code } } });
    expect(await old.json()).toMatchObject({ reason: "UPDATE_APP" });
    const view = async () => (await request.get(`/api/mobile/games/session/${sessionId}`, { headers: { ...headers, "X-Famora-Slides": "1" } })).json();

    // 1. Title, with its countdown.
    await expect(member.getByRole("heading", { name: "Space night" })).toBeVisible(LIVE);
    await expect(member.getByText("Get ready! The host starts soon.")).toBeVisible();
    await expect(member.getByRole("main").getByRole("button", { name: /submit/i })).toHaveCount(0);
    await shot(host, "host-title");
    await sizes(host, "host-title");
    await shot(member, "player-title");
    await button("Start the countdown").click();
    await expect(member.getByRole("timer")).toBeVisible(LIVE);

    // 2. The question starts by itself when the countdown ends.
    await member.getByRole("button", { name: /Mercury/ }).click(LIVE);
    await guest.getByRole("button", { name: /Venus/ }).click(LIVE);
    await expect(member.getByText("Correct!")).toBeVisible(LIVE);
    await button("Show leaderboard").click(LIVE);
    await button("Next slide").click(LIVE);

    // 3. Image: everyone sees it; the caption waits for the host.
    await expect(member.getByRole("img", { name: "Our hill at sunset" })).toBeVisible(LIVE);
    await expect(member.getByText("Our hill at sunset")).toHaveCount(0);
    await button("Show caption").click();
    await expect(member.getByText("Our hill at sunset")).toBeVisible(LIVE);
    await shot(host, "host-image");
    await sizes(host, "host-image");
    await shot(member, "player-image");
    // A reload brings the player back to the same slide, caption and all.
    await member.reload();
    await expect(member.getByText("Our hill at sunset")).toBeVisible(LIVE);
    await button("Next slide").click();

    // 4. True or false.
    for (const p of [member, guest]) await p.getByRole("button", { name: /True/ }).click(LIVE);
    await expect(host.getByText(/100% · 2/)).toBeVisible(LIVE);
    await shot(host, "host-true-false");
    await button("Show leaderboard").click();
    await expect.poll(async () => (await view()).state).toBe("LEADERBOARD");
    const before = (await view()).standings.map((s: { name: string; score: number }) => [s.name, s.score]);
    await button("Next slide").click(LIVE);

    // 5. Poll: vote, change the vote, close, reveal. No effect on scores.
    await member.getByRole("button", { name: /Moon/ }).click(LIVE);
    await member.getByRole("button", { name: "Change my vote" }).click(LIVE);
    await member.getByRole("button", { name: /Mars/ }).click();
    await expect(member.getByText("Vote sent")).toBeVisible();
    await expect(host.getByText("1 of 2 answered")).toBeVisible(LIVE);
    await shot(host, "host-poll-live");
    await button("Close the poll").click();
    await expect(guest.getByText("Voting closed")).toBeVisible(LIVE);
    await expect(member.getByText("100%")).toHaveCount(0);
    await button("Show the results").click();
    await expect(member.getByText("100%")).toBeVisible(LIVE);
    await expect(member.getByText("Your vote")).toBeVisible();
    await shot(member, "player-poll-results");
    await button("Next slide").click();

    // 6. An uploaded video follows the host.
    await expect(member.getByText("The host starts the video.")).toBeVisible(LIVE);
    const state = (p: Page) => p.locator("video").evaluate((v: HTMLVideoElement) => ({ paused: v.paused, at: v.currentTime }));
    await expect(member.locator("video")).toBeVisible(LIVE);
    await button("Play video").click();
    await expect.poll(async () => (await state(member)).at, LIVE).toBeGreaterThan(0.3);
    await button("Pause video").click();
    await expect.poll(async () => (await state(member)).paused, LIVE).toBe(true);
    await expect(member.getByText("The host paused the video.")).toBeVisible();
    await shot(host, "host-video");
    await shot(member, "player-video");
    await button("Next slide").click();

    // 7. A video that can't play says so, and the game goes on.
    await expect(member.getByText("This video can't play here")).toBeVisible({ timeout: 40_000 });
    await expect(member.getByText("The host starts the video.")).toHaveCount(0);
    await shot(member, "player-video-fallback");
    await button("Next slide").click();

    // 8. Puzzle: one right, one wrong.
    const orderOf = (p: Page) => p.getByRole("list", { name: "Items to put in order" }).getByRole("listitem");
    await expect(orderOf(member)).toHaveCount(4, LIVE);
    const wanted = ["Mercury", "Venus", "Earth", "Mars"];
    expect(JSON.stringify(await view())).not.toContain("correctPosition");
    for (const [target, name] of wanted.entries())
      for (let guard = 0; guard < 4 && !(await orderOf(member).nth(target).textContent())!.includes(name); guard++)
        await member.getByRole("button", { name: `Move ${name} up` }).click();
    await shot(member, "player-puzzle");
    await member.getByRole("button", { name: "Submit my order" }).click();
    await guest.getByRole("button", { name: "Submit my order" }).click();
    await expect(member.getByText("Correct!")).toBeVisible(LIVE);
    await expect(guest.getByText("Not quite")).toBeVisible(LIVE);
    await shot(host, "host-puzzle-reveal");
    await sizes(host, "host-puzzle-reveal");
    await shot(guest, "player-puzzle-wrong");

    // 9. The podium, place by place.
    await button("Next slide").click();
    await expect(member.getByText("Will you be on the podium?")).toBeVisible(LIVE);
    await expect(member.getByText("Test Member")).toHaveCount(1); // only their own name bar
    expect((await view()).standings).toEqual([]);
    await button("Reveal the next place").click();
    await expect(member.getByText("Test Guest")).toBeVisible(LIVE);
    await button("Reveal the next place").click();
    await expect(member.getByText("You’re #1 of 2")).toBeVisible(LIVE);
    await shot(host, "host-podium");
    await sizes(host, "host-podium");
    await shot(member, "player-podium");
    await button("Show the full ranking").click();
    await expect.poll(async () => (await view()).standings.length).toBe(2);
    const final = await view();
    const score = (rows: [string, number][], name: string) => rows.find(([n]) => n === name)![1];
    const after = final.standings.map((s: { name: string; score: number }) => [s.name, s.score]) as [string, number][];
    // The poll and videos changed nothing; the puzzle paid only the right order.
    expect(score(after, "Test Guest")).toBe(score(before, "Test Guest"));
    expect(score(after, "Test Member")).toBeGreaterThan(score(before, "Test Member"));

    await button("Finish game").click();
    await host.waitForURL(/\/games\/results\//, LIVE);
    await expect(host.getByRole("heading", { name: "Polls" })).toBeVisible(LIVE);
    await expect(host.getByRole("heading", { name: "Test Member wins!" })).toBeVisible();
    await shot(host, "results");
    await member.waitForURL(/\/games\/results\//, LIVE);
    for (const p of [member, guest]) await p.context().close();
  });
});
