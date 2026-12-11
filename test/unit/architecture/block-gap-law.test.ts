/**
 * Block gap law (CLAUDE.md "Block gap rules").
 *
 * The space between two blocks is the first one's space below plus the next one's space above.
 * block-gaps.css keeps each space in the block holder's padding, which never collapses.
 * A vertical margin on a tool's root collapses with its neighbour's and breaks the sum, so tool
 * roots carry none. Every built-in tool states its spaces in fixtures/block-gaps/spaces.ts,
 * and test/playwright/tests/ui/block-gap-law.spec.ts checks them in a browser.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { classesFor } from '../../../src/shared/tool-classes';
import { headerClasses } from '../../../src/shared/tool-classes/header';
import { quoteClasses } from '../../../src/shared/tool-classes/quote';
import { defaultBlockTools } from '../../../src/tools';
import { BLOCK_SPACES, SPACES_EXEMPTIONS } from '../../playwright/fixtures/block-gaps/spaces';

const STYLES = resolve(__dirname, '../../../src/styles');

/** The values of a margin declaration that set a vertical side. */
const verticalValues = (property: string, value: string): string[] => {
  const parts = value.trim().startsWith('var(') ? [value.trim()] : value.trim().split(/\s+/);

  if (property === 'margin') {
    return [parts[0], parts[2] ?? parts[0]];
  }

  return property === 'margin-block' ? parts : [parts[0]];
};

const isZero = (part: string): boolean => /^(0|0px|auto)$/.test(part) || /^var\([^,]+,\s*0px\)$/.test(part);

/** Tool-root rules in a stylesheet that give a vertical margin. */
const rootMargins = (file: string): string[] => {
  const css = readFileSync(resolve(STYLES, file), 'utf8');
  // A rule whose whole selector is a tool root, e.g. [data-blok-tool="image"] or :where(...)[data-blok-heading-level="1"].
  const rootRule = /(^|\n)\s*((?::where\(\[data-blok-tool="[a-z_-]+"\]\)|\[data-blok-tool="[a-z_-]+"\])(?:\[[^\]]+\])*)\s*\{([^}]*)\}/g;

  return [...css.matchAll(rootRule)]
    .filter((match) => [...match[3].matchAll(/(margin(?:-top|-bottom|-block(?:-start|-end)?)?)\s*:\s*([^;]+);/g)]
      .some(([, property, value]) => verticalValues(property, value).some((part) => !isZero(part))))
    .map((match) => `${file}: ${match[2]}`);
};

/** A vertical margin utility with a non-zero value, outside any variant. */
const VERTICAL_MARGIN = /^-?(?:m|my|mt|mb)-(?!0$)/;

describe('block gap law', () => {
  it('every built-in block tool states its spaces or why it has none', () => {
    const missing = Object.keys(defaultBlockTools).filter((tool) => BLOCK_SPACES[tool] === undefined && SPACES_EXEMPTIONS[tool] === undefined);

    expect(missing).toEqual([]);
  });

  it('every assumed space and every exemption says why', () => {
    const unexplained = [
      ...Object.entries(BLOCK_SPACES).filter(([, spaces]) => spaces.source === 'assumed' && (spaces.reason ?? '').trim().length < 10).map(([tool]) => tool),
      ...Object.entries(SPACES_EXEMPTIONS).filter(([, reason]) => reason.trim().length < 10).map(([tool]) => tool),
    ];

    expect(unexplained).toEqual([]);
  });

  it('no tool root class adds a vertical margin', () => {
    const roots = [
      ...Object.keys(defaultBlockTools).flatMap((tool) => classesFor(tool, {})),
      ...[1, 2, 3, 4, 5, 6].flatMap((level) => [...headerClasses(level, false), ...headerClasses(level, true)]),
      ...quoteClasses('default'),
      ...quoteClasses('large'),
    ];
    const margins = roots.filter((cls) => !cls.includes(':') && VERTICAL_MARGIN.test(cls));

    expect(margins).toEqual([]);
  });

  it('no stylesheet gives a tool root a vertical margin', () => {
    const files = ['image.css', 'heading.css', 'main.css', 'bookmark.css', 'tables.css', 'tabs.css', 'checklist.css', 'table-of-contents.css', 'video.css', 'audio.css', 'file.css', 'embed.css', 'database.css'];
    const offenders = files.flatMap(rootMargins);

    expect(offenders).toEqual([]);
  });
});
