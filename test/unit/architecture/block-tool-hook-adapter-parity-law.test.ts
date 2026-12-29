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
  ['packages/solid/src/createSolidBlock.ts', 'packages/solid/src/block-types.ts'],
  ['packages/angular/src/createAngularBlock.ts', 'packages/angular/src/createAngularBlock.ts'],
];

const PUBLISHED_SPECS = [
  'packages/react/types/index.d.ts',
  'packages/vue/types/index.d.ts',
  'packages/svelte/types/index.d.ts',
  'packages/solid/types/common.d.ts',
];

/**
 * Hooks whose presence core reads (a tool with `merge` is mergeable, one with
 * `onPaste` gets pasted tags). A factory adds one to the class only when the
 * spec has it, and calls it with a tool context before core's arguments.
 */
const OPTIONAL_HOOKS = ['onPaste', 'merge', 'validate', 'renderSettings', 'getContentOffset', 'onNavigationEscape', 'pageHeaderActions', 'confirmDelete', 'contentBlockIds', 'isLocked'];

const INLINE_STATICS = ['describe', 'allowCaretShortcut', 'replacesToolbar', 'tetheredMenu', 'nativeCaretShortcut', 'hydrate'];

/** One line per adapter that offers the optional hooks. Angular's published types are built from its source. */
/** `factoryTypes` and `inlineTypes`: where the spec types are, when they are not in the factory file. */
const OPTIONAL_HOOK_ADAPTERS: Array<{ factory: string; factoryTypes?: string; inlineFactory: string; inlineTypes?: string; spec: string; inlineSpec: string }> = [
  { factory: 'packages/react/src/createReactBlock.tsx', inlineFactory: 'packages/react/src/createReactInlineTool.tsx', spec: 'packages/react/types/index.d.ts', inlineSpec: 'packages/react/types/index.d.ts' },
  { factory: 'packages/vue/src/createVueBlock.ts', inlineFactory: 'packages/vue/src/createVueInlineTool.ts', spec: 'packages/vue/types/index.d.ts', inlineSpec: 'packages/vue/types/index.d.ts' },
  { factory: 'packages/svelte/src/createSvelteBlock.ts', factoryTypes: 'packages/svelte/src/block-types.ts', inlineFactory: 'packages/svelte/src/createSvelteInlineTool.ts', inlineTypes: 'packages/svelte/src/inline-tool.ts', spec: 'packages/svelte/types/index.d.ts', inlineSpec: 'packages/svelte/types/index.d.ts' },
  { factory: 'packages/solid/src/createSolidBlock.ts', factoryTypes: 'packages/solid/src/block-types.ts', inlineFactory: 'packages/solid/src/createSolidInlineTool.ts', inlineTypes: 'packages/solid/src/inline-tool.ts', spec: 'packages/solid/types/common.d.ts', inlineSpec: 'packages/solid/types/common.d.ts' },
  { factory: 'packages/angular/src/createAngularBlock.ts', inlineFactory: 'packages/angular/src/createAngularInlineTool.ts', spec: 'packages/angular/src/createAngularBlock.ts', inlineSpec: 'packages/angular/src/createAngularInlineTool.ts' },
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

  it.each(FACTORIES)('%s marks isReadOnly when the spec has none, so core does not list the block', (path) => {
    expect(read(path)).toMatch(/if \(spec\.isReadOnly === undefined\) \{\n\s+Reflect\.set\(\w+\.prototype\.isReadOnly, Symbol\.for\('blok\.never-read-only'\), true\);/);
    expect(read('src/components/block/index.ts')).toContain("Symbol.for('blok.never-read-only')");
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

describe('optional BlockTool hooks', () => {
  it.each(OPTIONAL_HOOKS)('core declares %s on BlockTool', (hook) => {
    expect(read('types/tools/block-tool.d.ts')).toMatch(new RegExp(`\\n\\s+${hook}\\?\\(`));
  });

  it.each(OPTIONAL_HOOK_ADAPTERS.flatMap(({ factory, factoryTypes, spec }) => OPTIONAL_HOOKS.map((hook) => ({ factory, factoryTypes, spec, hook }))))('$factory forwards and $spec publishes $hook', ({ factory, factoryTypes, spec, hook }) => {
    const inSpec = new RegExp(`\\n\\s+${hook}\\?: \\(\\s*context: `);
    const source = read(factory) + (factoryTypes === undefined ? '' : read(factoryTypes));

    expect(source, `${factory} has no ${hook}(context, ...) in its spec`).toMatch(inSpec);
    expect(source.replace(inSpec, ''), `${factory} never installs ${hook}`).toMatch(new RegExp(`\\b${hook}\\b`));
    expect(source, `${factory} always has ${hook}, so core thinks every block supports it`).not.toMatch(new RegExp(`public ${hook}\\(`));
    expect(read(spec), `${spec} does not publish ${hook}`).toMatch(inSpec);
  });

  it.each(OPTIONAL_HOOK_ADAPTERS)('$factory passes the move event and the replay source on', ({ factory, factoryTypes = factory, spec }) => {
    expect(read(factory)).toMatch(/spec\.onMoved\?\.\(this\.blockApi, event\)/);
    [factoryTypes, spec].forEach((path) => {
      expect(read(path), path).toMatch(/\n\s+onMoved\?: \(block: BlockAPI, event: MoveEvent\) => void/);
      expect(read(path), path).toMatch(/\n\s+replaySource\?: /);
    });
  });

  it.each(OPTIONAL_HOOK_ADAPTERS.flatMap(({ inlineFactory, inlineTypes = inlineFactory, inlineSpec }) => INLINE_STATICS.map((name) => [inlineTypes, inlineSpec, name])))('%s and %s offer the inline static %s', (inlineFactory, spec, name) => {
    expect(read('types/tools/inline-tool.d.ts')).toMatch(new RegExp(`\\n\\s+${name}\\?[:(]`));
    [inlineFactory, spec].forEach((path) => {
      expect(read(path), path).toMatch(new RegExp(`InlineToolStatics = [^;]*'${name}'`));
    });
  });
});
