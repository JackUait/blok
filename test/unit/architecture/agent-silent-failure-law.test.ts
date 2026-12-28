// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { checkChildType, checkMove, snapshotTree } from '../../../src/shared/agent/placement-rules';
import { DocSnapshot } from '../../../src/shared/agent/snapshot';

const root = resolve(__dirname, '../../../src');
const files = ['shared/agent', 'components/modules/agent']
  .filter(directory => existsSync(join(root, directory)))
  .flatMap(directory => readdirSync(join(root, directory), { recursive: true, encoding: 'utf8' })
    .filter(name => name.endsWith('.ts'))
    .sort()
    .map(name => ({ name: `${directory}/${name}`, text: readFileSync(join(root, directory, name), 'utf8') })));

// Equal counts can hide a changed return site; review those sites too.
const EXEMPT: Record<string, { count: number; reason: string }> = {
  'shared/agent/snapshot.ts': { count: 2, reason: 'cellPosition and cellOf: null means no matching table cell' },
  'shared/agent/block-store.ts': { count: 1, reason: 'unlike: null means the two share no base, so the caller compares all their blocks' },
  'shared/agent/placement-rules.ts': { count: 4, reason: 'checkChildType and checkMove: null means placement is allowed' },
  'shared/agent/block-order.ts': { count: 1, reason: 'find: null means the block is not in this order; touch and remove then have nothing to do, and insert asks for a fresh read' },
  'shared/agent/names.ts': { count: 1, reason: 'splitCommandName: null means no usable namespace/action split; envelope reports UNKNOWN_COMMAND' },
  'shared/agent/plan-block.ts': { count: 1, reason: 'childRefusal: null means no child-placement refusal for a planned parent' },
  'shared/agent/plan-convert.ts': { count: 1, reason: 'headingLevel: null means the block is not a heading, so it ends no section' },
  'shared/agent/plan-text.ts': { count: 1, reason: 'input: after envelope validation, sanitized-away input is empty rich text; prepareData records SANITIZED' },
  'shared/agent/executor.ts': { count: 1, reason: 'staleContext omits blocks not named by the batch; the caller reports STALE' },
  'shared/agent/batch-preflight.ts': { count: 6, reason: 'extra problems for an already failed batch: [] means nothing more to add, never success' },
  'components/modules/agent/editor-applier.ts': { count: 2, reason: 'pendingUnlocks and pendingShares: [] means no step or not this session\'s, which undo and redo then refuse before anything unlocks or shares' },
  'components/modules/agent/store-applier.ts': { count: 2, reason: 'pendingUnlocks and pendingShares: [] means no step, which undo and redo then refuse with NOTHING_TO_UNDO / NOTHING_TO_REDO' },
  'shared/agent/approval.ts': { count: 3, reason: 'shareSteps: [] means a block that is not a database changes no sharing; restoreTouchesLocked and restoreShares: [] means a databases=keep restore leaves every database as it is, so nothing asks' },
  'shared/agent/media-gate.ts': { count: 6, reason: 'htmlUrls, urlCellsOf, writtenHtmlUrls, writtenData and retypedCellProblems: [] means no URL to check (no HTML read, no url column, an edit that writes no data, or no column turned into url); a refused URL throws DATA_REJECTED' },
  'shared/agent/css-urls.ts': { count: 1, reason: 'urlAt: null means the url() regex would not match there; cssUrlMatches still counts that url( name, so the media port refuses CSS it cannot read' },
  'components/modules/agent/editor-ports.ts': { count: 1, reason: 'the media port\'s URL resolve: null means a blank or unparsable URL, which loads nothing, so the hook is not asked' },
  'components/modules/agent/mcp-config.ts': { count: 3, reason: 'a built-in inline tool needs no manifest entry ([]); a skipped host inline tool (null, then []) always pushes a warning that names it' },
  'components/modules/agent/page-documents.ts': { count: 1, reason: 'createPageDocuments: null means no page tool has loadDocument and saveDocument; the tools then offer no `page` and openPage refuses it' },
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('agent silent-failure law', () => {
  it('includes the shared planner even before the editor agent directory exists', () => {
    expect(files.map(file => file.name)).toContain('shared/agent/planner.ts');
    expect(files.length).toBeGreaterThanOrEqual(15);
  });

  it.each(files)('$name does not log', ({ text }) => {
    expect(text).not.toMatch(/\bconsole\.(?:warn|error|log|info)\s*\(/);
  });

  it.each(files)('$name returns literal null or [] only for explained valid answers', ({ name, text }) => {
    const count = (text.match(/\breturn\s+(?:null|\[\s*\])\s*;/g) ?? []).length;
    const exemption = EXEMPT[name];

    expect(count).toBe(exemption?.count ?? 0);
    if (exemption !== undefined) {
      expect(exemption.reason.trim().length).toBeGreaterThan(0);
    }
  });

  it('uses null for no cell so a cell-restricted tool stays allowed outside tables', () => {
    const snapshot = DocSnapshot.fromOutput({ blocks: [
      { id: 'parent', type: 'toggle', data: {}, content: ['outside'] },
      { id: 'outside', type: 'paragraph', data: {}, parent: 'parent' },
      { id: 'table', type: 'table', data: { content: [[{ blocks: ['inside'] }]] }, content: ['inside'] },
      { id: 'inside', type: 'paragraph', data: {}, parent: 'table' },
    ] });
    const tree = snapshotTree(snapshot, type => ({
      accepts: true, ownedByTool: false, restrictedInTableCell: type === 'header',
    }));

    expect(checkChildType(tree, 'parent', 'header')).toBeNull();
    expect(checkMove(tree, 'outside', null, undefined)).toBeNull();
    expect(snapshot.cellOf('outside')).toBeNull();
    expect(snapshot.cellOf('missing')).toBeNull();
    expect(tree.cellOf('outside', false)).toBeNull();
    expect(tree.cellOf('outside', true)).toBeNull();
    expect(tree.cellOf('missing', false)).toBeNull();
    expect(checkChildType(tree, 'inside', 'header')?.reason).toBe('RESTRICTED_IN_CELL');
  });
});
