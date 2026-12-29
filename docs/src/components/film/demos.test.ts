import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO_NAMES, demoBlocks, type DemoBlock } from './demos';

const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(strings) : [];
};

const childrenOf = (blocks: DemoBlock[], id: string): string[] => blocks.filter((block) => block.parent === id).map((block) => block.id);

describe('film demos', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(DEMO_NAMES)('%s has unique ids and a tree that agrees both ways', (name) => {
    const blocks = demoBlocks(name);
    const ids = blocks.map((block) => block.id);

    expect(blocks.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    blocks.forEach((block) => expect([...(block.content ?? [])].sort()).toEqual(childrenOf(blocks, block.id).sort()));
  });

  it('only points at files the site ships', () => {
    const files = DEMO_NAMES.flatMap((name) => strings(demoBlocks(name))).filter((text) => /^\/(film|brand)\//.test(text));

    expect(files.length).toBeGreaterThan(8);
    files.forEach((file) => expect(existsSync(join(process.cwd(), 'public', file)), file).toBe(true));
  });

  it('keeps the plan inside the reader’s own month, so the calendar is never empty', () => {
    vi.useFakeTimers({ now: new Date(2031, 1, 5) });

    const due = strings(demoBlocks('db-calendar')).filter((text) => /^\d{4}-\d\d-\d\d\//.test(text));

    expect(due.length).toBe(8);
    expect(due.some((range) => range.startsWith('2031-02-'))).toBe(true);
  });
});
