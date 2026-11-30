import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

interface DocumentBlock {
  id: string;
  type: string;
  data: Record<string, unknown>;
  parent?: string;
  content?: string[];
}

const ROOT = resolve(__dirname, '../../..');
const blocks = JSON.parse(readFileSync(resolve(ROOT, 'playground-document.json'), 'utf-8')) as DocumentBlock[];

/** Only buildConfig(): index.html has other `const tools = {` maps for its galleries. */
const buildConfigSource = (): string => {
  const html = readFileSync(resolve(ROOT, 'index.html'), 'utf-8');
  const start = html.indexOf('function buildConfig()');
  const end = html.indexOf('return {', start);

  return html.slice(start, end);
};

const source = buildConfigSource();
const inlineLiteral = source.slice(source.indexOf('const tools = {'), source.indexOf('};', source.indexOf('const tools = {')));
const inlineTools = [...inlineLiteral.matchAll(/^\s*(\w+):/gm)].map((match) => match[1]);
const blockTools = [...source.matchAll(/tools(?:\.(\w+)|\['([\w-]+)'\])\s*=/g)].map((match) => match[1] ?? match[2]);

/** What each inline tool leaves in saved text. */
const INLINE_FINGERPRINTS: Record<string, RegExp> = {
  marker: /<mark\b/,
  bold: /<b>|<strong>/,
  italic: /<i>|<em>/,
  underline: /<u>/,
  clearFormat: /./,
  link: /<a href=/,
  strikethrough: /<s>|<del>/,
  inlineCode: /<code>/,
  equation: /<span data-latex="/,
  supSub: /<sup>[\s\S]*<sub>|<sub>[\s\S]*<sup>/,
  annotation: /<span data-blok-annotation="[^"]+"/,
};

const strings = (value: unknown): string[] => {
  if (typeof value === 'string') {
    return [value];
  }

  return value !== null && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
};

const savedText = blocks.flatMap((block) => strings(block.data)).join('\n');

describe('playground main page', () => {
  it('reads the registered tools from buildConfig', () => {
    expect(blockTools).toContain('paragraph');
    expect(inlineTools).toContain('bold');
  });

  it('shows a block of every registered block tool', () => {
    const shown = new Set(blocks.map((block) => block.type));

    expect(blockTools.filter((tool) => !shown.has(tool))).toEqual([]);
  });

  it('knows how every registered inline tool saves', () => {
    expect(Object.keys(INLINE_FINGERPRINTS).sort()).toEqual([...inlineTools].sort());
  });

  it('shows every inline mark', () => {
    const missing = Object.entries(INLINE_FINGERPRINTS)
      .filter(([, fingerprint]) => !fingerprint.test(savedText))
      .map(([tool]) => tool);

    expect(missing).toEqual([]);
  });

  it('shows an "@" page mention', () => {
    expect(savedText).toMatch(/<a data-blok-page-id="[\w-]+">/);
  });

  it('keeps the block tree consistent', () => {
    const byId = new Map(blocks.map((block) => [block.id, block]));

    expect(byId.size).toBe(blocks.length);

    const broken = blocks.flatMap((block) => (block.content ?? [])
      .filter((childId) => byId.get(childId)?.parent !== block.id)
      .map((childId) => `${block.id} -> ${childId}`));
    const orphans = blocks
      .filter((block) => block.parent !== undefined && byId.get(block.parent)?.content?.includes(block.id) !== true)
      .map((block) => block.id);

    expect(broken).toEqual([]);
    expect(orphans).toEqual([]);
  });
});
