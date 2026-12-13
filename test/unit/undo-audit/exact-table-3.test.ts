import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import type { Block } from '../../../src/components/block';
import { DocumentStore } from '../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../src/components/modules/yjs/serializer';
import { bootExact, expectExactUndo, frames, holderOf, P, settle, snapshot, type Booted, type Snapshot } from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/**
 * Area TABLE, part 3: whole-table operations, host and agent API, read-only
 * exit, render repairs and collab. Each must undo to the exact document.
 * Gestures (typing, paste, drag, Tab exit) live in
 * test/playwright/tests/undo-audit/exact-table-3.spec.ts.
 */

type Ctx = 'top' | 'toggle' | 'column';
type Cell = Record<string, unknown>;
type Fn = (...args: unknown[]) => unknown;

const OUT = P('out', 'outside');

/** Puts `inner` (whose root is `tbl`) inside `ctx`, with root paragraphs around it. `sib` adds a paragraph after the table inside the container. */
const inCtx = (ctx: Ctx, inner: OutputBlockData[], sib = false): OutputBlockData[] => {
  const withParent = (parent: string): OutputBlockData[] => inner.map(block => (block.id === 'tbl' ? { ...block, parent } : block));
  const tail = (parent: string): OutputBlockData[] => (sib ? [P('sib', 'sibling', parent)] : []);
  const ids = sib ? ['tbl', 'sib'] : ['tbl'];

  switch (ctx) {
    case 'top':
      return [P('before', 'before'), ...inner, OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ids }, ...withParent('box'), ...tail('box'), OUT];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: ids },
        ...withParent('box'),
        ...tail('box'),
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    default:
      throw new Error(`unknown context ${String(ctx)}`);
  }
};

/** A table whose cell (r,c) holds paragraph `c{r}{c}` with text `T{r}{c}`. A cell with `blocks: []` gets none. */
const table = (ctx: Ctx, rows: number, cols: number, patch: Record<string, Cell> = {}, sib = false): OutputBlockData[] => {
  const kids: OutputBlockData[] = [];
  const content = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (__, c) => {
    const id = `c${r}${c}`;
    const cell: Cell = { blocks: [id], id: `k${c}`, rowId: `r${r}`, ...patch[`${r}${c}`] };

    if ((cell.blocks as string[]).includes(id)) {
      kids.push(P(id, `T${r}${c}`, 'tbl'));
    }

    return cell;
  }));

  return inCtx(ctx, [
    { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content }, content: kids.map(k => k.id ?? '') },
    ...kids,
  ], sib);
};

const api = (b: Booted): Record<string, Fn> => b.editor.blocks as unknown as Record<string, Fn>;
const mod = (b: Booted): Record<string, Record<string, Fn>> => b.editor.module as unknown as Record<string, Record<string, Fn>>;

