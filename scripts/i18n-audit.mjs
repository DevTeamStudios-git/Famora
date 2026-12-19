// Finds likely untranslated user-facing strings in TSX/TS source.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = process.cwd();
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

const attrNames = new Set([
  "placeholder", "title", "aria-label", "alt", "label", "description",
  "aria-description", "aria-placeholder", "aria-roledescription",
]);
const technicalWords = /^(https?:|\/|#|\.|[a-z-]+$|flex |grid |text-|bg-|border|rounded|px-|py-|p-|m-|w-|h-|gap-|items-|justify-|overflow|whitespace|shrink|min-|max-|absolute|relative|inset|opacity|transition|animate|cursor|select-|pointer-|sr-only|hidden|block|inline|font-|leading-|tracking-|uppercase|truncate|line-clamp|space-y|space-x|divide-|ring-|shadow|outline|focus:|hover:|disabled:|group-|peer-|data-|aria-|md:|sm:|lg:|xl:|2xl:|dark:|motion-|backdrop|z-)/;
const looksEnglish = (s) =>
  /[A-Za-z]{2,}/.test(s) &&
  !/^[\w./:-]+$/.test(s.trim()) &&
  !technicalWords.test(s.trim()) &&
  s.trim().length > 1;

const isCallTo = (node, name) =>
  ts.isCallExpression(node) &&
  ((ts.isIdentifier(node.expression) && node.expression.text === name) ||
    (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === name));

const results = new Map();
function report(file, line, kind, text) {
  const rel = path.relative(root, file).replaceAll("\\", "/");
  if (!results.has(rel)) results.set(rel, []);
  results.get(rel).push(`${rel}:${line} [${kind}] ${text.replace(/\s+/g, " ").slice(0, 120)}`);
}

for (const file of walk(path.join(root, "src"))) {
  const text = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

  function visit(node, inT = false) {
    if (ts.isJsxText(node)) {
      const trimmed = node.text.replace(/\s+/g, " ").trim();
      if (trimmed && /[A-Za-z]{2,}/.test(trimmed) && !technicalWords.test(trimmed)) {
        report(file, lineOf(node), "jsxtext", trimmed);
      }
    }
    if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(sf);
      let value = null;
      if (ts.isStringLiteral(node.initializer)) value = node.initializer;
      else if (
        ts.isJsxExpression(node.initializer) &&
        node.initializer.expression &&
        ts.isStringLiteral(node.initializer.expression)
      )
        value = node.initializer.expression;
      if (value && attrNames.has(name) && looksEnglish(value.text)) {
        report(file, lineOf(node), `attr:${name}`, value.text);
      }
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const calleeName = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : "";
      if (calleeName === "t") return; // skip internals of t()
      if (["toast", "error", "success", "info", "warning", "message", "alert"].includes(calleeName)) {
        for (const arg of node.arguments) {
          if (ts.isStringLiteral(arg) && looksEnglish(arg.text)) {
            report(file, lineOf(arg), `call:${calleeName}`, arg.text);
          }
          if (ts.isTemplateExpression(arg)) {
            report(file, lineOf(arg), `call:${calleeName}-template`, arg.getText(sf));
          }
        }
      }
    }
    if (
      ts.isJsxExpression(node) &&
      node.expression &&
      !ts.isJsxElement(node.parent) &&
      !ts.isJsxFragment(node.parent)
    ) {
      // handled below for children
    }
    if (ts.isJsxExpression(node) && node.expression) {
      const e = node.expression;
      if (ts.isStringLiteral(e) && looksEnglish(e.text)) {
        report(file, lineOf(e), "jsxexpr", e.text);
      }
      if (ts.isTemplateExpression(e)) {
        const raw = e.getText(sf);
        if (/[A-Za-z]{2,}/.test(raw) && !technicalWords.test(raw)) {
          report(file, lineOf(e), "jsxtemplate", raw);
        }
      }
      if (ts.isConditionalExpression(e)) {
        for (const branch of [e.whenTrue, e.whenFalse]) {
          if (ts.isStringLiteral(branch) && looksEnglish(branch.text))
            report(file, lineOf(branch), "ternary", branch.text);
        }
      }
      if (
        ts.isBinaryExpression(e) &&
        [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(e.operatorToken.kind) &&
        ts.isStringLiteral(e.right) &&
        looksEnglish(e.right.text)
      ) {
        report(file, lineOf(e.right), "logical", e.right.text);
      }
      if (
        ts.isBinaryExpression(e) &&
        e.operatorToken.kind === ts.SyntaxKind.PlusToken
      ) {
        const raw = e.getText(sf);
        if (/[A-Za-z]{3,}/.test(raw) && !technicalWords.test(raw))
          report(file, lineOf(e), "concat", raw);
      }
    }
    ts.forEachChild(node, (child) => visit(child, inT));
  }
  visit(sf);
}

const entries = [...results.entries()].sort((a, b) => a[0].localeCompare(b[0]));
for (const [, lines] of entries) for (const line of lines) console.log(line);
console.log(`\n${entries.reduce((n, [, l]) => n + l.length, 0)} candidates in ${entries.length} files`);
