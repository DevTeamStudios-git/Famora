// One-off codemod: wraps user-facing JSX strings in t("...") calls and adds
// the useT() hook to client components. Preserves surrounding formatting by
// editing source ranges instead of re-printing the AST.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = process.cwd();
const dryRun = process.argv.includes("--dry-run");
const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["generated", "node_modules"].includes(entry.name)) continue;
      walk(full, out);
    } else if (entry.name.endsWith(".tsx") && !entry.name.includes(".test.")) {
      out.push(full);
    }
  }
  return out;
}

const targets = files.length
  ? files.map((f) => path.resolve(root, f))
  : walk(path.join(root, "src")).filter((file) => {
      const text = fs.readFileSync(file, "utf8");
      return /^\s*["']use client["']/.test(text);
    });

const TRANSLATE_ATTRS = new Set([
  "placeholder",
  "aria-label",
  "title",
  "alt",
  "label",
  "description",
  "submit",
  "emptyTitle",
  "emptyBody",
  "caption",
  "eyebrow",
  "confirmLabel",
  "cancelLabel",
  "hint",
]);

const SKIP_FILES = new Set([
  "src/lib/i18n/client.tsx",
  "src/components/i18n/language-switcher.tsx",
  "src/components/i18n/app-language-picker.tsx",
  "src/components/i18n/locale-sync.tsx",
  "src/components/core/action-form.tsx",
  "src/components/core/settings-page.tsx",
]);

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&quot;|&#34;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function normalizeText(text) {
  return decodeEntities(text).replace(/\s+/g, " ").trim();
}

function hasLetter(text) {
  return /[A-Za-zÀ-ÿ]/.test(text);
}

function isEligibleFunction(node) {
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node)
  ) {
    let name = node.name?.getText?.() ?? "";
    if (!name && ts.isArrowFunction(node)) {
      const parent = node.parent;
      if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name))
        name = parent.name.text;
      else if (ts.isExportAssignment(parent)) name = "default";
    }
    if (!name && ts.isFunctionExpression(node)) {
      const parent = node.parent;
      if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name))
        name = parent.name.text;
    }
    if (!name && ts.isFunctionDeclaration(node)) {
      const mods = ts.getModifiers?.(node) ?? [];
      if (mods.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword))
        name = "default";
    }
    if (ts.isFunctionDeclaration(node) && /^[A-Z]/.test(node.name?.text ?? ""))
      return true;
    if (/^[A-Z]/.test(name)) return true;
    if (/^use[A-Z]/.test(name)) return true;
    return false;
  }
  return false;
}

function findEnclosingComponent(node) {
  let current = node.parent;
  while (current) {
    if (isEligibleFunction(current)) {
      if (!current.body || !ts.isBlock(current.body)) {
        // Concise arrow component: skip to be safe.
        return null;
      }
      return current;
    }
    current = current.parent;
  }
  return null;
}

function hasUseTHook(fn) {
  let found = false;
  function visit(node) {
    if (found) return;
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "t" &&
      node.initializer &&
      ts.isCallExpression(node.initializer) &&
      node.initializer.expression.getText().match(/useT$/)
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  }
  if (fn.body) visit(fn.body);
  return found;
}

function applyEdits(text, edits) {
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  let output = text;
  let lastStart = Infinity;
  for (const edit of sorted) {
    if (edit.end > lastStart) {
      // Overlapping edit; skip it.
      continue;
    }
    output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
    lastStart = edit.start;
  }
  return output;
}

let changedFiles = 0;
let wrappedTotal = 0;
const skipped = [];

