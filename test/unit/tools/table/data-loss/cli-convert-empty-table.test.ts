import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { convertHtml } from '../../../../../src/cli/commands/convert-html/index';
import { convertGdocs } from '../../../../../src/cli/commands/convert-gdocs/index';
import type { OutputData } from '../../../../../types';
import { allTexts, boot, saveOrThrow, type Booted } from './roundtrip-harness';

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

describe.each(CONVERTERS)('CLI %s', (_name, convert) => {
  it.each([
    ['<table></table>'],
    ['<table><tbody><tr></tr></tbody></table>'],
  ])('a table with no cells (%s) does not open as a 3x3 grid of empty cells', async (table) => {
    booted = await boot(convert(`<p>before</p>${table}`));

    expect(allTexts(await booted.editor.save())).toEqual(['paragraph:before']);
  });

  it('keeps the caption of a table with no cells', async () => {
    booted = await boot(convert('<table><caption>Title</caption></table>'));

    const saved = await saveOrThrow(booted.editor);

    expect(allTexts(saved)).toEqual(['paragraph:Title']);
    expect(saved.blocks.some((block) => block.type === 'table')).toBe(false);
  });
});
