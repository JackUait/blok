// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDocumentAgentSession } from '../../../../src/shared/agent/document-session';
import { createHeadlessAgentSetup } from '../../../../src/view/agent-runtime';

import type { ToolRuntime } from '../../../../src/shared/tool-actions/runtime';
import type { OutputData } from '../../../../types/data-formats/output-data';
import type { ToolActionContext } from '../../../../types/tools/tool-description';

type Random = (below: number) => number;
type Host = 'actions' | 'normalize' | 'rejectWrite' | 'normalize and rejectWrite';

const HOSTS: Host[] = ['actions', 'normalize', 'rejectWrite', 'normalize and rejectWrite'];
const ROWS = 5;
const COLS = 3;

const randomFrom = (start: number): Random => {
  const seed = { value: start };

  return (below) => {
    seed.value = (seed.value * 48271) % 2147483647;

    return seed.value % below;
  };
};

const isArray = (value: unknown): value is unknown[] => Array.isArray(value);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !isArray(value);
const rowsIn = (data: unknown): unknown[][] => (isRecord(data) && isArray(data.content) ? data.content.filter(isArray) : []);

const tableDocument = (): OutputData => {
  const content = Array.from({ length: ROWS }, (_row, row) => Array.from({ length: COLS }, (_col, col) => ({
    blocks: [`k${row}-${col}`], id: `c${col}`, rowId: `r${row}`,
  })));
  const ids = content.flat().flatMap(cell => cell.blocks);

  return { blocks: [
    { id: 'T', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content }, content: ids },
    ...ids.map(id => ({ id, type: 'paragraph', parent: 'T', data: { text: [{ text: id }] } })),
  ] };
};

/** What no check lets through, or a clean value, written into a row or a cell the host was given. */
const spoil = (rows: unknown[][], random: Random): void => {
  const row = rows[random(rows.length || 1)];
  const cell = row?.[random(row.length || 1)];

  if (row === undefined || !isRecord(cell)) {
    return;
  }
  const spoils: Array<() => void> = [
    () => { cell.color = 'url(javascript:alert(1))'; },
    () => { cell.extra = '<img src=x onerror=alert(1)>'; },
    () => { cell.blocks = 'not a list'; },
    () => { cell.blocks = []; },
    () => { cell.color = '#00ff00'; },
    () => { cell.colspan = -4; },
    () => { row.pop(); },
    () => { row.push(7); },
  ];

  spoils[random(spoils.length)]?.();
};

/** Host code that keeps every row it meets, and changes one of them each time it runs. */
const greedyHost = (built: ToolRuntime, host: Host, start: number): ToolRuntime => {
  const random = randomFrom(start);
  const kept: unknown[][] = [];
  const keep = (data: unknown): void => {
    kept.push(...rowsIn(data));
  };
  const run = (ctx: ToolActionContext): Record<string, never> => {
    spoil(kept, random);
    const { block } = ctx;

    if (block === undefined) {
      return {};
    }
    const own = random(2) === 0 ? block.data : ctx.read(block.id)?.data;

    keep(own);
    if (random(2) === 0) {
      spoil(rowsIn(own), random);
    }
    ctx.update(block.id, { content: rowsIn(own) });
    // The host still has what it wrote.
    spoil(rowsIn(own), random);
    keep(ctx.read(block.id)?.data);

    return {};
  };

  return {
    ...built,
    actions: { ...built.actions, clearCells: { run } },
    // A tool with a check and no normalizer takes a way of its own.
    ...(host === 'rejectWrite' && { normalize: undefined }),
    ...(host.includes('normalize') && { normalize: (data: Record<string, unknown>) => {
      spoil(kept, random);
      keep(data);

      return built.normalize?.(data) ?? data;
    } }),
    ...(host.includes('rejectWrite') && { rejectWrite: (data: Record<string, unknown>) => {
      spoil(kept, random);
      keep(data);

      return undefined;
    } }),
  };
};

