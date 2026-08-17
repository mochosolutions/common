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
        return { name: symbol.getName(), kind, typeOnly: isTypeOnly(kind) };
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
