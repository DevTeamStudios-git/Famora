// Extracts every translatable string (t("...") calls plus user-facing copy in
// config and server modules) and keeps the locale JSON files up to date.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = process.cwd();
const messagesDir = path.join(root, "src/lib/i18n/messages");
const LOCALES = ["en", "fr", "es", "de", "pt", "it"];
const skipTranslate = process.argv.includes("--no-translate");
const repairSame = process.argv.includes("--repair-same");

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["generated", "node_modules"].includes(entry.name)) continue;
      walk(full, out);
    } else if (/\.(tsx?|mts)$/.test(entry.name) && !entry.name.includes(".test.")) {
      out.push(full);
    }
  }
  return out;
}

const keys = new Set();
function add(key) {
  if (typeof key !== "string") return;
  if (/[\r\n]/.test(key)) return;
  const clean = key.replace(/\s+/g, " ").trim();
  if (!/[A-Za-zÀ-ÿ]/.test(clean)) return;
  if (clean.length > 500) return;
  keys.add(clean);
}

// 1. All literal t("...") calls, in the web app and the Android app
// (mobile/src), including both sides of ?: and ||/?? inside the call.
function addLeaves(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) add(node.text);
  else if (ts.isConditionalExpression(node)) {
    addLeaves(node.whenTrue);
    addLeaves(node.whenFalse);
  } else if (ts.isParenthesizedExpression(node)) addLeaves(node.expression);
  else if (
    ts.isBinaryExpression(node) &&
    [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(node.operatorToken.kind)
  ) {
    addLeaves(node.left);
    addLeaves(node.right);
  }
}
for (const file of [
  ...walk(path.join(root, "src")),
  ...walk(path.join(root, "mobile/src")).filter((f) => !f.endsWith("messages.generated.ts")),
]) {
  const text = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      ["t", "tKey"].includes(node.expression.text) &&
      node.arguments.length >= 1
    ) {
      addLeaves(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
}

// 2. User-facing strings from config modules rendered via t(value).
function collectStrings(file, predicate) {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) return;
  const text = fs.readFileSync(full, "utf8");
  const sf = ts.createSourceFile(
    full,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  function visit(node) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (predicate(node.text)) add(node.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
}

const isCopy = (value) =>
  /^[A-Z]/.test(value) && value.length <= 300 && !/https?:\/\//.test(value);
const skipKeys = new Set([
  "src/lib/i18n/translate.ts",
  "src/lib/i18n/server.ts",
  "src/lib/i18n/client.tsx",
  "src/lib/i18n/config.ts",
]);

for (const file of [
  "src/lib/workspace.ts",
  "src/lib/preferences.ts",
  "src/lib/navigation.ts",
  "src/lib/authorization/roles.ts",
  "src/lib/authorization/permissions.ts",
  "src/lib/games/constants.ts",
  "src/lib/games/quiz-permissions.ts",
  "src/lib/games/settings.ts",
  "src/lib/games/state-machine.ts",
  "src/lib/agenda/colors.ts",
  "src/lib/agenda/tempo-family.ts",
  "src/lib/notebook.ts",
]) {
  // Labels may contain "/" ("Pin/unpin any message"); paths start with "/"
  // and are already excluded because copy starts with a capital letter.
  collectStrings(file, (value) => isCopy(value) && !value.includes("//"));
}

// 3. Server-side user-facing messages (errors, success strings, stats labels).
for (const file of walk(path.join(root, "src/server"))) {
  collectStrings(
    path.relative(root, file),
    (value) =>
      isCopy(value) &&
      !value.startsWith("/") &&
      !value.includes("/") &&
      !/^(GET|POST|PUT|DELETE|PATCH)$/.test(value),
  );
}
for (const file of walk(path.join(root, "src/lib/validation"))) {
  collectStrings(
    path.relative(root, file),
    (value) => (isCopy(value) || value.startsWith("{")) && !value.includes("/"),
  );
}
collectStrings("src/lib/auth/native-context.ts", isCopy);
collectStrings("src/lib/games/names.ts", isCopy);
collectStrings("src/lib/games/host-defaults.ts", isCopy);

// 3b. Object-literal copy (field labels, nav titles, shelves, option arrays)
// that is rendered through t(value) rather than an inline t("...") call.
for (const dir of ["src/components", "src/lib", "src/app"]) {
  for (const file of walk(path.join(root, dir))) {
    const relative = path.relative(root, file).replace(/\\/g, "/");
    if (relative.startsWith("src/lib/i18n/")) continue;
    const text = fs.readFileSync(file, "utf8");
    const sf = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const COPY_PROPS = new Set([
      "label",
      "title",
      "hint",
      "description",
      "placeholder",
      "text",
      "message",
      "subtitle",
      "empty",
      "heading",
    ]);
    function addStringValue(node) {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        if (isCopy(node.text) && !node.text.startsWith("/")) add(node.text);
      } else if (ts.isArrayLiteralExpression(node)) {
        for (const el of node.elements) {
          if (ts.isStringLiteral(el) || ts.isNoSubstitutionTemplateLiteral(el)) {
            if (isCopy(el.text) && !el.text.startsWith("/")) add(el.text);
          }
        }
      }
    }
    function visit(node) {
      if (ts.isPropertyAssignment(node)) {
        const name = ts.isIdentifier(node.name)
          ? node.name.text
          : ts.isStringLiteral(node.name)
            ? node.name.text
            : null;
        if (name && COPY_PROPS.has(name)) addStringValue(node.initializer);
        if (name === "options") addStringValue(node.initializer);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
  }
}

// 4. Option values displayed in selects (translated via optionLabel).
for (const value of [
  "system",
  "light",
  "dark",
  "comfortable",
  "compact",
  "locale",
  "newest",
  "name",
  "updated",
  "title",
  "day",
  "week",
  "month",
  "year",
  "agenda",
  "home",
  "chat",
  "tasks",
  "default",
  "allow",
  "deny",
  "Each question's own",
  "10 seconds",
  "15 seconds",
  "20 seconds",
  "30 seconds",
  "45 seconds",
  "60 seconds",
  "Family names",
  "Randomized",
  "Standard",
  "Classic",
  "Relaxed",
  "Presentation",
  "TODO",
  "IN PROGRESS",
  "COMPLETED",
  "LOW",
  "MEDIUM",
  "HIGH",
  "URGENT",
  "NORMAL",
  "IMPORTANT",
  "PUBLISHED",
  "DRAFT",
  "SCHEDULED",
  "ARCHIVED",
  "ACTIVE",
  "DISABLED",
  "MEMBER",
  "CO FAMILY CHIEF",
  "FAMILY CHIEF",
  "HIDDEN ADMIN",
  "Indigo",
  "Teal",
  "Moss",
  "Amber",
  "Coral",
  "Rose",
  "Violet",
  "Sky",
  "Slate",
  "Today",
  "Tomorrow",
  "All day",
  "Week",
  "Month",
  "Agenda",
  "Everyone",
  "Only the owner",
  "All notes",
  "Pinned",
  "Archived",
  "Trash",
  "PENDING",
  "coral",
  "teal",
  "amber",
  "blue",
  "violet",
  "green",
  "Family meeting",
  "Date:",
  "What went well",
  "Topics to discuss",
  "Decisions",
  "Next steps",
  "This week",
  "Priorities",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Weekend",
  "Remember",
  "Trip plan",
  "Destination:",
  "Dates:",
  "Before we leave",
  "Packing",
  "Reservations",
  "Emergency contacts",
]) {
  add(value);
}

// 5. Permission group headings (rendered with t(group) on the role page).
for (const value of [
  "Family",
  "Members",
  "Whitelist",
  "Chat",
  "DMs",
  "Agenda",
  "Tasks",
  "Notebook",
  "Files",
  "Polls",
  "Announcements",
  "Contacts",
  "Recipes",
  "Memories",
  "Notifications",
  "Games",
  "Administration",
]) {
  add(value);
}

const sortedKeys = [...keys].sort((a, b) => a.localeCompare(b));

if (skipTranslate) {
  const englishOnly = {};
  for (const key of sortedKeys) englishOnly[key] = key;
  fs.writeFileSync(
    path.join(messagesDir, "en.json"),
    JSON.stringify(englishOnly, null, 2) + "\n",
  );
  console.log(`Collected ${sortedKeys.length} keys.`);
  process.exit(0);
}

async function translateBatch(texts, target) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const params = new URLSearchParams({ client: "gtx", sl: "en", tl: target });
      for (const text of texts) params.append("q", text);
      const res = await fetch(
        `https://translate.googleapis.com/translate_a/t?${params.toString()}`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const list = Array.isArray(data)
        ? data.map((item) =>
            Array.isArray(item) ? item.join("") : String(item ?? ""),
          )
        : [String(data ?? "")];
      if (list.length !== texts.length)
        throw new Error(`Expected ${texts.length}, got ${list.length}`);
      return list;
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
}

// Preserve simple placeholders exactly as written.
function protectPlaceholders(text) {
  const vars = [];
  const protectedText = text.replace(/\{(\w+)\}/g, (match, name) => {
    vars.push(match);
    return `__PH${vars.length - 1}__`;
  });
  return { protectedText, vars };
}
function restorePlaceholders(text, vars) {
  return text.replace(/__PH(\d+)__/g, (_, i) => vars[Number(i)] ?? "");
}

const english = {};
for (const key of sortedKeys) english[key] = key;
fs.writeFileSync(
  path.join(messagesDir, "en.json"),
  JSON.stringify(english, null, 2) + "\n",
);

for (const locale of LOCALES.filter((l) => l !== "en")) {
  const file = path.join(messagesDir, `${locale}.json`);
  const existing = JSON.parse(fs.readFileSync(file, "utf8"));
  const missing = sortedKeys.filter((key) => !existing[key]);
  if (missing.length) {
    console.log(`${locale}: translating ${missing.length} new strings…`);
    const BATCH = 40;
    for (let i = 0; i < missing.length; i += BATCH) {
      const batch = missing.slice(i, i + BATCH);
      const protectedBatch = batch.map((text) => protectPlaceholders(text));
      const translated = await translateBatch(
        protectedBatch.map((p) => p.protectedText),
        locale,
      );
      batch.forEach((key, index) => {
        const restored = restorePlaceholders(
          translated[index],
          protectedBatch[index].vars,
        );
        existing[key] = restored || key;
      });
      process.stdout.write(
        `\r${locale}: ${Math.min(i + BATCH, missing.length)}/${missing.length}`,
      );
      await new Promise((r) => setTimeout(r, 120));
    }
    process.stdout.write("\n");
  }
  if (repairSame) {
    const sameKeys = sortedKeys.filter((key) => existing[key] === key);
    console.log(`${locale}: retrying ${sameKeys.length} identical strings…`);
    const BATCH = 8;
    let changed = 0;
    for (let i = 0; i < sameKeys.length; i += BATCH) {
      const batch = sameKeys.slice(i, i + BATCH);
      const protectedBatch = batch.map((text) => protectPlaceholders(text));
      const translated = await translateBatch(
        protectedBatch.map((p) => p.protectedText),
        locale,
      );
      batch.forEach((key, index) => {
        const restored = restorePlaceholders(
          translated[index],
          protectedBatch[index].vars,
        );
        if (restored && restored !== key) {
          existing[key] = restored;
          changed++;
        }
      });
      await new Promise((r) => setTimeout(r, 120));
    }
    console.log(`${locale}: repaired ${changed} strings.`);
  }
  const output = {};
  for (const key of sortedKeys) output[key] = existing[key] ?? key;
  fs.writeFileSync(file, JSON.stringify(output, null, 2) + "\n");
}
console.log(`Dictionary updated with ${sortedKeys.length} keys.`);