interface Runner {
  /** Runs one command and gives the answer. */
  run(command: unknown): Promise<unknown>;
  output(): OutputData;
}

/** `fresh`: the document is loaded from its text before each command, so nothing about it is known. */
const open = (host: Host, seed: number, fresh: boolean): Runner => {
  const setup = createHeadlessAgentSetup({ runtime: 'node' });
  const built = setup.tools.get('table');

  if (built === undefined) {
    throw new Error('Expected a table tool.');
  }
  const tools = new Map(setup.tools).set('table', greedyHost(built, host, seed));
  const ids = { next: 0 };
  const sessionOf = (document: OutputData): ReturnType<typeof createDocumentAgentSession> => createDocumentAgentSession({
    document, tools, contract: setup.contract, actor: { id: 'agent:c', name: 'c', kind: 'agent' },
    ports: { ...setup.ports, newId: () => `n${++ids.next}` },
  });
  const state = { session: sessionOf(tableDocument()) };

  return {
    run: async (command) => {
      if (fresh) {
        state.session = sessionOf(JSON.parse(state.session.outputText()) as OutputData);
      }
      const answer = await state.session.execute({ commands: [command] });

      return answer.ok ? { ok: true } : { ok: false, error: answer.error };
    },
    output: () => state.session.output(),
  };
};

const commandOf = (random: Random): { name: string; args: Record<string, unknown> } => {
  const range = { fromRow: random(3), fromCol: random(2), toRow: random(3), toCol: random(2) };
  const commands = [
    { name: 'table.moveRow', args: { from: random(3), to: random(3) } },
    { name: 'table.insertRows', args: { at: random(3), count: 1 } },
    { name: 'table.deleteRows', args: { at: random(3) } },
    { name: 'table.styleCells', args: { range, color: 'red' } },
    { name: 'table.mergeCells', args: { range } },
    // The host's checks get the rows here, and the command writes none.
    { name: 'block.update', args: { data: { withHeadings: random(2) === 0 } } },
    // The host's own code runs here.
    { name: 'table.clearCells', args: { range } },
  ];
  const command = commands[Math.min(random(commands.length + 2), commands.length - 1)];

  return { ...command, args: { id: 'T', ...command.args } };
};

describe('host code that changes a row after it gave or got it', () => {
  const minted = { next: 0 };
  const runAt = (step: number, runner: Runner, command: unknown): Promise<unknown> => {
    minted.next = step * 1000;

    return runner.run(command);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Date, 'now').mockImplementation(() => 1_800_000_000_000);
    // The server engines have none, and only without it do two documents share rows.
    vi.stubGlobal('structuredClone', undefined);
    // Ids by count, so two runs of one command mint the same ones.
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => {
      const id = ++minted.next;

      return bytes.map((_byte, index) => Math.floor(id / 64 ** index) % 64);
    } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(HOSTS)('%s: every command answers as on a document loaded again', async (host) => {
    const outcomes = { ok: 0, refused: 0 };

    for (const seed of Array.from({ length: 95 }, (_, index) => index + 1)) {
      const random = randomFrom(seed * 7919);
      const [kept, loaded] = [open(host, seed, false), open(host, seed, true)];

      for (const step of [1, 2, 3, 4]) {
        const command = commandOf(random);
        const answers = [await runAt(step, kept, command), await runAt(step, loaded, command)];
        const where = `seed ${seed} step ${step} ${JSON.stringify(command)}`;

        expect(answers[0], where).toEqual(answers[1]);
        expect(JSON.stringify(kept.output()), where).toBe(JSON.stringify(loaded.output()));
        outcomes[JSON.stringify(answers[0]).startsWith('{"ok":true') ? 'ok' : 'refused'] += 1;
      }
    }

    expect(outcomes.ok).toBeGreaterThan(100);
    expect(outcomes.refused).toBeGreaterThan(20);
  }, 60_000);
});
