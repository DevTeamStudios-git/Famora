// Lists t(...) keys (including both sides of ternaries and ||/?? fallbacks)
// that are missing from src/lib/i18n/messages/en.json. Usage: node scripts/i18n-missing.mjs [dir]
import fs from "fs";
import path from "path";
import ts from "typescript";
const en=JSON.parse(fs.readFileSync("src/lib/i18n/messages/en.json","utf8"));
const missing=new Map();
function walk(d){for(const f of fs.readdirSync(d)){const p=path.join(d,f);if(fs.statSync(p).isDirectory()){if(!/generated|node_modules/.test(f))walk(p);}else if(/\.tsx?$/.test(f)&&!/\.test\./.test(f))scan(p);}}
function literals(n,out){if(!n)return;if(ts.isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n))out.push(n.text);else if(ts.isConditionalExpression(n)){literals(n.whenTrue,out);literals(n.whenFalse,out);}else if(ts.isParenthesizedExpression(n))literals(n.expression,out);else if(ts.isBinaryExpression(n)&&[ts.SyntaxKind.BarBarToken,ts.SyntaxKind.QuestionQuestionToken].includes(n.operatorToken.kind)){literals(n.left,out);literals(n.right,out);}}
function scan(p){const src=fs.readFileSync(p,"utf8");const sf=ts.createSourceFile(p,src,ts.ScriptTarget.Latest,true,p.endsWith("x")?ts.ScriptKind.TSX:ts.ScriptKind.TS);
 (function v(n){if(ts.isCallExpression(n)&&ts.isIdentifier(n.expression)&&["t","tKey"].includes(n.expression.text)&&n.arguments[0]){const out=[];literals(n.arguments[0],out);for(const s of out){const k=s.replace(/\s+/g," ").trim();if(k&&!(k in en))missing.set(k,p.replace(/\\/g,"/")+":"+(sf.getLineAndCharacterOfPosition(n.getStart()).line+1));}}ts.forEachChild(n,v);})(sf);}
walk(process.argv[2]||"src");
for(const [k,p] of missing)console.log(JSON.stringify(k),"<-",p);console.log("missing:",missing.size);
