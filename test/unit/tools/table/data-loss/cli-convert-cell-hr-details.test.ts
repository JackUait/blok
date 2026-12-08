import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { convertHtml } from '../../../../../src/cli/commands/convert-html/index';
import { convertGdocs } from '../../../../../src/cli/commands/convert-gdocs/index';
import type { OutputData } from '../../../../../types';
import { boot, viewTable, saveOrThrow, type Booted } from './roundtrip-harness';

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

describe.each(CONVERTERS)('CLI %s: block tags inside a table cell', (_name, convert) => {
  it('a rule in a cell splits the lines instead of gluing them', async () => {
    booted = await boot(convert('<table><tr><td>left<hr>right</td></tr></table>'));

    const texts = viewTable(await booted.editor.save())?.grid[0][0].texts;

    expect(texts).toEqual(['paragraph:left', 'paragraph:right']);
  });

  it('a details element in a cell becomes a toggle over its body line', async () => {
    booted = await boot(convert('<table><tr><td><details><summary>Sum</summary><p>Body</p></details></td></tr></table>'));

    const saved = await saveOrThrow(booted.editor);
    const toggle = saved.blocks.find(block => block.type === 'toggle');

    expect(viewTable(saved)?.grid[0][0].texts).toEqual(['toggle:Sum']);
    expect(saved.blocks.filter(block => block.parent === toggle?.id).map(block => block.data.text)).toEqual([[{ text: 'Body' }]]);
  });
});
