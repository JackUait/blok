import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as entry from '../src/index.js';

const root = import.meta.dirname;
const types = readFileSync(resolve(root, '../types/index.d.ts'), 'utf8');

describe('the package entry', () => {
  it('exports every public name', () => {
    expect(Object.keys(entry).sort()).toEqual([
      'BlokContent',
      'BlokEditor',
      'BlokTitle',
      'BlokView',
      'Breadcrumbs',
      'USE_BLOK_CONFIG_KEYS',
      'createSvelteBlock',
      'createSvelteInlineTool',
      'getDirection',
      'normalizeLocale',
      'provideBlok',
      'useBlocks',
      'useBlok',
      'useBlokDefaults',
      'useBlokInstance',
      'useBlokReady',
      'useInlineTool',
    ]);
  });

  it('declares each of them in the published types', () => {
    for (const name of Object.keys(entry)) {
      expect(types, name).toMatch(new RegExp(`\\b${name}\\b`));
    }
  });

  it('never points the published types at repo source', () => {
    expect(types).not.toMatch(/from '(@\/|\.\.\/)/);
  });

  it('names every live key in the UseBlokConfig docs', () => {
    const doc = types.slice(0, types.indexOf('export interface UseBlokConfig')).split('/**').at(-1) ?? '';

    for (const key of ['readOnly', 'hideToolbar', 'toolbarPosition', 'theme', 'contrast', 'width', 'placeholder', 'tokens', 'i18n', 'inlineToolbar', 'autofocus', 'data', 'tools']) {
      expect(doc, key).toContain(`\`${key}`);
    }
  });

  // Svelte before 5.31 takes `$state` as a class field only.
  it('is compiled with class fields kept in place', () => {
    const { config } = ts.readConfigFile(resolve(root, '../tsconfig.json'), (file) => ts.sys.readFile(file)) as {
      config: { compilerOptions: Record<string, unknown> };
    };
    const { options } = ts.convertCompilerOptionsFromJson(config.compilerOptions, root);
    const { outputText } = ts.transpileModule('class A { b = $state.raw(1); }', { compilerOptions: options });

    expect(outputText).not.toContain('this.b');
  });
});
