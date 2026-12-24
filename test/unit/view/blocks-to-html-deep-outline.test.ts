// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { blocksToHtml } from '../../../src/view/blocks-to-html';

const LEVELS = 4000;

const levels = (item: (level: number) => Record<string, unknown>): { blocks: never[] } => ({
  blocks: Array.from({ length: LEVELS }, (_, level) => item(level)) as never[],
});

const byParent = levels((level) => ({
  id: `n${level}`,
  parent: level === 0 ? undefined : `n${level - 1}`,
  type: 'list',
  data: { style: 'unordered', text: `level ${level}` },
}));

const byDepth = levels((level) => ({
  id: `n${level}`,
  type: 'list',
  data: { style: 'unordered', text: `level ${level}`, depth: level },
}));

const nested = Array.from({ length: LEVELS }, (_, level) => `<ul><li>level ${level}`).join('') + '</li></ul>'.repeat(LEVELS);

describe('blocksToHtml with a deep outline', () => {
  it.each([
    ['parents', byParent],
    ['saved depths', byDepth],
  ])(`writes ${LEVELS} levels nested by %s`, (_, document) => {
    // Not toBe: a failure would print both documents.
    expect(blocksToHtml(document) === nested).toBe(true);
  });

  it('keeps the options of a flat list on every level', () => {
    const html = blocksToHtml(byParent, { blockIds: true, toolAttributes: true });

    expect(html.match(/data-blok-id="n\d+"/g)).toHaveLength(LEVELS);
    expect(html.match(/<ul data-blok-tool="list">/g)).toHaveLength(LEVELS);
  });
});
