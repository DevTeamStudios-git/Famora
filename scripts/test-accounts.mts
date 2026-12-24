// Two permanent testing accounts in the live family, for trying games between
// the web and Android. Family members never see them: they have the Hidden Admin
// role (only Hidden Admins see one another), with every permission an ordinary
// member lacks taken away. Never delete them.
//
// They have no password. A sign-in is minted with the service role key:
//   ENV_FILE=<path to .env> pnpm exec tsx scripts/test-accounts.mts create
//   ENV_FILE=<path to .env> pnpm exec tsx scripts/test-accounts.mts session a|b
// `session` writes test-results/test-account-<a|b>.json (ignored by git).
//
// When playing with them, keep "spectators" off: a finished table open to
// spectators shows its players' names in the family's history.
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { Client } from "pg";
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_KEYS,
} from "../src/lib/authorization/permissions";

config({ path: process.env.ENV_FILE ?? ".env", quiet: true });

const FAMILY = process.env.FAMORA_FAMILY_ID ?? "00000000-0000-4000-8000-000000000001";
const ACCOUNTS = {
  a: { email: "famora-test-a@example.test", name: "Test Account A" },
  b: { email: "famora-test-b@example.test", name: "Test Account B" },
} as const;

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function create() {
  const member = new Set<string>(DEFAULT_ROLE_PERMISSIONS.MEMBER);
  const denied = PERMISSION_KEYS.filter((key) => !member.has(key));
  const database = new Client({ connectionString: process.env.DIRECT_URL, connectionTimeoutMillis: 15000 });
  await database.connect();
  try {
    for (const { email, name } of Object.values(ACCOUNTS)) {
      const existing = await database.query("SELECT id FROM users WHERE email = $1", [email]);
      let userId: string | undefined = existing.rows[0]?.id;
      if (!userId) {
        const { data, error } = await admin.auth.admin.createUser({
          email,
          email_confirm: true,
          user_metadata: { full_name: name },
        });
        if (error || !data.user) throw new Error(`Cannot create ${email}: ${error?.message}`);
        userId = data.user.id;
      }
      await database.query("BEGIN");
      await database.query(
        'INSERT INTO family_whitelist (id, "familyId", email, "internalRole") VALUES ($1,$2,$3,\'HIDDEN_ADMIN\') ON CONFLICT ("familyId", email) DO NOTHING',
        [randomUUID(), FAMILY, email],
      );
      await database.query(
        'INSERT INTO users (id, email, "displayName") VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
        [userId, email, name],
      );
      let row = await database.query('SELECT id FROM family_members WHERE "familyId" = $1 AND "userId" = $2', [FAMILY, userId]);
      if (!row.rows[0])
        row = await database.query(
          'INSERT INTO family_members (id,"familyId","userId","internalRole","displayRole") VALUES ($1,$2,$3,\'HIDDEN_ADMIN\',\'MEMBER\') RETURNING id',
          [randomUUID(), FAMILY, userId],
        );
      for (const permission of denied)
        await database.query(
          'INSERT INTO family_grants (id,"familyId","memberId",permission,granted) VALUES ($1,$2,$3,$4,false) ON CONFLICT ("memberId", permission) DO UPDATE SET granted = false',
          [randomUUID(), FAMILY, row.rows[0].id, permission],
        );
      await database.query("COMMIT");
      console.log(`${name} ready (${email}), ${denied.length} manager permissions denied.`);
    }
  } finally {
    await database.end();
  }
}

async function session(which: keyof typeof ACCOUNTS) {
  const { email } = ACCOUNTS[which];
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const token = link.data.properties?.hashed_token;
  if (!token) throw new Error("Cannot generate test sign-in.");
  const signed = await createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).auth.verifyOtp({ type: "magiclink", token_hash: token });
  if (!signed.data.session) throw new Error(`Cannot sign in: ${signed.error?.message}`);
  const cookies: { name: string; value: string }[] = [];
  const server = createServerClient(url, anon, {
    cookies: {
      getAll: () => cookies,
      setAll: (next) => void cookies.push(...next.map(({ name, value }) => ({ name, value }))),
    },
  });
  await server.auth.setSession(signed.data.session);
  await mkdir("test-results", { recursive: true });
  await writeFile(
    `test-results/test-account-${which}.json`,
    JSON.stringify({
      storageKey: `sb-${new URL(url).hostname.split(".")[0]}-auth-token`,
      session: signed.data.session,
      cookies,
    }),
    { mode: 0o600 },
  );
  console.log(`Sign-in for ${email} written to test-results/test-account-${which}.json.`);
}

const [command, which] = process.argv.slice(2);
if (command === "create") await create();
else if (command === "session" && (which === "a" || which === "b")) await session(which);
else throw new Error("Usage: test-accounts.mts create | session a|b");
