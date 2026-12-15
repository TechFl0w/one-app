import ts from "typescript";
import fs from "node:fs";
import path from "node:path";
import { KIT_DTS } from "./kitTypes";
import { SERVER_KIT_DTS } from "./serverKitTypes";
import { MAX_COMPONENT_COMPILED, MAX_COMPONENT_SOURCE } from "@/schema/blueprint";

/**
 * Compiles a generated component (server only): type-check against the kit, then TSX → CommonJS.
 * Errors come back as short lines the AI can act on.
 */
export type CompileResult = { ok: true; compiled: string; /** Library parts it imports (website components). */ uses?: string[] } | { ok: false; errors: string[] };

/** The website's library parts a component may import (docs/generated-code.md › Website library). */
export type LibraryEntry = { name: string; description?: string };
export const SITE_LIBRARY = "@site/library";

type Kind = "component" | "function";
const KINDS: Record<Kind, { imports: Set<string>; dts: string; file: string; hint: string }> = {
  component: { imports: new Set(["react", "@one/kit"]), dts: KIT_DTS, file: "/component.tsx", hint: 'only "react" and "@one/kit" can be imported' },
  function: { imports: new Set(["@one/server"]), dts: SERVER_KIT_DTS, file: "/function.ts", hint: 'only "@one/server" can be imported (fetch is built in)' },
};
const KIT = "/kit.d.ts";

const options: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2020,
  module: ts.ModuleKind.CommonJS,
  jsx: ts.JsxEmit.ReactJSX,
  strict: true,
  noEmit: true,
  esModuleInterop: true,
  skipLibCheck: true,
  lib: ["lib.es2022.d.ts", "lib.dom.d.ts"],
  types: [],
};

// Standard library typings are read once per server instance.
const libCache = new Map<string, ts.SourceFile>();
function libFile(name: string): ts.SourceFile | undefined {
  if (libCache.has(name)) return libCache.get(name);
  // Ask TypeScript where its own typings are (bundlers rewrite require.resolve).
  const dir = path.dirname(ts.getDefaultLibFilePath(options));
  const p = path.join(dir, name);
  if (!fs.existsSync(p)) return undefined;
  const sf = ts.createSourceFile(name, fs.readFileSync(p, "utf8"), ts.ScriptTarget.ES2022, true);
  libCache.set(name, sf);
  return sf;
}
const kitSources = new Map<Kind, ts.SourceFile>();

export function checkImports(source: string, kind: Kind = "component", library = false): string[] {
  const { file: FILE, hint: kindHint } = KINDS[kind];
  const ALLOWED_IMPORTS = library ? new Set([...KINDS[kind].imports, SITE_LIBRARY]) : KINDS[kind].imports;
  const hint = library ? 'only "react", "@one/kit" and "@site/library" can be imported' : kindHint;
  const sf = ts.createSourceFile(FILE, source, ts.ScriptTarget.ES2022, true, kind === "component" ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const errors: string[] = [];
  let hasDefault = false;
  sf.forEachChild((n) => {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && !ALLOWED_IMPORTS.has(n.moduleSpecifier.text)) {
      errors.push(`Line ${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}: ${hint} (not "${n.moduleSpecifier.text}")`);
    }
    if (ts.isExportAssignment(n)) hasDefault = true;
    if ((ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n)) && n.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) hasDefault = true;
  });
  if (!hasDefault) errors.push(kind === "component" ? "The component must be the default export: export default function MyComponent() { … }" : "The function must be the default export: export default async function run(ctx: RunContext) { … }");
  return errors;
}

