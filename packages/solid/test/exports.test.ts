import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as entry from '../src/index';

const read = (file: string): string => readFileSync(resolve(import.meta.dirname, '../types', file), 'utf8');
const common = read('common.d.ts');
const [solid2, solid1] = [read('index.d.ts'), read('solid1.d.ts')];

describe('the package entry', () => {
  it('exports every public name', () => {
    expect(Object.keys(entry).sort()).toEqual([
      'BLOK_CONFIG_KEYS',
      'BlokContent',
      'BlokEditor',
      'BlokProvider',
      'BlokTitle',
      'BlokView',
      'BlokViewContent',
      'Breadcrumbs',
      'createBlok',
      'createSolidBlock',
      'createSolidInlineTool',
      'getDirection',
      'normalizeLocale',
      'useBlocks',
      'useBlokDefaults',
      'useBlokInstance',
      'useBlokReady',
      'useInlineTool',
    ]);
  });

  it('declares each of them in the published types', () => {
    for (const name of Object.keys(entry)) {
      expect(solid2 + common, name).toMatch(new RegExp(`export (?:declare \\w+ ${name}\\b|\\{[^}]*\\b${name}\\b)`));
    }
  });

  it('has the same types for both majors, but for where JSX comes from', () => {
    expect(solid2).toContain("import type { JSX } from '@solidjs/web';");
    expect(solid1).toBe(solid2.replace("import type { JSX } from '@solidjs/web';", "import type { JSX } from 'solid-js';"));
  });

  it('never points the published types at repo source', () => {
    expect(solid2 + common).not.toMatch(/from '(@\/|\.\.\/)/);
  });

  it('names every live key in the CreateBlokConfig docs', () => {
    const doc = common.slice(0, common.indexOf('export interface CreateBlokConfig')).split('/**').at(-1) ?? '';

    for (const key of ['readOnly', 'hideToolbar', 'toolbarPosition', 'theme', 'contrast', 'width', 'placeholder', 'style.tokens', 'i18n', 'inlineToolbar', 'autofocus', 'data', 'tools']) {
      expect(doc, key).toContain(`\`${key}`);
    }
  });
});
