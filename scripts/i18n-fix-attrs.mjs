// Repairs codemod over-reach: removes t("...") wrappers from technical JSX
// attribute expressions (variant, size, aria-current, role, ...) and removes
// now-unused useT hooks/imports.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = process.cwd();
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

let changed = 0;
for (const file of walk(path.join(root, "src"))) {
  const original = fs.readFileSync(file, "utf8");
  if (!/^\s*["']use client["']/.test(original)) continue;
  const sf = ts.createSourceFile(
    file,
    original,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const edits = [];
  let unwrapped = 0;

  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "t" &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      // Find enclosing JSX attribute.
      let cur = node.parent;
      let attr = null;
      while (cur && !ts.isJsxAttribute(cur)) {
        if (ts.isJsxExpression(cur)) {
          // ok
        }
        cur = cur.parent;
      }
      if (cur && ts.isJsxAttribute(cur)) {
        const name = cur.name.getText(sf);
        if (!TRANSLATE_ATTRS.has(name)) {
          edits.push({
            start: node.getStart(sf),
            end: node.getEnd(),
            text: JSON.stringify(node.arguments[0].text),
          });
          unwrapped++;
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  let next = applyEdits(original, edits);

  // Remove unused hooks/imports when no t(...) calls remain.
  const hasTCall = /\bt\(/.test(next.replace(/const t = useT\(\);/g, ""));
  if (!hasTCall && /import \{ useT \} from "\@\/lib\/i18n\/client";/.test(next)) {
    // Remove injected import line and all injected hook declarations.
    next = next.replace(
      /\r?\nimport \{ useT \} from "@\/lib\/i18n\/client";/,
      "",
    );
    next = next.replace(/\r?\n  const t = useT\(\);/g, "");
  }

  if (next !== original) {
    fs.writeFileSync(file, next);
    changed++;
    console.log(`${path.relative(root, file)}: unwrapped ${unwrapped}`);
  }
}
console.log(`Fixed ${changed} files.`);