const blockOf = (b: Booted, id: string): Block => {
  const found = b.editor.module.blockManager.getBlockById(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

const indexOf = (b: Booted, id: string): number => api(b).getBlockIndex(id) as number;

const tableCall = (b: Booted, method: string, ...args: unknown[]): unknown =>
  (b.editor.blocks.getById('tbl') as { call: (m: string, ...a: unknown[]) => unknown }).call(method, ...args);

interface Turn {
  execute: (input: { commands: Array<{ name: string; args: Record<string, unknown> }> }) => Promise<{ ok: boolean }>;
  end: () => void;
}

const agentRun = async (b: Booted, commands: Array<{ name: string; args: Record<string, unknown> }>): Promise<void> => {
  const agent = (b.editor as unknown as { agent: { begin: (o: unknown) => Turn } }).agent;
  const turn = agent.begin({ agent: { id: 'bot', name: 'Bot' } });
  const result = await turn.execute({ commands });

  turn.end();
  expect(result.ok, `agent refused: ${JSON.stringify(result)}`).toBe(true);
};

/** Clicks the newest menu row of that name, so a submenu row wins over a same-named parent. */
const pick = async (name: string): Promise<void> => {
  const row = Array.from(document.querySelectorAll<HTMLElement>(`[data-blok-item-name="${name}"]`)).at(-1);

  if (row === undefined) {
    const shown = Array.from(document.querySelectorAll('[data-blok-item-name]')).map(el => el.getAttribute('data-blok-item-name'));

    throw new Error(`no menu row "${name}"; shown: ${shown.join(',')}`);
  }
  const init = { bubbles: true, cancelable: true, button: 0, composed: true };

  row.dispatchEvent(new PointerEvent('pointerdown', { ...init, pointerType: 'mouse', isPrimary: true }));
  row.dispatchEvent(new MouseEvent('mousedown', init));
  row.dispatchEvent(new PointerEvent('pointerup', { ...init, pointerType: 'mouse', isPrimary: true }));
  row.dispatchEvent(new MouseEvent('mouseup', init));
  row.click();
  await settle();
};

const json = (snap: { saved: unknown }): string => JSON.stringify(snap.saved);

const tableData = (snap: Snapshot): { content: Array<Array<Record<string, unknown>>> } => {
  const found = (snap.saved as Array<{ id?: string; data: unknown }>).find(block => block.id === 'tbl');

  if (found === undefined) {
    throw new Error('no table in the snapshot');
  }

  return found.data as { content: Array<Array<Record<string, unknown>>> };
};

/** A trigger that must not be an undo step: undo changes nothing and nothing is undoable. */
const expectNoStep = async (b: Booted, label: string): Promise<Snapshot> => {
  const now = await snapshot(b.editor, b.root);

  expect(b.editor.history.canUndo(), `${label}: left an undo step`).toBe(false);
  b.editor.history.undo();
  await settle();
  const after = await snapshot(b.editor, b.root);

  expect(after.saved, `${label}: undo changed saved`).toEqual(now.saved);
  expect(after.model, `${label}: undo changed model`).toEqual(now.model);
  expect(after.dom, `${label}: undo changed dom`).toEqual(now.dom);

  return now;
};

let booted: Booted[] = [];

const boot = async (blocks: OutputBlockData[], config = {}): Promise<Booted> => {
  const b = await bootExact(blocks, config);

  booted.push(b);
  // Diagnosis only: hides the keyboard-navigation highlight to see what else differs.
  if (process.env.TABLE3_STRIP_NAV === '1') {
    new MutationObserver(records => records.forEach(r => (r.target as HTMLElement).removeAttribute('data-blok-navigation-focused')))
      .observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-blok-navigation-focused'] });
  }

  return b;
};

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom has no layout; pointer handlers ask what is under the press.
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
});

afterEach(async () => {
  Reflect.deleteProperty(document, 'elementFromPoint');
  for (const b of booted) {
    await b.destroy();
  }
  booted = [];
  vi.restoreAllMocks();
});

