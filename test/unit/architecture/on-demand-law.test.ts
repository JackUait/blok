/**
 * Code that loads on demand goes through one loader, src/components/utils/on-demand.ts.
 * It shares one download and tries again after a failure.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '../../../src');
/** `pending ??= import(...)`, also when the import sits in a Promise.all. */
const OWN_LOADER = /\?\?=\s*(?:Promise\.all\(\[\s*)?import\(/;

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);

  return entry.isDirectory() ? sources(path) : [path].filter((file) => file.endsWith('.ts'));
});

/** Imported both ways today. Take a file off when it is not; never add one. */
const BOTH_WAYS = [
  'agent/guidance.ts',
  'agent/render-tools.ts',
  'blok.ts',
  'components/i18n/locales/english-full.ts',
  'markdown/index.ts',
  'tools/callout/emoji-landing.ts',
  'tools/callout/emoji-picker/index.ts',
  'tools/code/highlight/grammars/markup-templating.ts',
  'tools/code/highlight/grammars/markup.ts',
  'tools/code/mermaid-loader.ts',
  'tools/database/database-csv.ts',
  'tools/file/zip-parts.ts',
];
const STATIC = /^(?:import|export)\s+(?!type\b)([^;]*?)\s+from\s+'(\.[^']+)'/gm;
const DYNAMIC = /(?<!typeof )\bimport\('(\.[^']+)'\)/g;

const withoutComments = (code: string): string => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const onlyTypes = (names: string): boolean =>
  /^\{[\s\S]*\}$/.test(names) && names.slice(1, -1).split(',').map((name) => name.trim()).filter((name) => name !== '').every((name) => name.startsWith('type '));

const staticImports = (code: string): string[] =>
  [...withoutComments(code).matchAll(STATIC)].filter(([, names]) => !onlyTypes(names)).map(([, , path]) => path);
const dynamicImports = (code: string): string[] => [...withoutComments(code).matchAll(DYNAMIC)].map(([, path]) => path);

const target = (from: string, path: string): string | undefined => {
  const base = resolve(dirname(from), path);

  return [`${base}.ts`, join(base, 'index.ts'), base].find((file) => existsSync(file) && statSync(file).isFile());
};

describe('on-demand law', () => {
  it('recognizes a loader written by hand', () => {
    expect(OWN_LOADER.test('state.pending ??= import("./x")')).toBe(true);
    expect(OWN_LOADER.test('state.pending ??= Promise.all([\n  import("./x"),')).toBe(true);
  });

  it('no file keeps its own download state', () => {
    const own = sources(SRC).filter((file) => OWN_LOADER.test(readFileSync(file, 'utf8'))).map((file) => relative(SRC, file));

    expect(own).toEqual([]);
  });

  it('tells a static import from a dynamic one and from a type', () => {
    const code = "import { a, type B } from './a';\nimport type { C } from './c';\nimport { type D } from './d';\nconst e = (): Promise<typeof import('./f')> => import('./e');";

    expect(staticImports(code)).toEqual(['./a']);
    expect(dynamicImports(code)).toEqual(['./e']);
  });

  // The bundler gives such a file a chunk of its own, so each start downloads one more file, and nothing is on demand.
  it('no file is imported both at the start and on demand', () => {
    const files = sources(SRC).filter((file) => !/\/(?:playground|stories)\//.test(file)).map((file) => ({ file, code: readFileSync(file, 'utf8') }));
    const reached = (imports: (code: string) => string[]): Set<string | undefined> =>
      new Set(files.flatMap(({ file, code }) => imports(code).map((path) => target(file, path))));
    const atStart = reached(staticImports);
    const both = [...reached(dynamicImports)].filter((file): file is string => file !== undefined && atStart.has(file)).map((file) => relative(SRC, file));

    expect(both.sort()).toEqual(BOTH_WAYS);
  });
});
