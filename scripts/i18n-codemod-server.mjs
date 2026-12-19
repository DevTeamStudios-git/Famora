// Codemod for Server Components: wraps user-facing JSX strings in t("...")
// and injects `const t = await getT();` into component functions.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = process.cwd();
const dryRun = process.argv.includes("--dry-run");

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
  "action",
]);

const SKIP = new Set([
  "src/components/core/settings-page.tsx",
  "src/components/core/admin-page.tsx",
  "src/app/(family)/settings/role/page.tsx",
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
const hasLetter = (text) => /[A-Za-zÀ-ÿ]/.test(text);

function componentName(node) {
  if (ts.isFunctionDeclaration(node)) {
    return node.name?.text ?? "default";
  }
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
    const p = node.parent;
    if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
    if (ts.isExportAssignment(p)) return "default";
  }
  return "";
}

function findEnclosingComponent(node) {
  let cur = node.parent;
  while (cur) {
    if (
      ts.isFunctionDeclaration(cur) ||
      ts.isArrowFunction(cur) ||
      ts.isFunctionExpression(cur)
    ) {
      const name = componentName(cur);
      if (/^[A-Z]/.test(name)) {
        if (!cur.body || !ts.isBlock(cur.body)) return null;
        return { fn: cur, name };
      }
    }
    cur = cur.parent;
  }
  return null;
}

function hasHook(fn) {
  let found = false;
  function visit(node) {
    if (found) return;
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "t" &&
      node.initializer &&
      ts.isCallExpression(node.initializer) &&
      node.initializer.expression.getText().match(/getT$/)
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
    if (edit.end > lastStart) continue;
    output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
    lastStart = edit.start;
  }
  return output;
}

let changedFiles = 0;
let wrappedTotal = 0;
const skipped = [];

for (const file of walk(path.join(root, "src"))) {
  const rel = path.relative(root, file).replaceAll("\\", "/");
  if (SKIP.has(rel)) continue;
  const original = fs.readFileSync(file, "utf8");
  if (/^\s*["']use client["']/.test(original)) continue;

  const sf = ts.createSourceFile(
    file,
    original,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const rawEol = original.includes("\r\n") ? "\r\n" : "\n";
  const edits = [];
  const hookFns = new Set();

  function displayStrings(expr, out) {
    if (!expr) return;
    if (ts.isParenthesizedExpression(expr)) return displayStrings(expr.expression, out);
    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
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
      )
        displayStrings(expr.right, out);
    }
  }

  function visit(node) {
    if (ts.isJsxText(node)) {
      const raw = node.text;
      if (raw.trim()) {
        const key = normalizeText(raw);
        if (hasLetter(key) && key.length <= 500) {
          const comp = findEnclosingComponent(node);
          if (!comp) skipped.push(`${rel}: ${key.slice(0, 40)}`);
          else {
            const siblings = node.parent?.children ?? [];
            const idx = siblings.indexOf(node);
            const prev = idx > 0 ? siblings[idx - 1] : null;
            const next = idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : null;
            const leading = !!prev && /^[ \t]/.test(raw);
            const trailing = !!next && /[ \t]$/.test(raw);
            edits.push({
              start: node.getStart(sf),
              end: node.getEnd(),
              text: `${leading ? '{" "}' : ""}{t(${JSON.stringify(key)})}${trailing ? '{" "}' : ""}`,
            });
            if (!hasHook(comp.fn)) hookFns.add(comp.fn);
            wrappedTotal++;
          }
        }
      }
      return;
    }
    if (ts.isJsxExpression(node)) {
      const parentAttr =
        node.parent && ts.isJsxAttribute(node.parent) ? node.parent : null;
      const attrName = parentAttr ? parentAttr.name.getText(sf) : null;
      if (parentAttr && !TRANSLATE_ATTRS.has(attrName)) {
        // skip technical attributes
      } else if (node.expression) {
        const found = [];
        displayStrings(node.expression, found);
        if (found.length) {
          const comp = findEnclosingComponent(node);
          if (!comp) {
            for (const item of found) skipped.push(`${rel}: ${item.key.slice(0, 40)}`);
          } else {
            if (!hasHook(comp.fn)) hookFns.add(comp.fn);
            for (const item of found) {
              edits.push({
                start: item.node.getStart(sf),
                end: item.node.getEnd(),
                text: `t(${JSON.stringify(item.key)})`,
              });
              wrappedTotal++;
            }
          }
        }
      }
    }
    if (ts.isJsxAttribute(node) && TRANSLATE_ATTRS.has(node.name.getText(sf))) {
      const init = node.initializer;
      if (init && ts.isStringLiteral(init)) {
        const key = normalizeText(init.text);
        if (hasLetter(key)) {
          const comp = findEnclosingComponent(node);
          if (!comp) skipped.push(`${rel}: attr ${key.slice(0, 40)}`);
          else {
            if (!hasHook(comp.fn)) hookFns.add(comp.fn);
            edits.push({
              start: init.getStart(sf),
              end: init.getEnd(),
              text: `{t(${JSON.stringify(key)})}`,
            });
            wrappedTotal++;
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  if (!wrappedTotal) continue;
  for (const fn of hookFns) {
    const body = fn.body;
    const insertPos = body.getStart(sf) + 1;
    edits.push({
      start: insertPos,
      end: insertPos,
      text: `${rawEol}  const t = await getT();`,
    });
    // Ensure async
    const textBefore =
      fn.getStart(sf) > 0 ? original.slice(Math.max(0, fn.getStart(sf) - 12), fn.getStart(sf)) : "";
    const start = fn.getStart(sf);
    if (!/\basync\s+$/.test(textBefore)) {
      if (ts.isFunctionDeclaration(fn)) {
        const mods = ts.getModifiers?.(fn) ?? [];
        const fnKeywordPos = fn.getChildren(sf).find((c) => c.kind === ts.SyntaxKind.FunctionKeyword)?.getStart(sf);
        if (fnKeywordPos !== undefined)
          edits.push({ start: fnKeywordPos, end: fnKeywordPos, text: "async " });
      } else {
        // Arrow/function expression assigned: inject before parameters or arrow
        const firstToken = fn
          .getChildren(sf)
          .find((c) => c.kind === ts.SyntaxKind.OpenParenToken);
        if (firstToken)
          edits.push({ start: firstToken.getStart(sf), end: firstToken.getStart(sf), text: "async " });
      }
    }
  }
  if (hookFns.size) {
    const importLine = `import { getT } from "@/lib/i18n/server";`;
    if (!original.includes("@/lib/i18n/server")) {
      const imports = sf.statements.filter(ts.isImportDeclaration);
      if (imports.length) {
        const pos = imports[imports.length - 1].getEnd();
        edits.push({ start: pos, end: pos, text: rawEol + importLine });
      } else {
        const pos = original.indexOf(rawEol) + rawEol.length;
        edits.push({ start: pos, end: pos, text: importLine + rawEol });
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
if (skipped.length) console.log(`Skipped ${skipped.length}:\n${skipped.slice(0, 60).join("\n")}`);
