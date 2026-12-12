/**
 * Reads the TypeScript source of the app for the guard tests: the files of a
 * folder, the names that a file declares, the files that it imports, and its
 * long texts. It uses the TypeScript parser, so a comment is never a text.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const SRC = path.join(ROOT, "src");

/** Every .ts file under the folder. */
export function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsFiles(full));
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out.sort();
}

export const relative = (file: string) => path.relative(ROOT, file).split(path.sep).join("/");

function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
}

const isExported = (node: ts.Node) =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

/** The names that the file declares at the top level, with `exported` true for an export. */
export function topLevelNames(file: string): Array<{ name: string; exported: boolean; kind: string }> {
  const names: Array<{ name: string; exported: boolean; kind: string }> = [];
  for (const node of parse(file).statements) {
    const exported = isExported(node);
    if (ts.isVariableStatement(node)) {
      for (const d of node.declarationList.declarations) {
        if (ts.isIdentifier(d.name)) names.push({ name: d.name.text, exported, kind: "variable" });
      }
    } else if (ts.isFunctionDeclaration(node) && node.name) {
      const isAsync = (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
      names.push({ name: node.name.text, exported, kind: isAsync ? "async function" : "function" });
    } else if (ts.isInterfaceDeclaration(node)) {
      names.push({ name: node.name.text, exported, kind: "type" });
    } else if (ts.isTypeAliasDeclaration(node)) {
      names.push({ name: node.name.text, exported, kind: "type" });
    } else if ((ts.isClassDeclaration(node) || ts.isEnumDeclaration(node)) && node.name) {
      names.push({ name: node.name.text, exported, kind: "class" });
    }
  }
  return names;
}

/**
 * What the file imports: the absolute .ts path of a relative import, or the
 * package name of any other import.
 */
export function importsOf(file: string): string[] {
  const specifiers: string[] = [];
  const visit = (node: ts.Node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(file));
  return specifiers.map((s) => (s.startsWith(".") ? path.resolve(path.dirname(file), s).replace(/\.js$/, ".ts") : s));
}

/** Each text of at least `min` characters in the file: its line and its start. */
export function longTexts(file: string, min: number): Array<{ line: number; start: string }> {
  const source = parse(file);
  const found: Array<{ line: number; start: string }> = [];
  const visit = (node: ts.Node) => {
    let text: string | null = null;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text;
    else if (ts.isTemplateExpression(node)) text = node.head.text + node.templateSpans.map((s) => s.literal.text).join("");
    if (text !== null && text.length >= min) {
      found.push({ line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, start: text.slice(0, 60) });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
