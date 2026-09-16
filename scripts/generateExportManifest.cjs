#!/usr/bin/env node
/**
 * Generates `docs/exports.json` — a machine-readable inventory of everything this package
 * actually exports, derived from the `.d.ts` files the build already emits.
 *
 * WHY: consuming apps used to hand-copy these lists into their own docs, and the copies drifted
 * silently. One library advertised a class in its README whose implementation was commented out;
 * another app's docs named a version four minors behind what was installed. A generated manifest
 * cannot make either mistake, because it is derived from the same declarations the compiler sees.
 *
 * It uses the TypeScript compiler API rather than regex because every entry point here is a
 * barrel of `export * from './x'` — the re-export chain has to be resolved, not pattern-matched.
 *
 * Each entry carries `name`, `kind` and `typeOnly`, plus what the symbol's own JSDoc already
 * says: a one-line `summary`, an optional `useWhen` (`@useWhen ...`), a `status` of `stable` or
 * `deprecated` (`@deprecated`), and `replacedBy` where a replacement is named. That makes the
 * manifest usable as context for choosing an export, without a second place to keep in step.
 *
 * Run via `npm run build`. The output is committed and shipped in `files`, so consumers get an
 * accurate manifest of the exact version they installed.
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

/** Resolves each public subpath to the `.d.ts` that declares it. */
const entryPoints = () => {
  const found = [];
  if (pkg.exports) {
    Object.entries(pkg.exports).forEach(([subpath, value]) => {
      const types =
        typeof value === 'string'
          ? null
          : value.types ?? value.import?.types ?? value.require?.types ?? value.default?.types;
      if (types) found.push([subpath, types]);
    });
  }
  if (!found.length && pkg.types) found.push(['.', pkg.types]);
  return found.filter(([, rel]) => fs.existsSync(path.join(root, rel)));
};

const KIND_OF = [
  [ts.SymbolFlags.Class, 'class'],
  [ts.SymbolFlags.Enum, 'enum'],
  [ts.SymbolFlags.Function, 'function'],
  [ts.SymbolFlags.Interface, 'interface'],
  [ts.SymbolFlags.TypeAlias, 'type'],
  [ts.SymbolFlags.Variable, 'const'],
];

const kindOf = (symbol) => {
  const match = KIND_OF.find(([flag]) => symbol.flags & flag);
  return match ? match[1] : 'unknown';
};

/**
 * A symbol whose declarations are all type-only never exists at runtime. Recording this is the
 * point: it is the difference between `import { X }` compiling and `new X()` blowing up.
 */
const isTypeOnly = (kind) => kind === 'interface' || kind === 'type';

/**
 * The first sentence of a doc comment, collapsed to one line.
 *
 * One line is the whole point: the manifest is read as context by people and agents deciding
 * which export to reach for, and a full paragraph per symbol turns a 31-entry file into
 * something nobody reads to the end.
 */
const firstSentence = (text) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (!flat) return undefined;

  const end = flat.search(/\.(\s|$)/);
  return end === -1 ? flat : flat.slice(0, end + 1);
};

const findTag = (symbol, checker, name) =>
  symbol.getJsDocTags(checker).find((tag) => tag.name === name);

const tagText = (symbol, checker, name) => {
  const tag = findTag(symbol, checker, name);
  if (!tag) return undefined;

  const text = ts.displayPartsToString(tag.text ?? []).trim();
  return text === '' ? undefined : text;
};

/**
 * What replaces a deprecated symbol. An explicit `@replacedBy X` wins; otherwise it is read out
 * of the conventional `@deprecated Use X instead` phrasing, so existing comments need no edit.
 */
const replacementFor = (symbol, checker) => {
  const explicit = tagText(symbol, checker, 'replacedBy');
  if (explicit) return explicit;

  const deprecated = tagText(symbol, checker, 'deprecated');
  if (!deprecated) return undefined;

  const match = deprecated.match(/use\s+`?([A-Za-z_$][\w$.]*)`?/i);
  return match ? match[1] : undefined;
};

/**
 * The agent-facing half of an entry: what the symbol is, when to reach for it, and whether it is
 * on the way out. Everything is derived from JSDoc already in the source, so it cannot drift.
 */
const documentationOf = (symbol, checker) => {
  const summary = firstSentence(ts.displayPartsToString(symbol.getDocumentationComment(checker)));
  const useWhen = tagText(symbol, checker, 'useWhen');
  const replacedBy = replacementFor(symbol, checker);
  const status = findTag(symbol, checker, 'deprecated') ? 'deprecated' : 'stable';

  return {
    ...(summary ? { summary } : {}),
    ...(useWhen ? { useWhen } : {}),
    status,
    ...(replacedBy ? { replacedBy } : {}),
  };
};

const collect = (entries) => {
  const program = ts.createProgram(
    entries.map(([, rel]) => path.join(root, rel)),
    { declaration: true, emitDeclarationOnly: true, noEmit: true, skipLibCheck: true }
  );
  const checker = program.getTypeChecker();

  return entries.reduce((acc, [subpath, rel]) => {
    const source = program.getSourceFile(path.join(root, rel));
    if (!source) return acc;

    const moduleSymbol = checker.getSymbolAtLocation(source);
    const exported = moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : [];

    acc[subpath] = exported
      .map((symbol) => {
        const resolved =
          symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
        const kind = kindOf(resolved);
        return {
          name: symbol.getName(),
          kind,
          typeOnly: isTypeOnly(kind),
          ...documentationOf(resolved, checker),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    return acc;
  }, {});
};

const entries = entryPoints();
if (!entries.length) {
  console.error('generateExportManifest: no .d.ts entry points found — run the build first.');
  process.exit(1);
}

const manifest = {
  name: pkg.name,
  version: pkg.version,
  generatedFrom: entries.map(([subpath, rel]) => ({ subpath, types: rel })),
  subpaths: collect(entries),
};

const outDir = path.join(root, 'docs');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'exports.json'), `${JSON.stringify(manifest, null, 2)}\n`);

const total = Object.values(manifest.subpaths).reduce((n, list) => n + list.length, 0);
console.log(
  `generateExportManifest: ${pkg.name}@${pkg.version} — ${total} exports across ${entries.length} subpath(s)`
);
