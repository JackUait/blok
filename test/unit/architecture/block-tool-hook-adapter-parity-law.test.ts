/**
 * Adapter parity law for the optional BlockTool instance hooks core asks.
 *
 * A framework block is a generated class, so a hook core asks on the tool
 * instance (`isReadOnly`, `isDataReadOnly`, ...) reaches it only if the factory
 * forwards it to the spec. Nothing else ties the adapters to core's contract:
 * a hook added to `types/tools/block-tool.d.ts` and forwarded by one adapter
 * silently does nothing in the others. Add a new core hook here when you
 * forward it.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(__dirname, '..', '..', '..');
const read = (relative: string): string => readFileSync(join(REPO_ROOT, relative), 'utf-8');

const HOOKS = ['isReadOnly', 'isDataReadOnly', 'onNavigationEnter', 'onNavigationActivate', 'onNavigationFullScreen', 'onNavigationStep', 'getToolbarAnchorElement'];

/** The generated class, and the file that types its spec. */
const FACTORIES: [factory: string, spec: string][] = [
  ['packages/react/src/createReactBlock.tsx', 'packages/react/src/createReactBlock.tsx'],
  ['packages/vue/src/createVueBlock.ts', 'packages/vue/src/createVueBlock.ts'],
  ['packages/svelte/src/createSvelteBlock.ts', 'packages/svelte/src/block-types.ts'],
  ['packages/angular/src/createAngularBlock.ts', 'packages/angular/src/createAngularBlock.ts'],
];

const PUBLISHED_SPECS = [
  'packages/react/types/index.d.ts',
  'packages/vue/types/index.d.ts',
  'packages/svelte/types/index.d.ts',
];

describe('core BlockTool hooks reach every framework adapter', () => {
  it.each(HOOKS)('core declares %s on BlockTool', (hook) => {
    expect(read('types/tools/block-tool.d.ts')).toMatch(new RegExp(`\\n\\s+${hook}\\?\\(`));
  });

  it.each(FACTORIES.flatMap(([path, spec]) => HOOKS.map((hook) => [path, hook, spec])))('%s forwards %s', (path, hook, spec) => {
    const source = read(path);

    expect(source, `${path} has no ${hook} method on the generated class`).toMatch(new RegExp(`public ${hook}\\(`));
    expect(read(spec), `${spec} has no ${hook} in the spec`).toMatch(new RegExp(`\\n\\s+${hook}\\?: \\(`));
  });

  it.each(PUBLISHED_SPECS.flatMap((path) => HOOKS.map((hook) => [path, hook])))('%s publishes %s', (path, hook) => {
    expect(read(path), `${path} does not publish ${hook}`).toMatch(new RegExp(`\\n\\s+${hook}\\?: \\(`));
  });

  // removed() maps to the spec's onRemoved; a database block needs its { deleted } argument.
  it('core passes removed() a { deleted } argument', () => {
    expect(read('types/tools/block-tool.d.ts')).toMatch(/\n\s+removed\?\(removal\?: \{ deleted: boolean \}\)/);
  });

  it.each(FACTORIES)('%s forwards removed()\'s argument to onRemoved', (path, spec) => {
    const source = read(path);

    expect(source).toMatch(/public removed\(removal\?: \{ deleted: boolean \}\)/);
    expect(source).toMatch(/spec\.onRemoved\?\.\(this\.blockApi, removal\)/);
    expect(read(spec)).toMatch(/\n\s+onRemoved\?: \(block: BlockAPI, removal\?: \{ deleted: boolean \}\) => void/);
  });

  it.each(PUBLISHED_SPECS)('%s publishes onRemoved with the removal argument', (path) => {
    expect(read(path)).toMatch(/\n\s+onRemoved\?: \(block: BlockAPI, removal\?: \{ deleted: boolean \}\) => void/);
  });
});
