/** Between what a member types and sees and the canonical text of syntax.ts. */
export type DecimalSign = "." | ",";

const SHOWN: Record<string, string> = { "*": "×", "/": "÷", "-": "−" };
/** One character becomes one character, so cursor positions stay the same. */
export function showExpression(text: string, decimal: DecimalSign): string {
  return text.replace(/[*/.,-]/g, (char) => {
    if (decimal === "," && char === ".") return ",";
    if (decimal === "," && char === ",") return ";";
    return SHOWN[char] ?? char;
  });
}
/** The reverse, for typed text. Also one to one. */
export function readExpression(text: string, decimal: DecimalSign): string {
  return text.replace(/[,;×÷−]/g, (char) => {
    if (char === ";") return ",";
    if (char === ",") return decimal === "," ? "." : ",";
    return char === "×" ? "*" : char === "÷" ? "/" : "-";
  });
}

const LONGEST_PASTE = 2000;
/**
 * Pasted text as canonical text: "1 234,50 €" and "$1,234.50" both become
 * 1234.50. Anything else stays, so that the parser can say what is wrong.
 */
export function cleanPaste(text: string, decimal: DecimalSign): string {
  const line = text
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ")
    .replace(/[\u00a0\u2000-\u200a\u202f\u3000]/g, " ")
    .replace(/[\p{Sc}]/gu, "")
    .replace(/[\u2012-\u2015]/g, "-")
    .replace(/’/g, "'")
    .replace(/=\s*$/, "")
    .trim()
    .slice(0, LONGEST_PASTE);

  let result = "";
  let from = 0;
  for (const match of line.matchAll(/[\d.,](?:[\d.,]|[ '](?=\d{3}(?!\d)))*/g)) {
    result += readExpression(line.slice(from, match.index), decimal);
    result += readNumber(match[0], decimal, insideCall(line.slice(0, match.index)));
    from = match.index + match[0].length;
  }
  return (result + readExpression(line.slice(from), decimal)).trim();
}

/** Whether a comma here separates the values of a function, as in max(1,234). */
function insideCall(before: string): boolean {
  const open: boolean[] = [];
  for (const match of before.matchAll(/([\p{L}_][\p{L}\p{N}_]*\s*)?\(|\)/gu)) {
    if (match[0] === ")") open.pop();
    else open.push(Boolean(match[1]));
  }
  return open.at(-1) ?? false;
}

function readNumber(run: string, decimal: DecimalSign, inCall: boolean): string {
  const text = run.replace(/[ ']/g, "");
  if (inCall) return readExpression(text, decimal);
  const dots = text.split(".").length - 1;
  const commas = text.split(",").length - 1;
  if (dots && commas) {
    // Both signs: the last one is the decimal sign, if the rest is properly grouped.
    const last = text.lastIndexOf(".") > text.lastIndexOf(",") ? "." : ",";
    const group = last === "." ? "," : ".";
    const [whole, part] = [text.slice(0, text.lastIndexOf(last)), text.slice(text.lastIndexOf(last) + 1)];
    if (!whole.includes(last) && isGrouped(whole, group)) return `${whole.split(group).join("")}.${part}`;
    return text;
  }
  const sign = dots ? "." : ",";
  if (!dots && !commas) return text;
  if (isGrouped(text, sign) && (sign !== decimal || dots + commas > 1)) return text.split(sign).join("");
  return dots + commas === 1 ? text.replace(",", ".") : text;
}
const isGrouped = (text: string, group: string) => {
  const [first, ...rest] = text.split(group);
  return /^[1-9]\d{0,2}$/.test(first) && rest.length > 0 && rest.every((part) => /^\d{3}$/.test(part));
};
