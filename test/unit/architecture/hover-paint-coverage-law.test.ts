import { describe, expect, it } from 'vitest';
import { defaultBlockTools } from '../../../src/tools';
import { HOVER_EXEMPTIONS, HOVER_FIXTURES, OPT_IN_HOVER_TOOLS } from '../../playwright/fixtures/hover-paint-fixtures';

/**
 * test/playwright/tests/ui/hover-paint-law.spec.ts hovers every tool in its
 * fixture table. A tool missing from the table is never checked, so a new tool
 * must join it or say why not.
 */
const tools = [ ...Object.keys(defaultBlockTools), ...OPT_IN_HOVER_TOOLS ];

describe('every block tool is in the hover-paint law', () => {
  it('has a fixture or a stated exemption', () => {
    const covered = new Set(HOVER_FIXTURES.map((fixture) => fixture.tool));
    const missing = tools.filter((tool) => !covered.has(tool) && HOVER_EXEMPTIONS[tool] === undefined);

    expect(missing).toEqual([]);
  });

  it('exempts only tools that exist, each with a reason', () => {
    const stale = Object.entries(HOVER_EXEMPTIONS).filter(([ tool, reason ]) => !tools.includes(tool) || reason.trim().length < 10);

    expect(stale).toEqual([]);
  });
});