describe('TABLE part 3: agent table commands (jsdom)', { timeout: 30_000 }, () => {
  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    exactIt(`TABLE-90 agent table.create (${ctx})`, async () => {
      const b = await boot(ctx === 'top'
        ? [P('before', 'before'), OUT]
        : [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['inner'] }, P('inner', 'inner', 'box'), OUT]);
      const parentId = ctx === 'top' ? null : 'box';
      const { after } = await expectExactUndo(b, () => agentRun(b, [{
        name: 'table.create',
        args: { rows: 2, cols: 2, cells: [['a', 'b'], ['c', 'd']], parentId, position: 'end' },
      }]));

      expect(json(after)).toContain('"table"');
    });
  }

  exactIt('TABLE-91 agent table.insertRows (top)', async () => {
    const b = await boot(table('top', 2, 2));
    const { after } = await expectExactUndo(b, () => agentRun(b, [{ name: 'table.insertRows', args: { id: 'tbl', at: 1, count: 1, cells: [['n0', 'n1']] } }]));

    expect(tableData(after).content).toHaveLength(3);
  });

  exactIt('TABLE-91 agent table.insertColumns (top)', async () => {
    const b = await boot(table('top', 2, 2));
    const { after } = await expectExactUndo(b, () => agentRun(b, [{ name: 'table.insertColumns', args: { id: 'tbl', at: 1, count: 1 } }]));

    expect(tableData(after).content[0]).toHaveLength(3);
  });

  exactIt('TABLE-92 agent table.deleteRows (top)', async () => {
    const b = await boot(table('top', 3, 2));
    const { after } = await expectExactUndo(b, () => agentRun(b, [{ name: 'table.deleteRows', args: { id: 'tbl', at: 1, count: 1 } }]));

    expect(json(after)).not.toContain('T10');
  });

  exactIt('TABLE-92 agent table.deleteColumns (top)', async () => {
    const b = await boot(table('top', 2, 3));
    const { after } = await expectExactUndo(b, () => agentRun(b, [{ name: 'table.deleteColumns', args: { id: 'tbl', at: 1, count: 1 } }]));

    expect(json(after)).not.toContain('T01');
  });

  exactIt('TABLE-93 agent table.moveRow (top)', async () => {
    const b = await boot(table('top', 3, 2));
    const { after } = await expectExactUndo(b, () => agentRun(b, [{ name: 'table.moveRow', args: { id: 'tbl', from: 0, to: 2 } }]));

    expect((tableData(after).content[2][0].blocks as string[])).toEqual(['c00']);
  });

  exactIt('TABLE-93 agent table.moveColumn (top)', async () => {
    const b = await boot(table('top', 2, 3));
    const { after } = await expectExactUndo(b, () => agentRun(b, [{ name: 'table.moveColumn', args: { id: 'tbl', from: 0, to: 2 } }]));

    expect((tableData(after).content[0][2].blocks as string[])).toEqual(['c00']);
  });

  exactIt('TABLE-94 agent table.duplicateRows (top)', async () => {
    const b = await boot(table('top', 2, 2));
    const { after } = await expectExactUndo(b, () => agentRun(b, [{ name: 'table.duplicateRows', args: { id: 'tbl', at: 0 } }]));

    expect(tableData(after).content).toHaveLength(3);
  });

  exactIt('TABLE-94 agent table.duplicateColumns (top)', async () => {
    const b = await boot(table('top', 2, 2));
    const { after } = await expectExactUndo(b, () => agentRun(b, [{ name: 'table.duplicateColumns', args: { id: 'tbl', at: 0 } }]));

    expect(tableData(after).content[0]).toHaveLength(3);
  });

  exactIt('TABLE-95 agent table.clearCells (top)', async () => {
    const b = await boot(table('top', 2, 2));
    const { after } = await expectExactUndo(b, () => agentRun(b, [{
      name: 'table.clearCells',
      args: { id: 'tbl', range: { fromRow: 0, fromCol: 0, toRow: 1, toCol: 1 } },
    }]));

    expect(json(after)).not.toContain('T00');
  });

  exactIt('TABLE-96 agent table.styleCells sets colour and placement (top)', async () => {
    const b = await boot(table('top', 2, 2));
    const { after } = await expectExactUndo(b, () => agentRun(b, [{
      name: 'table.styleCells',
      args: { id: 'tbl', range: { fromRow: 0, fromCol: 0, toRow: 0, toCol: 1 }, color: 'red', placement: 'middle-center' },
    }]));

    expect(tableData(after).content[0][0]).toEqual(expect.objectContaining({ color: 'red', placement: 'middle-center' }));
  });

  exactIt('TABLE-96 agent table.styleCells null clears a colour (top)', async () => {
    const b = await boot(table('top', 2, 2, { '00': { color: 'red', textColor: 'blue' } }));
    const { after } = await expectExactUndo(b, () => agentRun(b, [{
      name: 'table.styleCells',
      args: { id: 'tbl', range: { fromRow: 0, fromCol: 0, toRow: 0, toCol: 0 }, color: null },
    }]));

    expect(tableData(after).content[0][0]).not.toHaveProperty('color');
  });

  for (const direction of ['right', 'down'] as const) {
    exactIt(`TABLE-97 agent table.fillCells ${direction} (top)`, async () => {
      const b = await boot(table('top', 2, 3));
      const { after } = await expectExactUndo(b, () => agentRun(b, [{
        name: 'table.fillCells',
        args: { id: 'tbl', range: { fromRow: 0, fromCol: 0, toRow: 1, toCol: 2 }, direction },
      }]));

      expect(json(after)).not.toContain(direction === 'right' ? 'T01' : 'T10');
    });
  }

  exactIt('TABLE-98 agent table.mergeCells (top)', async () => {
    const b = await boot(table('top', 2, 2));
    const { after } = await expectExactUndo(b, () => agentRun(b, [{
      name: 'table.mergeCells',
      args: { id: 'tbl', range: { fromRow: 0, fromCol: 0, toRow: 1, toCol: 1 } },
    }]));

    expect(tableData(after).content[0][0]).toEqual(expect.objectContaining({ colspan: 2, rowspan: 2 }));
  });

  exactIt('TABLE-98 agent table.mergeCells on legacy string cells (top)', async () => {
    const b = await boot([P('before', 'before'), { id: 'tbl', type: 'table', data: { withHeadings: false, content: [['a', 'b'], ['c', 'd']] } }, OUT]);
    const { after } = await expectExactUndo(b, () => agentRun(b, [{
      name: 'table.mergeCells',
      args: { id: 'tbl', range: { fromRow: 0, fromCol: 0, toRow: 1, toCol: 1 } },
    }]));

    expect(tableData(after).content[0][0]).toEqual(expect.objectContaining({ colspan: 2, rowspan: 2 }));
  });

  exactIt('TABLE-99 agent table.splitCell (top)', async () => {
    const b = await boot(table('top', 2, 2, { '00': { colspan: 2 }, '01': { blocks: [], mergedInto: [0, 0] } }));
    const { after } = await expectExactUndo(b, () => agentRun(b, [{ name: 'table.splitCell', args: { id: 'tbl', row: 0, col: 0 } }]));

    expect(tableData(after).content[0][0]).not.toHaveProperty('colspan');
  });
});