for (const file of targets) {
  const rel = path.relative(root, file).replaceAll("\\", "/");
  if (SKIP_FILES.has(rel)) continue;
  const original = fs.readFileSync(file, "utf8");
  if (!/^\s*["']use client["']/.test(original)) continue;
  const eol = original.includes("\r\n") ? "\r\n" : "\n";

  const sf = ts.createSourceFile(
    file,
    original,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const edits = [];
  const hookFns = new Set();

  function addWrap(start, end, key) {
    edits.push({
      start,
      end,
      text: `t(${JSON.stringify(key)})`,
    });
    wrappedTotal++;
  }

  const rawEol = original.includes("\r\n") ? "\r\n" : "\n";

  function registerHook(fn) {
    if (!hasUseTHook(fn)) hookFns.add(fn);
  }

  function visitJsxText(node) {
    if (!ts.isJsxText(node)) return;
    const raw = node.text;
    if (!raw.trim()) return;
    const key = normalizeText(raw);
    if (!hasLetter(key) || key.length > 500) return;
    const fn = findEnclosingComponent(node);
    if (!fn) {
      skipped.push(`${rel}: JSXText without component: ${key.slice(0, 50)}`);
      return;
    }
    // Determine heading/tail spaces that matter between inline siblings.
    const siblings = node.parent?.children ?? [];
    const index = siblings.indexOf(node);
    const prev = index > 0 ? siblings[index - 1] : null;
    const next = index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : null;
    const leadingSpace = !!prev && /^[ \t]/.test(raw);
    const trailingSpace = !!next && /[ \t]$/.test(raw);
    const text =
      (leadingSpace ? '{" "}' : "") +
      `{t(${JSON.stringify(key)})}` +
      (trailingSpace ? '{" "}' : "");
    edits.push({ start: node.getStart(sf), end: node.getEnd(), text });
    registerHook(fn);
    wrappedTotal++;
  }

  function displayStrings(expr, out) {
    if (!expr) return;
    if (ts.isParenthesizedExpression(expr)) {
      displayStrings(expr.expression, out);
      return;
    }
    if (ts.isStringLiteral(expr)) {
      const key = normalizeText(expr.text);
      if (hasLetter(key) && key.length <= 500) out.push({ node: expr, key });
      return;
    }
    if (ts.isNoSubstitutionTemplateLiteral(expr)) {
      const key = normalizeText(expr.text);
      if (hasLetter(key) && key.length <= 500) out.push({ node: expr, key });
      return;
    }
    if (ts.isConditionalExpression(expr)) {
      displayStrings(expr.whenTrue, out);
      displayStrings(expr.whenFalse, out);
      return;
    }
    if (ts.isBinaryExpression(expr)) {
      const op = expr.operatorToken.kind;
      if (
        op === ts.SyntaxKind.AmpersandAmpersandToken ||
        op === ts.SyntaxKind.BarBarToken ||
        op === ts.SyntaxKind.QuestionQuestionToken
      ) {
        displayStrings(expr.right, out);
      }
    }
  }

  function visitNode(node) {
    if (ts.isJsxText(node)) {
      visitJsxText(node);
      return;
    }
    if (ts.isJsxExpression(node)) {
      const expr = node.expression;
      if (expr) {
        const found = [];
        displayStrings(expr, found);
        if (found.length) {
          const fn = findEnclosingComponent(node);
          if (!fn) {
            for (const item of found)
              skipped.push(`${rel}: expression without component: ${item.key.slice(0, 50)}`);
          } else {
            registerHook(fn);
            for (const item of found) {
              // Replace literal node with t("key")
              addWrap(
                item.node.getStart(sf),
                item.node.getEnd(),
                item.key,
              );
            }
          }
        }
      }
      // Don't return: still visit nested JSX inside expression.
    }
    if (ts.isJsxAttribute(node) && TRANSLATE_ATTRS.has(node.name.getText(sf))) {
      const init = node.initializer;
      if (init && ts.isStringLiteral(init)) {
        const key = normalizeText(init.text);
        if (hasLetter(key)) {
          const fn = findEnclosingComponent(node);
          if (fn) {
            registerHook(fn);
            edits.push({
              start: init.getStart(sf),
              end: init.getEnd(),
              text: `{t(${JSON.stringify(key)})}`,
            });
            wrappedTotal++;
          }
        }
      } else if (init && ts.isJsxExpression(init) && init.expression) {
        const found = [];
        displayStrings(init.expression, found);
        if (found.length) {
          const fn = findEnclosingComponent(node);
          if (fn) {
            registerHook(fn);
            for (const item of found)
              addWrap(item.node.getStart(sf), item.node.getEnd(), item.key);
          }
        }
      }
    }
    // Toast messages in client code.
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "toast" &&
      /^(error|success|message|info|warning)$/.test(node.expression.name.text) &&
      node.arguments.length
    ) {
      const arg = node.arguments[0];
      if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) {
        const key = normalizeText(arg.text);
        if (hasLetter(key)) {
          const fn = findEnclosingComponent(node);
          if (fn) {
            registerHook(fn);
            addWrap(arg.getStart(sf), arg.getEnd(), key);
          }
        }
      }
    }
    ts.forEachChild(node, visitNode);
  }

  visitNode(sf);

  // Remove wraps that are already inside t(...) calls? displayStrings never
  // visits call arguments, and JSXText/attrs don't overlap.
  if (!wrappedTotal) continue;
  // Filter overlapping edits (e.g. JSX expression containing conditional
  // strings and child JSX text is separate ranges, no overlap).
  for (const fn of hookFns) {
    const body = fn.body;
    if (!body || !ts.isBlock(body)) continue;
    const insertPos = body.getStart(sf) + 1;
    edits.push({
      start: insertPos,
      end: insertPos,
      text: `${rawEol}  const t = useT();`,
    });
  }
  if (hookFns.size) {
    const importText = `import { useT } from "@/lib/i18n/client";${rawEol}`;
    if (!original.includes("@/lib/i18n/client")) {
      // Insert after the last import declaration or after "use client".
      const imports = sf.statements.filter(ts.isImportDeclaration);
      if (imports.length) {
        const last = imports[imports.length - 1];
        const pos = last.getEnd();
        edits.push({ start: pos, end: pos, text: rawEol + importText.slice(0, -rawEol.length) });
      } else {
        const pos = original.indexOf(rawEol) + rawEol.length;
        edits.push({ start: pos, end: pos, text: importText });
      }
    }
  }
  const next = applyEdits(original, edits);
  if (next !== original) {
    changedFiles++;
    if (!dryRun) fs.writeFileSync(file, next);
  }
}

console.log(
  `${dryRun ? "[dry-run] " : ""}Changed ${changedFiles} files, wrapped ${wrappedTotal} strings.`,
);
if (skipped.length) {
  console.log(`Skipped ${skipped.length}:`);
  console.log(skipped.slice(0, 40).join("\n"));
}