/** Names a source imports from "@site/library" (import { A, B as C } from "@site/library"). */
export function libraryImports(source: string): string[] {
  const sf = ts.createSourceFile("/x.tsx", source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const names = new Set<string>();
  sf.forEachChild((n) => {
    if (!ts.isImportDeclaration(n) || !ts.isStringLiteral(n.moduleSpecifier) || n.moduleSpecifier.text !== SITE_LIBRARY) return;
    const b = n.importClause?.namedBindings;
    if (b && ts.isNamedImports(b)) for (const e of b.elements) names.add((e.propertyName ?? e.name).text);
  });
  return [...names];
}

/** Types for "@site/library": each part is a component taking any props. */
export function libraryDts(parts: LibraryEntry[]): string {
  const safe = (t: string) => t.replace(/\*\//g, "* /").replace(/[\r\n]+/g, " ");
  return `declare module "${SITE_LIBRARY}" {
  import type { ReactNode } from "react";
  type PartProps = { children?: ReactNode; [prop: string]: any };
${parts.map((p) => `${p.description ? `  /** ${safe(p.description)} */\n` : ""}  export const ${p.name}: (props: PartProps) => any;`).join("\n")}
}
`;
}

/** `library`: website components may import these parts from "@site/library" (none: the import isn't allowed). */
export const compileComponent = (source: string, library?: LibraryEntry[]) => compileModule(source, "component", library?.length ? library : undefined);
export const compileFunction = (source: string) => compileModule(source, "function");

const LIB = "/library.d.ts";

function compileModule(source: string, kind: Kind, library?: LibraryEntry[]): CompileResult {
  const { file: FILE, dts } = KINDS[kind];
  if (source.length > MAX_COMPONENT_SOURCE) return { ok: false, errors: [`Too long (${source.length} chars, max ${MAX_COMPONENT_SOURCE}). Split it up.`] };
  const importErrors = checkImports(source, kind, !!library);
  if (importErrors.length) {
    if (!library && kind === "component" && libraryImports(source).length) return { ok: false, errors: ['The website library is empty: there\'s nothing to import from "@site/library" yet. Write the part first and add it to the library.'] };
    return { ok: false, errors: importErrors };
  }
  const uses = library ? libraryImports(source) : [];
  const unknown = uses.filter((n) => !library!.some((p) => p.name === n));
  if (unknown.length) return { ok: false, errors: [`Not in the library: ${unknown.join(", ")}. The library has ${library!.map((p) => p.name).join(", ")}.`] };

  if (!kitSources.has(kind)) kitSources.set(kind, ts.createSourceFile(KIT, dts, ts.ScriptTarget.ES2022, true));
  const kitSource = kitSources.get(kind);
  const libSource = library ? ts.createSourceFile(LIB, libraryDts(library), ts.ScriptTarget.ES2022, true) : undefined;
  const component = ts.createSourceFile(FILE, source, ts.ScriptTarget.ES2022, true, kind === "component" ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const host: ts.CompilerHost = {
    getSourceFile: (name) => (name === FILE ? component : name === KIT ? kitSource : name === LIB ? libSource : libFile(path.basename(name))),
    getDefaultLibFileName: () => "lib.d.ts",
    writeFile: () => {},
    getCurrentDirectory: () => "/",
    getCanonicalFileName: (f) => f,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    fileExists: (f) => f === FILE || f === KIT || (f === LIB && !!libSource) || !!libFile(path.basename(f)),
    readFile: () => undefined,
    // "react" and "@one/kit" are ambient modules declared in kit.d.ts.
    resolveModuleNames: (names) => names.map(() => undefined),
  };
  const program = ts.createProgram(libSource ? [FILE, KIT, LIB] : [FILE, KIT], options, host);
  const diagnostics = [...program.getSyntacticDiagnostics(component), ...program.getSemanticDiagnostics(component)];
  if (diagnostics.length) {
    return {
      ok: false,
      errors: diagnostics.slice(0, 12).map((d) => {
        const pos = d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start) : null;
        return `${pos ? `Line ${pos.line + 1}: ` : ""}${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`;
      }),
    };
  }

  const out = ts.transpileModule(source, { compilerOptions: { ...options, noEmit: false, sourceMap: false, removeComments: true }, fileName: FILE });
  const compiled = out.outputText;
  if (compiled.length > MAX_COMPONENT_COMPILED) return { ok: false, errors: [`Compiled code is too big (${compiled.length} chars). Split it up.`] };
  return { ok: true, compiled, ...(uses.length ? { uses } : {}) };
}
