import { describe, expect, it } from 'vitest';
import { API_SECTIONS } from '../components/api/api-data';
import { TOOL_SECTIONS } from '../components/tools/tools-data';
import en from './en.json';

/** Every string in a value, with the path to it. */
const strings = (node: unknown, path: string): [string, string][] => {
  if (typeof node === 'string') {
    return [[path, node]];
  }

  if (node === null || typeof node !== 'object') {
    return [];
  }

  return Object.entries(node).flatMap(([key, value]) => strings(value, `${path}.${key}`));
};

const ALL = [
  ...strings(en, 'en'),
  ...strings(API_SECTIONS, 'api-data'),
  ...strings(TOOL_SECTIONS, 'tools-data'),
];

/** "React, Vue and Angular", "React/Vue/Angular", "React / Vue / Angular". */
const LIST_WITHOUT_SVELTE = /React(?:,| ?\/) ?Vue(?:,? (?:and|&) | ?\/ ?)Angular/;

const textOf = (path: string): string => ALL.find(([at]) => at === path)?.[1] ?? '';

describe('framework lists in the docs text', () => {
  it('reads enough text for the check to mean something', () => {
    expect(ALL.length).toBeGreaterThan(1000);
  });

  it('names Svelte wherever React, Vue and Angular are listed', () => {
    expect(ALL.filter(([, text]) => LIST_WITHOUT_SVELTE.test(text)).map(([path]) => path)).toEqual([]);
  });
});

describe('what the reference says about Svelte', () => {
  it('says that bind:data always arms saving, and that useBlok does not', () => {
    const text = textOf('en.api.blokEditor.table.onSave.description');

    expect(text).toContain('`bind:data`');
    expect(text).toMatch(/Svelte[^\n]*always/);
    expect(text).toContain('`useBlok`');
  });

  it('tells the reader to hold the document in $state.raw', () => {
    expect(textOf('en.api.blokEditor.table.data.description')).toContain('`$state.raw`');
  });

  it('shows the Svelte spelling in the examples that show every framework', () => {
    const exampleOf = (id: string): string =>
      strings(API_SECTIONS.find((section) => section.id === id), id)
        .filter(([path]) => path.endsWith('example'))
        .map(([, text]) => text)
        .join('\n');

    expect(exampleOf('blok-editor')).toContain("import { provideBlok } from '@bloklabs/svelte'");
    expect(exampleOf('use-blok-ready')).toContain('within: () => list');
  });
});