describe('TABLE part 3: block API on tables and cells (jsdom)', { timeout: 30_000 }, () => {
  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    exactIt(`TABLE-68 delete the only block of a cell (${ctx})`, async () => {
      const b = await boot(table(ctx, 2, 2));
      const { after } = await expectExactUndo(b, async () => {
        await api(b).delete(indexOf(b, 'c11'), false);
      });

      expect(json(after)).not.toContain('T11');
    });
  }

  exactIt('TABLE-71 convert a cell block to a list (top)', async () => {
    const b = await boot(table('top', 2, 2));
    const { after } = await expectExactUndo(b, async () => {
      await api(b).convert('c00', 'list', { style: 'unordered' });
    });

    expect(json(after)).toContain('"list"');
  });

  for (const ctx of ['top', 'toggle', 'column'] as Ctx[]) {
    exactIt(`TABLE-77 block menu Duplicate on the table (${ctx})`, async () => {
      const b = await boot(table(ctx, 2, 2));
      const { before, after } = await expectExactUndo(b, async () => {
        b.editor.module.blockManager.currentBlock = blockOf(b, 'tbl');
        await mod(b).blockSettings.open(blockOf(b, 'tbl'));
        await settle();
        await pick('duplicate');
        await settle();
      });

      expect((after.saved as Array<{ type: string }>).filter(bl => bl.type === 'table')).toHaveLength(2);
      expect((after.saved).length).toBeGreaterThan((before.saved).length);
    });
  }

  for (const ctx of ['top', 'toggle', 'column'] as Ctx[]) {
    exactIt(`TABLE-79 move the table with its cells (${ctx})`, async () => {
      const b = await boot(table(ctx, 2, 2, {}, ctx !== 'top'));
      const target = ctx === 'top' ? 'out' : 'sib';
      const { after } = await expectExactUndo(b, () => {
        api(b).moveTo('tbl', { position: { after: target } });
      });
      const ids = (after.saved as Array<{ id: string }>).map(block => block.id);

      expect(ids.indexOf('tbl')).toBeGreaterThan(ids.indexOf(target));
    });
  }

  exactIt('TABLE-79 flat blocks.move of the table to the end (top)', async () => {
    const b = await boot(table('top', 2, 2));
    const { after } = await expectExactUndo(b, () => {
      api(b).move(b.editor.module.blockManager.blocks.length - 1, indexOf(b, 'tbl'));
    });

    expect(json(after)).not.toEqual(json({ saved: [] }));
  });

  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    exactIt(`TABLE-80 blocks.update replaces the table data (${ctx})`, async () => {
      const b = await boot(table(ctx, 2, 2));
      const { after } = await expectExactUndo(b, async () => {
        await api(b).update('tbl', { content: [['x', 'y'], ['z', 'w']], withHeadings: true });
      });

      expect(json(after)).toContain('"withHeadings":true');
    });
  }

  exactIt('TABLE-81 block.call deleteRowWithCleanup (top)', async () => {
    const b = await boot(table('top', 3, 2));
    const { after } = await expectExactUndo(b, () => {
      tableCall(b, 'deleteRowWithCleanup', 1);
    });

    expect(json(after)).not.toContain('T10');
  });

  exactIt('TABLE-81 block.call deleteColumnWithCleanup (top)', async () => {
    const b = await boot(table('top', 2, 3));
    const { after } = await expectExactUndo(b, () => {
      tableCall(b, 'deleteColumnWithCleanup', 1);
    });

    expect(json(after)).not.toContain('T01');
  });

  exactIt('TABLE-87 late writes after undo/redo of a row delete (top)', async () => {
    const b = await boot(table('top', 3, 2));
    const { after } = await expectExactUndo(b, () => {
      tableCall(b, 'deleteRowWithCleanup', 1);
    }, {
      // A plain wait for the RAF tails (fillUnresolvedCellsAfterSync, persistRepairedIds).
      afterUndo: () => frames(8),
    });

    expect(json(after)).not.toContain('T10');
  });
});

