import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { convertHtml } from '../../../../../src/cli/commands/convert-html/index';
import { convertGdocs } from '../../../../../src/cli/commands/convert-gdocs/index';
import type { OutputData } from '../../../../../types';
import { Quote } from '../../../../../src/tools';
import { boot, viewTable, type Booted } from './roundtrip-harness';

let booted: Booted | null = null;

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  booted?.editor.destroy();
  booted?.holder.remove();
  booted = null;
  vi.restoreAllMocks();
});

const CONVERTERS = [
  ['--convert-html', (html: string): OutputData => JSON.parse(convertHtml(html)) as OutputData],
  ['--convert-gdocs', (html: string): OutputData => JSON.parse(convertGdocs(`<html><body>${html}</body></html>`)) as OutputData],
] as const;

const load = async (out: OutputData): Promise<OutputData | undefined> => {
  booted = await boot(out, { dataModel: 'hierarchical', tools: { quote: Quote } });

  return booted.editor.save();
};

const GRID = [[{ texts: ['paragraph:a'] }, { texts: ['paragraph:b'] }]];

describe.each(CONVERTERS)('CLI %s: a nested table', (_name, convert) => {
  it('a table inside a list item becomes its own table after the item', async () => {
    const saved = await load(convert('<ul><li>item<table><tr><td>a</td><td>b</td></tr></table></li></ul>'));

    expect(viewTable(saved)?.grid).toEqual(GRID);
    expect(saved?.blocks.filter(b => b.parent === undefined || b.parent === null).map(b => b.type)).toEqual(['list', 'table']);
    expect(viewTable(saved)?.rootTexts).toEqual(['list:item']);
    expect(booted?.onError).not.toHaveBeenCalled();
  });

  it('a list inside a cell of a table inside a list item stays in the cell', async () => {
    const out = convert('<ul><li>item<table><tr><td><ul><li>x</li></ul></td></tr></table></li></ul>');
    const saved = await load(out);

    expect(viewTable(saved)?.grid).toEqual([[{ texts: ['list:x'] }]]);
    expect(viewTable(saved)?.rootTexts).toEqual(['list:item']);
  });

  it('a table inside a blockquote stays a table', async () => {
    const saved = await load(convert('<blockquote><table><tr><td>a</td><td>b</td></tr></table></blockquote>'));

    expect(viewTable(saved)?.grid).toEqual(GRID);
    expect(saved?.blocks.filter(b => b.parent === undefined || b.parent === null).map(b => b.type)).toEqual(['table']);
  });

  it('the quote text around a table is kept', async () => {
    const saved = await load(convert('<blockquote>said<table><tr><td>a</td><td>b</td></tr></table></blockquote>'));

    expect(viewTable(saved)?.grid).toEqual(GRID);
    expect(saved?.blocks.filter(b => b.parent === undefined || b.parent === null).map(b => b.type)).toEqual(['quote', 'table']);
  });
});
