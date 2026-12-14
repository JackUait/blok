import { describe, expect, it } from 'vitest';
import * as tools from '../../../src/tools';
import { defaultBlockTools } from '../../../src/tools';
import { CONTAINER_FIXTURES, FIXTURE_EXEMPTIONS, LEAF_FIXTURES, TOOL_KEYS } from '../../playwright/fixtures/selection-paint-fixtures';

/** Exported classes a host registers as block tools: they render and save, and are not inline tools. */
const blockToolExports = (): string[] => Object.entries(tools).filter(([, value]) => {
  if (typeof value !== 'function' || !('prototype' in value)) {
    return false;
  }
  const proto: unknown = value.prototype;

  return typeof proto === 'object' && proto !== null && 'render' in proto && 'save' in proto && !('isInline' in value && Boolean(value.isInline));
}).map(([name]) => name);

/**
 * test/playwright/tests/ui/selection-paint-matrix.spec.ts checks the selection
 * tint on the pixels of every tool in its fixture table. A tool missing from
 * the table is never checked, so a new tool must join it or say why not.
 */
describe('every built-in block tool is in the selection-paint matrix', () => {
  it('has a fixture or a stated exemption', () => {
    const covered = new Set([ ...LEAF_FIXTURES, ...CONTAINER_FIXTURES ].map((fixture) => fixture.tool));
    const missing = Object.keys(defaultBlockTools).filter((tool) => !covered.has(tool) && FIXTURE_EXEMPTIONS[tool] === undefined);

    expect(missing).toEqual([]);
  });

  it('covers the opt-in block tools src/tools exports too (page, page link, breadcrumb)', () => {
    const covered = new Set([ ...LEAF_FIXTURES, ...CONTAINER_FIXTURES ].map((fixture) => fixture.tool));
    const unnamed = blockToolExports().filter((name) => TOOL_KEYS[name] === undefined);
    const missing = Object.values(TOOL_KEYS).filter((tool) => !covered.has(tool) && FIXTURE_EXEMPTIONS[tool] === undefined);

    // A new export needs its tool key in TOOL_KEYS, so the check below can see it.
    expect(unnamed).toEqual([]);
    expect(missing).toEqual([]);
  });

  it('exempts only tools that exist, each with a reason', () => {
    const known = new Set([ ...Object.keys(defaultBlockTools), ...Object.values(TOOL_KEYS) ]);
    const stale = Object.entries(FIXTURE_EXEMPTIONS).filter(([ tool, reason ]) => !known.has(tool) || reason.trim().length < 10);

    expect(stale).toEqual([]);
  });
});