describe('TABLE part 3: writes that must not be undo steps (jsdom)', { timeout: 30_000 }, () => {
  exactIt('TABLE-84 leaving read-only converts legacy cells without an undo step (top)', async () => {
    const b = await boot([P('before', 'before'), { id: 'tbl', type: 'table', data: { withHeadings: false, content: [['a', 'b']] } }, OUT], { readOnly: true });
    const readOnly = (b.editor as unknown as { readOnly: { toggle: (s: boolean) => Promise<unknown> } }).readOnly;

    await readOnly.toggle(false);
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const now = await expectNoStep(b, 'leave read-only');

    expect(json(now)).toContain('"a"');
    expect(json(now)).toContain('"b"');
  });

  for (const ctx of ['top', 'toggle'] as Ctx[]) {
    exactIt(`TABLE-85 render repairs ghost children without an undo step (${ctx})`, async () => {
      const blocks = table(ctx, 1, 2);
      const tbl = blocks.find(block => block.id === 'tbl');

      if (tbl === undefined) {
        throw new Error('no table');
      }
      tbl.content = [...(tbl.content ?? []), 'ghostEmpty', 'ghostFull'];
      const at = blocks.indexOf(tbl) + 3;

      blocks.splice(at, 0, P('ghostEmpty', '', 'tbl'), P('ghostFull', 'ghost text', 'tbl'));
      const b = await boot(blocks);
      const now = await expectNoStep(b, 'render repair');

      expect(json(now)).not.toContain('ghostEmpty');
      expect(json(now)).toContain('ghost text');
    });
  }
  // TABLE-86 is in the e2e spec: here the test-env saver invariant (saver.ts assertTreePlacement)
  // throws on the unparented holder before Table.save can repair it.
});

