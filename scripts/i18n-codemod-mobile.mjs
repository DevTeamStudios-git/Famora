// One-off codemod: wraps user-facing strings in the React Native app
// (mobile/src) in t('...') calls from ./i18n. Edits source ranges instead of
// re-printing, so formatting is kept. Prints strings it could not convert
// (template literals, module-level objects) for manual follow-up.
//   node scripts/i18n-codemod-mobile.mjs [--dry-run] [files...]
import fs from "fs";
import path from "path";
import ts from "typescript";

const dryRun = process.argv.includes("--dry-run");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const dir = path.join(process.cwd(), "mobile/src");
const SKIP = new Set(["i18n.ts", "messages.generated.ts", "icons.tsx", "native.ts", "types.ts"]);
const files = args.length
  ? args.map((f) => path.resolve(f))
  : fs
      .readdirSync(dir)
      .filter((f) => /\.tsx?$/.test(f) && !SKIP.has(f))
      .map((f) => path.join(dir, f));

const ATTRS = new Set([
  "title", "body", "label", "placeholder", "accessibilityLabel", "accessibilityHint",
  "text", "message", "subtitle", "hint", "emptyTitle", "emptyBody", "submit",
  "confirmLabel", "cancelLabel", "description",
]);
const PROPS = new Set([
  "label", "title", "body", "placeholder", "message", "subtitle", "hint",
  "empty", "emptyTitle", "emptyBody", "submit", "description", "error",
]);
const SETTERS = /^set(Error|Message|Notice|Status|Problem|Info)$/;

/** Natural-language text, not an identifier, URL, path or code. */
function isText(s) {
  const v = s.trim();
  if (!/[A-Za-z]{2}/.test(v)) return false;
  if (/^(https?:|\/|#|\.|[\w-]+\.[\w-]+$)/.test(v)) return false;
  if (/^[a-z][\w-]*$/.test(v)) return false; // identifiers like 'home', 'chat'
  if (/^[A-Z0-9_]+$/.test(v)) return false; // CONSTANT_CODES
  if (/^[a-z]+[A-Z]\w*$/.test(v)) return false; // camelCase
  return true;
}
const quote = (s) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n")}'`;

const todo = [];
let total = 0;
for (const file of files) {
  const src = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const edits = [];
  const rel = path.relative(process.cwd(), file).replaceAll("\\", "/");
  const line = (n) => sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
  const insideFunction = (n) => {
    for (let p = n.parent; p; p = p.parent)
      if (ts.isFunctionLike(p)) return true;
    return false;
  };
  const isTCall = (n) => n && ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "t";

  /** Wrap literal leaves of an expression (through ?:, ||, ??, parens). */
  function wrapLeaves(expr, where) {
    if (!expr) return;
    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
      if (isText(expr.text) && !isTCall(expr.parent))
        edits.push({ start: expr.getStart(), end: expr.getEnd(), text: `t(${quote(expr.text)})` });
    } else if (ts.isConditionalExpression(expr)) {
      wrapLeaves(expr.whenTrue, where);
      wrapLeaves(expr.whenFalse, where);
    } else if (ts.isParenthesizedExpression(expr)) wrapLeaves(expr.expression, where);
    else if (ts.isBinaryExpression(expr) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(expr.operatorToken.kind))
      wrapLeaves(expr.right, where);
    else if (ts.isTemplateExpression(expr) && /[A-Za-z]{3}/.test(expr.getText()))
      todo.push(`${rel}:${line(expr)} [template${where}] ${expr.getText().slice(0, 100)}`);
  }

  (function visit(node) {
    if (ts.isJsxText(node)) {
      const raw = node.getFullText();
      const trimmed = raw.trim();
      if (trimmed && isText(trimmed) && !/[{}<>]/.test(trimmed)) {
        const start = node.getFullStart() + raw.indexOf(trimmed);
        const text = trimmed.replace(/\s+/g, " ");
        edits.push({ start, end: start + trimmed.length, text: `{t(${quote(text)})}` });
      }
    } else if (ts.isJsxAttribute(node) && ATTRS.has(node.name.getText()) && node.initializer) {
      const init = node.initializer;
      if (ts.isStringLiteral(init)) {
        if (isText(init.text)) edits.push({ start: init.getStart(), end: init.getEnd(), text: `{t(${quote(init.text)})}` });
      } else if (ts.isJsxExpression(init)) wrapLeaves(init.expression, " attr");
    } else if (ts.isJsxExpression(node) && node.parent && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      wrapLeaves(node.expression, " child");
    } else if (ts.isPropertyAssignment(node) && PROPS.has(node.name.getText().replace(/['"]/g, ""))) {
      const lit = node.initializer;
      if (insideFunction(node)) wrapLeaves(lit, " prop");
      else if ((ts.isStringLiteral(lit) && isText(lit.text)))
        todo.push(`${rel}:${line(node)} [module-level] ${node.getText().slice(0, 100)}`);
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression.getText();
      if (callee === "Alert.alert" || SETTERS.test(callee))
        node.arguments.slice(0, 2).forEach((a) => wrapLeaves(a, " call"));
    } else if (ts.isNewExpression(node) && node.expression.getText() === "Error" && node.arguments?.[0]) {
      wrapLeaves(node.arguments[0], " error");
    }
    ts.forEachChild(node, visit);
  })(sf);

  if (!edits.length) continue;
  // Apply from the end; drop overlapping edits (outer one wins).
  edits.sort((a, b) => b.start - a.start || b.end - a.end);
  let out = src;
  let lastStart = Infinity;
  let count = 0;
  for (const e of edits) {
    if (e.end > lastStart) continue;
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
    lastStart = e.start;
    count++;
  }
  if (!/from '\.\/i18n'/.test(out)) {
    const imports = [...out.matchAll(/^import[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm)];
    const at = imports.length ? imports[imports.length - 1].index + imports[imports.length - 1][0].length : 0;
    out = out.slice(0, at) + `\nimport { t } from './i18n';` + out.slice(at);
  } else if (!/import\s*\{[^}]*\bt\b[^}]*\}\s*from '\.\/i18n'/.test(out)) {
    out = out.replace(/import\s*\{([^}]*)\}\s*from '\.\/i18n'/, (m, names) => `import { t,${names}} from './i18n'`);
  }
  total += count;
  console.log(`${rel}: ${count} strings`);
  if (!dryRun) fs.writeFileSync(file, out);
}
console.log(`\n${total} strings wrapped${dryRun ? " (dry run)" : ""}.`);
if (todo.length) console.log(`\nNeeds a manual look (${todo.length}):\n` + todo.join("\n"));
