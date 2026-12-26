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

/** What may stand between two names of one list. */
const JOIN = '(?:,? (?:and|&) | ?/ ?|, )';

/** A list with Svelte and another adapter, and without Solid. */
const LIST_WITHOUT_SOLID = new RegExp(`Svelte${JOIN}Angular|(?:React|Vue)${JOIN}Svelte(?!${JOIN}Solid)`);

/** What another editor supports. */
const OTHER_EDITORS = ['en.home.whyBlok.cells.reactVueSvelte'];

const textOf = (path: string): string => ALL.find(([at]) => at === path)?.[1] ?? '';

describe('framework lists in the docs text', () => {
  it('reads enough text for the check to mean something', () => {
    expect(ALL.length).toBeGreaterThan(1000);
  });

  it('names Svelte wherever React, Vue and Angular are listed', () => {
    expect(ALL.filter(([, text]) => LIST_WITHOUT_SVELTE.test(text)).map(([path]) => path)).toEqual([]);
  });

  it('names Solid wherever Svelte is listed with another adapter', () => {
    const missing = ALL.filter(([path, text]) => !OTHER_EDITORS.includes(path) && LIST_WITHOUT_SOLID.test(text));

    expect(missing.map(([path]) => path)).toEqual([]);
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

  it('shows the Svelte and the Solid spelling in the examples that show every framework', () => {
    const exampleOf = (id: string): string =>
      strings(API_SECTIONS.find((section) => section.id === id), id)
        .filter(([path]) => path.endsWith('example'))
        .map(([, text]) => text)
        .join('\n');

    expect(exampleOf('blok-editor')).toContain("import { provideBlok } from '@bloklabs/svelte'");
    expect(exampleOf('blok-editor')).toContain("import { BlokProvider } from '@bloklabs/solid'");
    expect(exampleOf('use-blok-ready')).toContain('within: () => list');
    expect(exampleOf('use-blok-ready')).toContain('within: () => listElement');
  });
});

describe('what the reference says about Solid', () => {
  it('names createBlok next to useBlok', () => {
    expect(textOf('en.api.blokEditor.methods.useBlok.description')).toContain('createBlok(() => config, () => recreateKey)');
  });

  it('says which editor a save came from', () => {
    expect(textOf('en.api.blokEditor.table.onSave.description')).toContain('`{ recreateKey }`');
  });

  it('tells the reader to hold a large document in a signal', () => {
    expect(textOf('en.api.blokEditor.table.data.description')).toMatch(/In Solid, hold a large document in a signal/);
  });

  it('warns against an inline recreateKey', () => {
    expect(textOf('en.api.blokEditor.table.deps / recreateKey.description')).toMatch(/In Solid[^\n]*never an inline object or array/);
  });

  it('tells the reader where to read the editor accessor', () => {
    expect(textOf('en.frameworkToggle.editorAccess.solid')).toMatch(/event handler or an effect/);
  });

  it('names the entry for Solid 1.9', () => {
    expect(textOf('en.api.blokEditor.description')).toContain('@bloklabs/solid/solid1');
  });
});