interface SyncManager {
  encodeStateAsUpdate: (sv?: Uint8Array) => Uint8Array;
  getStateVector: () => Uint8Array;
  applyRemoteUpdate: (u: Uint8Array) => void;
}

const managerOf = (b: Booted): SyncManager => b.editor.module.yjsManager as unknown as SyncManager;

describe('TABLE part 3: collab (jsdom)', { timeout: 30_000 }, () => {
  exactIt('TABLE-88 ids repaired after a peer writes a table without row/column ids are no local step (top)', async () => {
    const b = await boot(table('top', 2, 2));
    const manager = managerOf(b);
    const peer = new DocumentStore(new YBlockSerializer());
    const sync = (): void => {
      peer.applyRemoteUpdate(manager.encodeStateAsUpdate(peer.getStateVector()));
      manager.applyRemoteUpdate(peer.encodeStateAsUpdate(manager.getStateVector()));
    };

    sync();
    peer.updateBlockData('tbl', 'content', [
      [{ blocks: ['c00'] }, { blocks: ['c01'] }],
      [{ blocks: ['c10'] }, { blocks: ['c11'] }],
    ]);
    sync();
    await settle();
    await frames(12);
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const now = await expectNoStep(b, 'peer id repair');
    const cell = tableData(now).content[0][0];

    expect(typeof cell.id, 'the repair gave the cell a column id').toBe('string');
    expect(typeof cell.rowId, 'the repair gave the cell a row id').toBe('string');
  });

  exactIt('TABLE-89 local undo of add-row keeps a peer\'s added column (top)', async () => {
    const a = await boot(table('top', 2, 2));
    // B starts empty and takes A's document over the wire, so both share one Yjs history.
    const peerB = await boot([]);
    const sync = (): void => {
      const ma = managerOf(a);
      const mb = managerOf(peerB);

      mb.applyRemoteUpdate(ma.encodeStateAsUpdate(mb.getStateVector()));
      ma.applyRemoteUpdate(mb.encodeStateAsUpdate(ma.getStateVector()));
    };
    // Relays until both sides are quiet: stand-ins for padded cells land after the sync window.
    const pump = async (): Promise<void> => {
      for (let round = 0; round < 6; round++) {
        sync();
        await settle();
        await frames(12);
      }
    };
    const press = (b: Booted, attr: string): void => {
      const button = holderOf(b.root, 'tbl').querySelector<HTMLElement>(`[${attr}]`);

      if (button === null) {
        throw new Error(`no ${attr}`);
      }
      button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    };

    sync();
    await settle();
    sync();
    await settle();
    expect(await snapshot(peerB.editor, peerB.root), 'B shows A\'s document before the race').toEqual(await snapshot(a.editor, a.root));
    a.editor.module.yjsManager.stopCapturing();
    peerB.editor.module.yjsManager.stopCapturing();

    press(a, 'data-blok-table-add-row');
    await settle();
    a.editor.module.yjsManager.stopCapturing();
    press(peerB, 'data-blok-table-add-col');
    await settle();
    await pump();
    const converged = await snapshot(a.editor, a.root);

    expect(tableData(converged).content).toHaveLength(3);
    expect(tableData(converged).content[0]).toHaveLength(3);
    expect(converged, 'both editors agree after the race').toEqual(await snapshot(peerB.editor, peerB.root));

    a.editor.history.undo();
    await pump();
    const undone = await snapshot(a.editor, a.root);

    expect(tableData(undone).content, 'undo: the local row is gone').toHaveLength(2);
    expect(tableData(undone).content[0], 'undo: the peer column stays').toHaveLength(3);
    expect(undone, 'undo: both editors agree').toEqual(await snapshot(peerB.editor, peerB.root));
    expect(a.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);

    a.editor.history.redo();
    await pump();
    expect(await snapshot(a.editor, a.root), 'redo').toEqual(converged);

    a.editor.history.undo();
    await pump();
    expect(await snapshot(a.editor, a.root), 'undo after redo').toEqual(undone);
  });
});
