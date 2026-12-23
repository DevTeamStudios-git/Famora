import { test, expect, type APIRequestContext } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

type Fixture = {
  session: { access_token: string };
  memberSession: { access_token: string };
};
const fixture = async () =>
  JSON.parse(
    await readFile("e2e/.auth/native-session.json", "utf8"),
  ) as Fixture;
const headersFor = (token: string) => ({ Authorization: `Bearer ${token}` });
async function body(request: APIRequestContext, path: string, token: string) {
  const response = await request.get(`/api/mobile/${path}`, {
    headers: headersFor(token),
  });
  expect(response.ok()).toBeTruthy();
  expect(response.headers()["cache-control"]).toContain("no-store");
  return response.json();
}

test.describe.serial("native bearer API", () => {
  test("requires a verified bearer token even when browser cookies are authenticated", async ({
    request,
  }) => {
    const config = await request.get("/api/mobile/config");
    expect(config.ok()).toBeTruthy();
    const publicConfig = await config.json();
    expect(Object.keys(publicConfig).sort()).toEqual([
      "supabaseKey",
      "supabaseUrl",
    ]);
    for (const token of [null, "forged.invalid.jwt"]) {
      const response = await request.get("/api/mobile/session", {
        headers: token ? headersFor(token) : {},
      });
      expect(response.status()).toBe(401);
      expect(response.headers()["content-type"]).toContain("application/json");
    }
  });

  test("shares persisted tasks, search, calendar and messages with the web backend", async ({
    request,
  }) => {
    const { session } = await fixture();
    const token = session.access_token;
    const profile = await body(request, "session", token);
    expect(profile.user.displayName).toMatch(/^Test Chief/);
    expect(profile.modules.tasks.fields).toEqual(expect.any(Array));
    expect(JSON.stringify(profile)).not.toContain('"internalRole"');
    const title = `Native API task ${randomUUID()}`;
    let response = await request.post("/api/mobile/workspace/tasks", {
      headers: headersFor(token),
      multipart: {
        title,
        description: "Native and web share this persisted record",
        priority: "HIGH",
        status: "TODO",
      },
    });
    expect((await response.json()).error).toBeUndefined();
    let tasks = await body(request, "workspace/tasks", token);
    const task = tasks.items.find(
      (item: { title: string }) => item.title === title,
    );
    expect(task.id).toBeTruthy();
    response = await request.post(`/api/mobile/workspace/tasks/${task.id}`, {
      headers: headersFor(token),
      multipart: {
        title,
        description: "Updated from native",
        priority: "HIGH",
        status: "COMPLETED",
      },
    });
    expect((await response.json()).error).toBeUndefined();
    tasks = await body(request, "workspace/tasks", token);
    expect(
      tasks.items.find((item: { id: string }) => item.id === task.id).values
        .status,
    ).toBe("COMPLETED");
    const found = await body(
      request,
      `search?q=${encodeURIComponent(title)}`,
      token,
    );
    expect(
      found.some((item: { id: string }) => item.id === task.id),
    ).toBeTruthy();
    expect(await body(request, "agenda-meta", token)).toEqual({
      categories: expect.any(Array),
      members: expect.any(Array),
    });
    const startAt = new Date(Date.now() + 86400000).toISOString();
    const endAt = new Date(Date.now() + 90000000).toISOString();
    response = await request.post("/api/mobile/action", {
      headers: headersFor(token),
      data: {
        action: "event-create",
        data: {
          title: "Native API event",
          startAt,
          endAt,
          visibility: "FAMILY",
          timeZone: "America/Toronto",
        },
      },
    });
    const created = await response.json();
    expect(created.ok).toBe(true);
    expect(created.data.id).toBeTruthy();
    response = await request.post("/api/mobile/action", {
      headers: headersFor(token),
      data: {
        action: "event-detail",
        id: created.data.id,
        value: "comment",
        data: { body: "Native API comment" },
      },
    });
    expect((await response.json()).error).toBeUndefined();
    const details = await body(request, `event/${created.data.id}`, token);
    expect(
      details.comments.some(
        (item: { body: string }) => item.body === "Native API comment",
      ),
    ).toBeTruthy();
    response = await request.post("/api/mobile/action", {
      headers: headersFor(token),
      data: { action: "chat-send", data: { body: "Hello from native API" } },
    });
    expect((await response.json()).ok).toBe(true);
    const chat = await body(request, "chat", token);
    expect(
      chat.messages.some(
        (item: { body: string }) => item.body === "Hello from native API",
      ),
    ).toBeTruthy();
    response = await request.delete(`/api/mobile/workspace/tasks/${task.id}`, {
      headers: headersFor(token),
    });
    expect((await response.json()).error).toBeUndefined();
    response = await request.post("/api/mobile/action", {
      headers: headersFor(token),
      data: { action: "event-delete", id: created.data.id },
    });
    expect((await response.json()).ok).toBe(true);
  });

  test("enforces member permissions, record ownership and immediate access revocation", async ({
    request,
  }) => {
    const { session, memberSession } = await fixture();
    const chief = session.access_token,
      member = memberSession.access_token;
    let response = await request.get("/api/mobile/admin/roles", {
      headers: headersFor(member),
    });
    expect(response.status()).toBe(403);
    response = await request.get(`/api/mobile/dms/${randomUUID()}`, {
      headers: headersFor(member),
    });
    expect(response.status()).toBe(404);
    response = await request.post("/api/mobile/admin/family", {
      headers: headersFor(member),
      multipart: { name: "Unauthorized change", timezone: "UTC" },
    });
    expect(response.status()).toBe(403);
    const own = await body(request, "session", member);
    const admin = await body(request, "admin/access", chief);
    const change = admin.forms.find(
      (form: { action: string; title: string }) =>
        form.action === "access" && form.title.includes(own.user.email),
    );
    expect(change).toBeTruthy();
    try {
      response = await request.post("/api/mobile/admin/access", {
        headers: headersFor(chief),
        multipart: {
          id: change.values.id,
          status: "DISABLED",
          confirmation: "CONFIRM",
        },
      });
      expect((await response.json()).error).toBeUndefined();
      response = await request.get("/api/mobile/session", {
        headers: headersFor(member),
      });
      expect(response.status()).toBe(403);
    } finally {
      await request.post("/api/mobile/admin/access", {
        headers: headersFor(chief),
        multipart: {
          id: change.values.id,
          status: "ACTIVE",
          confirmation: "CONFIRM",
        },
      });
    }
  });

  test("plays a Quizora game through the bearer API: host on one account, player on another", async ({
    request,
  }) => {
    const { session, memberSession } = await fixture();
    const host = session.access_token,
      player = memberSession.access_token;
    const action = (token: string, name: string, id?: string, data?: object) =>
      request.post("/api/mobile/action", {
        headers: headersFor(token),
        data: { action: name, id, data },
      });
    const title = `Mobile Quizora ${randomUUID()}`;
    const create = await action(host, "game-quiz-create", undefined, {
      title,
      description: "Created through the native bearer API",
      category: "GENERAL",
      language: "en",
      questions: [
        {
          type: "SINGLE_CHOICE",
          prompt: "Which planet is closest to the Sun?",
          explanation: "Mercury is the closest planet.",
          timeLimitSeconds: 30,
          points: 1000,
          options: [
            { text: "Mercury", isCorrect: true },
            { text: "Venus", isCorrect: false },
          ],
        },
      ],
    });
    expect(create.status(), await create.text()).toBe(200);
    const quizId = (await create.json()).id as string;

    try {
      expect(
        (
          await action(host, "game-quiz-publish", quizId, { published: true })
        ).status(),
      ).toBe(200);
      const library = await body(request, "games/library", host);
      expect(
        library.items.some((item: { id: string }) => item.id === quizId),
      ).toBe(true);
      const detail = await body(request, `games/quiz/${quizId}`, host);
      expect(detail.title).toBe(title);
      expect(detail.questions).toHaveLength(1);

      // A quiz that does not exist is a clear 400, not a server error.
      const missing = await request.get(
        `/api/mobile/games/quiz/${randomUUID()}`,
        {
          headers: headersFor(host),
        },
      );
      expect(missing.status()).toBe(400);
      expect((await missing.json()).error).toMatch(/could not be found/);

      const created = await action(host, "game-session-create", undefined, {
        quizId,
      });
      expect(created.status(), await created.text()).toBe(200);
      // Creating answers with the id and join code; the view comes from a read.
      const { sessionId, code: joinCode } = await created.json();
      expect(joinCode).toMatch(/^[2-9A-HJKMNP-Z]{6}$/);
      const lobby = await body(request, `games/session/${sessionId}`, host);
      expect(lobby.state).toBe("LOBBY");
      expect(lobby.role).toBe("HOST");
      expect(lobby.code).toBe(joinCode);

      try {
        // The player joins with the code, written loosely as people type it.
        const code = `${lobby.code.slice(0, 3).toLowerCase()}-${lobby.code.slice(3)}`;
        const joined = await action(player, "game-session-join", undefined, {
          code,
        });
        expect(joined.status(), await joined.text()).toBe(200);
        expect((await joined.json()).sessionId).toBe(sessionId);

        // Only the host controls the game: the server says so with a 400.
        const refused = await action(player, "game-session-start", sessionId);
        expect(refused.status()).toBe(400);
        expect((await refused.json()).error).toMatch(/host/i);

        const started = await action(host, "game-session-start", sessionId, {
          expectedVersion: lobby.stateVersion,
        });
        expect(started.status(), await started.text()).toBe(200);
        expect((await started.json()).state).toBe("QUESTION_ACTIVE");

        const view = await body(request, `games/session/${sessionId}`, player);
        expect(view.role).toBe("PARTICIPANT");
        expect(view.timing.serverNow).toBeTruthy();
        expect(view.question.prompt).toBe(
          "Which planet is closest to the Sun?",
        );
        // Participants never see which answer is right before the reveal.
        expect(JSON.stringify(view.question)).not.toContain("isCorrect");
        const mercury = view.question.options.find(
          (option: { text: string }) => option.text === "Mercury",
        );
        const answered = await action(
          player,
          "game-session-submit",
          sessionId,
          {
            sessionQuestionId: view.question.sessionQuestionId,
            optionIds: [mercury.id],
          },
        );
        expect(answered.status(), await answered.text()).toBe(200);

        // Everyone has answered, so the server reveals on its own.
        await expect
          .poll(
            async () =>
              (await body(request, `games/session/${sessionId}`, host)).state,
          )
          .toBe("ANSWER_REVEAL");
        const ended = await action(host, "game-session-end", sessionId);
        expect(ended.status(), await ended.text()).toBe(200);

        const results = await body(
          request,
          `games/results/${sessionId}`,
          player,
        );
        expect(results.state).toBe("COMPLETED");
        expect(results.me.stats.correct).toBe(1);
        expect(results.me.score).toBeGreaterThan(0);
      } finally {
        // No-op once the game has ended; cleans up if a step above failed.
        await action(host, "game-session-cancel", sessionId);
      }
    } finally {
      await action(host, "game-quiz-delete", quizId);
    }
  });

  test("builds a quiz through the bearer API: draft, image, category, publish checks, sharing", async ({
    request,
  }) => {
    const { session, memberSession } = await fixture();
    const owner = session.access_token,
      member = memberSession.access_token;
    const action = (token: string, name: string, id?: string, data?: object, value?: string) =>
      request.post("/api/mobile/action", {
        headers: headersFor(token),
        data: { action: name, id, data, value },
      });
    // A 32×32 PNG, uploaded the way the app does (multipart, field "file").
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAG0lEQVR4nO3BMQEAAADCoJ7rH8TDGkABAADcAGWVQ32CKv8WAAAAAElFTkSuQmCC",
      "base64",
    );
    const upload = await request.post("/api/mobile/games-image", {
      headers: headersFor(owner),
      multipart: { file: { name: "cover.png", mimeType: "image/png", buffer: png } },
    });
    expect(upload.ok()).toBeTruthy();
    const image = await upload.json();
    expect(image.path).toMatch(/\/quizzes\/[0-9a-f-]{36}\.png$/);
    // One pixel is no picture: too small to show on a slide.
    const speck = await request.post("/api/mobile/games-image", {
      headers: headersFor(owner),
      multipart: {
        file: {
          name: "speck.png",
          mimeType: "image/png",
          buffer: Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
            "base64",
          ),
        },
      },
    });
    expect(speck.status()).toBe(400);
    // A file that only claims to be an image is refused.
    const fake = await request.post("/api/mobile/games-image", {
      headers: headersFor(owner),
      multipart: { file: { name: "x.png", mimeType: "image/png", buffer: Buffer.from("not an image") } },
    });
    expect(fake.status()).toBe(400);

    const categoryName = `Cousins ${randomUUID().slice(0, 8)}`;
    let response = await action(owner, "game-category-create", undefined, { name: categoryName });
    expect(response.ok()).toBeTruthy();
    const categories = await body(request, "games/categories", owner);
    const custom = categories.custom.find((c: { name: string }) => c.name === categoryName);
    expect(custom).toMatchObject({ canDelete: true });

    const title = `Native builder ${randomUUID()}`;
    const draft = {
      title,
      description: null,
      category: categoryName,
      language: "en",
      coverImagePath: image.path,
      accentColor: "teal",
      questions: [
        {
          type: "MULTIPLE_SELECT",
          prompt: "Which are planets?",
          explanation: "Pluto was reclassified in 2006.",
          imagePath: null,
          timeLimitSeconds: 45,
          points: 500,
          options: [
            { text: "Mars", isCorrect: true },
            { text: "Pluto", isCorrect: false },
            { text: "", isCorrect: true },
          ],
        },
      ],
    };
    // An incomplete quiz saves as a draft but can't be published.
    response = await action(owner, "game-quiz-create", undefined, draft, "draft");
    expect(response.ok()).toBeTruthy();
    const created = await response.json();
    expect(created.status).toBe("DRAFT");
    const quizId = created.id as string;
    try {
      response = await action(owner, "game-quiz-update", quizId, draft, "publish");
      expect(response.status()).toBe(400);
      const refused = await response.json();
      expect(refused.issues).toEqual([
        expect.objectContaining({ questionIndex: 0, field: "options" }),
      ]);

      // The builder's copy has the answers and a link for the cover.
      const editing = await body(request, `games/edit/${quizId}`, owner);
      expect(editing.includesAnswers).toBe(true);
      expect(editing.questions[0].options[0]).toMatchObject({ text: "Mars", isCorrect: true });
      expect(editing.images[image.path]).toMatch(/^https:\/\//);
      // Someone else can't open it for editing, and doesn't see the draft.
      response = await request.get(`/api/mobile/games/edit/${quizId}`, { headers: headersFor(member) });
      expect(response.status()).toBe(400);
      const theirs = await body(request, "games/library", member);
      expect(theirs.items.some((q: { id: string }) => q.id === quizId)).toBe(false);

      const fixed = {
        ...draft,
        questions: [
          {
            ...draft.questions[0],
            id: editing.questions[0].id,
            options: [...draft.questions[0].options.slice(0, 2), { text: "Venus", isCorrect: true }],
          },
        ],
      };
      response = await action(owner, "game-quiz-update", quizId, fixed, "publish");
      expect(response.ok()).toBeTruthy();
      expect((await response.json()).status).toBe("PUBLISHED");
      const found = await body(request, `games/library?search=${encodeURIComponent(title)}`, member);
      expect(found.items).toEqual([expect.objectContaining({ id: quizId, accentColor: "teal" })]);
      // Members see the questions but never the answers on the quiz page.
      const page = await body(request, `games/quiz/${quizId}`, member);
      expect(page.includesAnswers).toBe(false);
      expect(page.questions[0].options[0].isCorrect).toBeUndefined();

      // Sharing: keep hosting to the owner.
      const sharing = await body(request, `games/sharing/${quizId}`, owner);
      response = await action(owner, "game-quiz-sharing-save", quizId, {
        rules: { ...sharing.rules, HOST: { scope: "OWNER", memberIds: [] } },
      });
      expect(response.ok()).toBeTruthy();
      const hidden = await body(request, `games/quiz/${quizId}`, member);
      expect(hidden.canHost).toBe(false);
      response = await request.get(`/api/mobile/games/sharing/${quizId}`, { headers: headersFor(member) });
      expect(response.status()).toBe(400);
    } finally {
      await action(owner, "game-quiz-delete", quizId);
      await action(owner, "game-category-delete", custom.id);
    }
  });

  test("the app shares a file and a link, with the web's own rules", async ({ request, baseURL }) => {
    const { session, memberSession } = await fixture();
    const [chief, member] = [session.access_token, memberSession.access_token];
    const act = async (token: string, data: object, status = 200) => {
      const response = await request.post("/api/mobile/action", { headers: headersFor(token), data });
      const answer = await response.json();
      expect(response.status(), JSON.stringify(answer.error)).toBe(status);
      return answer;
    };
    const list = (token: string, query = "") => body(request, `shared${query}`, token);
    const settings = { category: "SCHOOL", tags: ["app"], audience: "FAMILY", memberIds: [], allowDownload: false, notify: false };
    const title = `Native note ${randomUUID()}`;

    // The file goes straight to storage; the app only sends its name and size.
    const bytes = Buffer.from("# Plan\n\nBring *water*.");
    const refused = await act(chief, { action: "shared-upload", data: { fileName: "a.exe", size: 5 } }, 400);
    expect(refused.error).toEqual(expect.any(String));
    const ticket = await act(chief, { action: "shared-upload", data: { fileName: "plan.md", size: bytes.length } });
    const stored = await request.put(ticket.signedUrl, { headers: { "Content-Type": ticket.contentType }, data: bytes });
    expect(stored.ok()).toBeTruthy();
    // Someone else's upload can't be checked or posted.
    await act(member, { action: "shared-check", id: ticket.draftId }, 400);
    const draft = await act(chief, { action: "shared-check", id: ticket.draftId });
    expect(draft).toMatchObject({ draftId: ticket.draftId, type: "DOCUMENT", title: "plan" });
    const { id } = await act(chief, { action: "shared-publish", data: { ...settings, draftId: draft.draftId, title } });

    const found = (await list(member, `?type=DOCUMENT&search=${encodeURIComponent(title)}`)).items;
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ id, mine: false, can: { edit: false, delete: false, download: false } });
    const search = `search?q=${encodeURIComponent(title)}`;
    expect(await body(request, `${search}&shared=1`, member)).toEqual([{ id, title, type: "Shared", path: `/shared/${id}` }]);
    // An installed app that doesn't know the section never hears of it.
    expect(await body(request, search, member)).toEqual([]);
    const opened = await act(member, { action: "shared-file", id, data: { mode: "view" } });
    expect(await (await request.get(opened.url)).text()).toBe(bytes.toString());
    await act(member, { action: "shared-file", id, data: { mode: "download" } }, 400);
    await act(member, { action: "shared-update", id, data: { ...settings, title: "Taken over" } }, 400);
    await act(member, { action: "shared-delete", id }, 400);

    await act(chief, { action: "shared-pin", id, value: "on" });
    expect((await body(request, `shared/post/${id}`, member)).pinned).toBe(true);
    const people = (await body(request, "shared/people", chief)).items;
    expect(people.length).toBeGreaterThan(0);
    const profile = await body(request, "session", member);
    const others = people.filter((person: { id: string }) => person.id !== profile.memberId);
    if (others.length) {
      await act(chief, { action: "shared-update", id, data: { ...settings, title, audience: "MEMBERS", memberIds: [others[0].id] } });
      expect((await list(member, `?search=${encodeURIComponent(title)}`)).items).toEqual([]);
      const hidden = await request.get(`/api/mobile/shared/post/${id}`, { headers: headersFor(member) });
      expect(hidden.status()).toBe(400);
      expect((await hidden.json()).error).toBe("This post isn't available.");
    }
    await act(chief, { action: "shared-delete", id });
    expect((await body(request, "shared/deleted", chief)).items.map((post: { id: string }) => post.id)).toContain(id);
    await act(chief, { action: "shared-restore", id });
    expect((await body(request, `shared/post/${id}`, chief)).title).toBe(title);

    // The server never visits a private address: this app's own page has a
    // title, but the link only gets its host's name.
    const own = new URL("/login", baseURL);
    expect(await (await request.get(own.href)).text()).toContain("<title>");
    const link = await act(chief, { action: "shared-link", value: own.href });
    expect(link).toMatchObject({ type: "LINK", title: own.hostname });
    await act(chief, { action: "shared-cancel", id: link.draftId });
    await act(chief, { action: "shared-link", value: "javascript:alert(1)" }, 400);
    const abandoned = await act(chief, { action: "shared-upload", data: { fileName: "b.md", size: 5 } });
    await act(chief, { action: "shared-cancel", id: abandoned.draftId });
    await act(chief, { action: "shared-check", id: abandoned.draftId }, 400);
  });
});
