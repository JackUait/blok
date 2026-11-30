import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { validateAgainst } from '../../../src/shared/schema/validate';
import { DATABASE_DATA } from '../../../src/shared/tool-descriptions/database';
import { DATABASE_ROW_DATA } from '../../../src/shared/tool-descriptions/database-row';

interface DocumentBlock {
  id: string;
  type: string;
  data: Record<string, unknown>;
  parent?: string;
  content?: string[];
}

const ROOT = resolve(__dirname, '../../..');
const blocks = JSON.parse(readFileSync(resolve(ROOT, 'playground-document.json'), 'utf-8')) as DocumentBlock[];
const pages = JSON.parse(readFileSync(resolve(ROOT, 'playground-pages.json'), 'utf-8')) as Record<string, { blocks: DocumentBlock[] }>;

/** Every layout the database tool renders: the list in src/tools/database/index.ts, plus dashboard. */
const VIEW_TYPES = ['table', 'board', 'gallery', 'list', 'chart', 'timeline', 'feed', 'calendar', 'form', 'map', 'dashboard'];

const PROPERTY_TYPES = [
  'title', 'text', 'number', 'select', 'multiSelect', 'date', 'checkbox', 'url', 'richText',
  'status', 'email', 'phone', 'person', 'files', 'createdTime', 'lastEditedTime', 'createdBy', 'lastEditedBy', 'uniqueId',
  'relation', 'rollup', 'formula', 'button', 'place', 'verification',
];

const withoutFullPage = ({ fullPage: _fullPage, ...data }: Record<string, unknown>): Record<string, unknown> => data;

const ofType = (type: string): DocumentBlock[] => blocks.filter((block) => block.type === type);
const views = (block: DocumentBlock): Array<{ type: string }> => (block.data.views as Array<{ type: string }> | undefined) ?? [];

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

  it('shows every database view', () => {
    const shown = new Set(ofType('database').flatMap(views).map((view) => view.type));

    expect(VIEW_TYPES.filter((type) => !shown.has(type))).toEqual([]);
  });

  it('shows a linked database whose source is on the page', () => {
    const ids = new Set(blocks.map((block) => block.id));
    const linked = ofType('database').filter((block) => {
      const source = block.data.source as { databaseId?: string } | undefined;

      return source?.databaseId !== undefined && ids.has(source.databaseId);
    });

    expect(linked).not.toHaveLength(0);
  });

  it('links a full-page database', () => {
    const fullPages = ofType('page')
      .filter((block) => block.data.kind === 'database')
      .filter((block) => pages[String(block.data.pageId)]?.blocks.some((child) => child.type === 'database' && child.data.fullPage === true));

    expect(fullPages).not.toHaveLength(0);
  });

  it('shows toggle headings of every level', () => {
    const levels = new Set(ofType('header').filter((block) => block.data.isToggleable === true).map((block) => block.data.level));

    expect([1, 2, 3, 4, 5, 6].filter((level) => !levels.has(level))).toEqual([]);
  });

  it('shows every column count the toolbox offers', () => {
    const counts = new Set(ofType('column_list').map((block) => block.content?.length));

    expect([2, 3, 4, 5].filter((count) => !counts.has(count))).toEqual([]);
  });

  it('shows block text and background colors', () => {
    expect(blocks.some((block) => typeof block.data.textColor === 'string' && block.type !== 'callout')).toBe(true);
    expect(blocks.some((block) => typeof block.data.backgroundColor === 'string' && block.type !== 'callout')).toBe(true);
  });

  it('shows every database property type', () => {
    const shown = new Set(ofType('database').flatMap((block) => (block.data.schema as Array<{ type: string }> | undefined) ?? []).map((property) => property.type));

    expect(PROPERTY_TYPES.filter((type) => !shown.has(type))).toEqual([]);
  });

  it('gives the main page database a map style and people', () => {
    expect(source).toMatch(/tools\.database = \{[\s\S]*styleUrl:[\s\S]*people:/);
  });

  it('saves every database and row in the shape the tools accept', () => {
    const stored = [...blocks, ...Object.values(pages).flatMap((page) => page.blocks)];
    const errors = [
      // The tool saves `fullPage` (src/tools/database/index.ts) but DATABASE_DATA does not list it yet.
      ...stored.filter((block) => block.type === 'database').flatMap((block) => validateAgainst(DATABASE_DATA, withoutFullPage(block.data)).map((error) => `${block.id}: ${JSON.stringify(error)}`)),
      ...stored.filter((block) => block.type === 'database-row').flatMap((block) => validateAgainst(DATABASE_ROW_DATA, block.data).map((error) => `${block.id}: ${JSON.stringify(error)}`)),
    ];

    expect(errors).toEqual([]);
  });
});
