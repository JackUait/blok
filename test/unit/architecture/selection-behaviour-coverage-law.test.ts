import { describe, expect, it } from 'vitest';
import * as tools from '../../../src/tools';
import { defaultBlockTools } from '../../../src/tools';
import { TOOL_KEYS } from '../../playwright/fixtures/selection-paint-fixtures';
import { SELECTION_BEHAVIOUR_EXEMPTIONS, SELECTION_BEHAVIOUR_FIXTURES } from '../../playwright/fixtures/selection-behaviour-fixtures';

/**
 * selection-entry-law.spec.ts clicks every tool in the selection-behaviour
 * registry, and the selection lanes read the rest of each row (Enter,
 * activate, the menu's first group). A tool missing from the registry is never
 * checked, so a new tool must join it or say why not.
 */
const known = [ ...Object.keys(defaultBlockTools), ...Object.values(TOOL_KEYS) ];
const classOf = (tool: string): unknown => {
  const exportName = Object.entries(TOOL_KEYS).find(([, key]) => key === tool)?.[0];

  return exportName === undefined ? undefined : (tools as Record<string, unknown>)[exportName];
};

describe('every block tool is in the selection-behaviour registry', () => {
  it('has a row or a stated exemption', () => {
    const covered = new Set(SELECTION_BEHAVIOUR_FIXTURES.map((row) => row.tool));
    const missing = [ ...new Set(known) ].filter((tool) => !covered.has(tool) && SELECTION_BEHAVIOUR_EXEMPTIONS[tool] === undefined);

    expect(missing).toEqual([]);
  });

  it('names only tools that exist, and exempts each with a reason', () => {
    const rows = SELECTION_BEHAVIOUR_FIXTURES.map((row) => row.tool).filter((tool) => !known.includes(tool));
    const exemptions = Object.entries(SELECTION_BEHAVIOUR_EXEMPTIONS).filter(([ tool, reason ]) => !known.includes(tool) || reason.trim().length < 10);

    expect(rows).toEqual([]);
    expect(exemptions).toEqual([]);
  });

  it('lists each tool once', () => {
    const names = SELECTION_BEHAVIOUR_FIXTURES.map((row) => row.tool);

    expect(names.filter((tool, index) => names.indexOf(tool) !== index)).toEqual([]);
  });

  it('declares acceptsChildren as the tool class does', () => {
    const wrong = SELECTION_BEHAVIOUR_FIXTURES.flatMap((row) => {
      const cls = classOf(row.tool);
      const declared = typeof cls === 'function' && 'acceptsChildren' in cls ? cls.acceptsChildren !== false : true;

      return declared === row.acceptsChildren ? [] : [ `${row.tool}: registry ${row.acceptsChildren}, class ${declared}` ];
    });

    expect(wrong).toEqual([]);
  });

  it('declares clickSelects as the tool class does', () => {
    // A block click-selects unless its tool says `clickSelects = false` or it is a layout piece.
    const wrong = SELECTION_BEHAVIOUR_FIXTURES.flatMap((row) => {
      const cls = classOf(row.tool);
      const statics = typeof cls === 'function' ? cls as unknown as { clickSelects?: boolean; isLayout?: boolean } : {};
      const declared = statics.clickSelects !== false && statics.isLayout !== true;

      return declared === row.clickSelects ? [] : [ `${row.tool}: registry ${row.clickSelects}, class ${declared}` ];
    });

    expect(wrong).toEqual([]);
  });

  it('gives every pending case a RULES id', () => {
    const bad = SELECTION_BEHAVIOUR_FIXTURES.flatMap((row) => row.clicks
      .filter((probe) => probe.pending !== undefined && !/^[EKMCLH]\d+[a-z]?$/.test(probe.pending))
      .map((probe) => `${row.tool} ${probe.at}: ${String(probe.pending)}`));

    expect(bad).toEqual([]);
  });

  it('gives every pending key case a RULES id', () => {
    const bad = SELECTION_BEHAVIOUR_FIXTURES.flatMap((row) => Object.entries(row.keysPending ?? {})
      .filter(([ , id ]) => !/^[EKMCLH]\d+[a-z]?$/.test(id))
      .map(([ key, id ]) => `${row.tool} ${key}: ${id}`));

    expect(bad).toEqual([]);
  });
});
