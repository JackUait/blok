// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { invoke } from '../../../src/view/server-runtime';

type Answer = Record<string, unknown>;
type Block = { id: string; type: string; data: Record<string, unknown>; parent?: string; content?: string[] };

const mcp = { mode: 'live', write: true };
const actor = { id: 'agent:c', name: 'c', kind: 'agent' };
const revision = { now: 'l4', afterWrite: 'l5' };

const call = async (op: string, input: Record<string, unknown>): Promise<Answer> =>
  JSON.parse(await invoke(op, JSON.stringify({ mcp, actor, ...input }))) as Answer;

const paragraph = (id: string, text: string): Block => ({ id, type: 'paragraph', data: { text: [{ text }] } });
const database = (locked: boolean, form: Record<string, unknown> = {}, title = 'Plans'): Block => ({
  id: 'db', type: 'database', content: [],
  data: {
    title, activeViewId: 'v',
    schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0', ...(locked && { databaseLocked: true }) }],
    views: [{ id: 'v', name: 'Form', type: 'form', position: 'a0', sorts: [], filters: [], visibleProperties: [], form }],
  },
});

const FEW = [paragraph('a', 'one'), paragraph('b', 'two')];

/** What the room holds now, and what the step leaves. */
const STEPS: Array<[string, Block[], Block[]]> = [
  ['a plain edit', [...FEW, database(true)], [paragraph('a', 'old'), paragraph('b', 'two'), database(true)]],
  ['a move', [...FEW, database(true)], [...FEW].reverse().concat(database(true))],
  ['an unlock', [...FEW, database(true)], [...FEW, database(false)]],
  ['a lock', [...FEW, database(false)], [...FEW, database(true)]],
  ['a form made public', [...FEW, database(false)], [...FEW, database(false, { public: true })]],
  ['a locked database that goes away', [...FEW, database(true)], FEW],
  ['a public form that comes back', FEW, [...FEW, database(false, { public: true })]],
  ['a locked database that becomes text', [...FEW, database(true)], [...FEW, paragraph('db', 'gone')]],
  ['an unlock with another title', [...FEW, database(true)], [...FEW, database(false, {}, 'Other')]],
  ['a setting the person cannot be shown', [...FEW, database(false)], [...FEW, database(false, { public: 'yes' })]],
];

const APPROVALS: Array<[string, Record<string, unknown> | undefined]> = [
  ['nobody to ask', undefined],
  ['a client that can ask', { capabilities: { elicitation: {} }, clientName: 'Claude' }],
];

const changeBetween = (now: Block[], after: Block[]): { changed: Block[]; removed: string[]; root: string[] } => ({
  root: after.filter(block => block.parent === undefined).map(block => block.id),
  changed: after.filter(block => JSON.stringify(now.find(other => other.id === block.id)) !== JSON.stringify(block)),
  removed: now.filter(block => !after.some(other => other.id === block.id)).map(block => block.id),
});

describe('the approval of a live undo or redo', () => {
  // A write stamps its time, and two answers are compared.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const cases = STEPS.flatMap(([step, now, after]) => APPROVALS.flatMap(([who, approval]) =>
    (['history.undo', 'history.redo'] as const).map((name, index) => ({ step, who, name, now, after, approval, key: `${step}${who}${index}` }))));

  it.each(cases)('$name of $step with $who: the changed blocks give the answer the whole document gives', async ({ name, now, after, approval, key }) => {
    const batch = { commands: [{ name, args: {} }] };
    const document = { blocks: now };
    const read = await call('mcpRead', { document, view: {} });
    const steps = [{ blocks: after }];
    const list = name === 'history.undo' ? { past: steps, future: [] } : { past: [], future: steps };
    const at = (read.answer as { structuredContent: { revision: string } }).structuredContent.revision;
    const whole = await call('agentExecute', { document, revision, batch, approval, history: { ...list, revision: at } });

    await call('agentKeepDocument', { documentKey: key, document });
    const short = await call('agentExecute', { documentKey: key, revision, batch, approval, replay: changeBetween(now, after) });

    expect(short.ask).toEqual(whole.ask);
    expect(short.result).toEqual(whole.result);
    expect(short).not.toHaveProperty('document');
  });

  it('asks before an unlock, and runs once the person said yes', async () => {
    const batch = { commands: [{ name: 'history.undo', args: {} }] };
    const input = { documentKey: 'yes', revision, batch, replay: { changed: [database(false)], removed: [], root: ['db'] } };
    const approval = { capabilities: { elicitation: {} }, clientName: 'Claude' };

    await call('agentKeepDocument', { documentKey: 'yes', document: { blocks: [database(true)] } });
    const asked = await call('agentExecute', { ...input, approval });
    const { key } = asked.ask as { key: string };
    const agreed = await call('agentExecute', { ...input, approval: { ...approval, replies: { [key]: { action: 'accept', content: { unlock: true } } } } });

    expect(asked).not.toHaveProperty('result');
    expect((await call('agentExecute', input)).result).toMatchObject({ ok: false, error: { code: 'APPROVAL_REQUIRED' } });
    expect(agreed.ask ?? agreed.result).toMatchObject({ ok: true });
  });

  it('leaves the kept document as it is', async () => {
    const batch = { commands: [{ name: 'history.undo', args: {} }] };

    await call('agentKeepDocument', { documentKey: 'same', document: { blocks: FEW } });
    const before = await call('mcpRead', { documentKey: 'same', view: { detail: 'full' } });

    await call('agentExecute', { documentKey: 'same', revision, batch, replay: { changed: [paragraph('a', 'old')], removed: ['b'], root: ['a'] } });

    expect(await call('mcpRead', { documentKey: 'same', view: { detail: 'full' } })).toEqual(before);
  });

  const nested = (order: string[], extra: Block[] = []): Block[] => [
    paragraph('a', 'one'),
    { id: 't', type: 'toggle', data: { text: [{ text: 'open' }] }, content: order },
    ...order.map(id => ({ ...paragraph(id, `in ${id}`), parent: 't' })),
    ...extra,
  ];
  const LEFT: Array<[string, Block[], Block[], Record<string, unknown>]> = [
    ['an edit', FEW, [paragraph('a', 'old'), paragraph('b', 'two')], {}],
    ['another root order', FEW, [...FEW].reverse(), {}],
    ['another order in a toggle', nested(['x', 'y', 'z']), nested(['z', 'x', 'y']), {}],
    ['a block taken out of a toggle', nested(['x', 'y']), nested(['x'], [paragraph('y', 'in y')]), {}],
    ['a block that comes back', nested(['x']), nested(['x', 'y'], [paragraph('b', 'two')]), {}],
    ['a block that goes away', nested(['x', 'y'], FEW.slice(1)), nested(['x']), {}],
    ['another title', FEW, FEW, { title: 'Before', icon: { type: 'emoji', value: '\u{1F4A1}' } }],
  ];

  it.each(LEFT.map(([step, now, after, page]) => ({ step, now, after, page })))('keeps the document after $step, as if it had been sent', async ({ step, now, after, page }) => {
    const batch = { commands: [{ name: 'history.undo', args: {} }] };
    const [from, to] = [`from ${step}`, `to ${step}`];

    await call('agentKeepDocument', { documentKey: from, document: { title: 'Now', blocks: now } });
    const undone = await call('agentExecute', { documentKey: from, nextDocumentKey: to, revision, batch, replay: { ...changeBetween(now, after), page } });
    const document = { ...page, blocks: after };
    const view = { detail: 'full' };
    const write = { batch: { commands: [{ name: 'text.insert', args: { id: 'a', at: 0, text: 'x' } }] } };
    const stored = { mcp: { ...mcp, mode: 'stored' } };

    expect(undone).toMatchObject({ kept: true, result: { ok: true } });
    expect(await call('mcpRead', { documentKey: to, view })).toEqual(await call('mcpRead', { document, view }));
    const [short, whole] = [await call('agentExecute', { ...stored, documentKey: to, ...write }), await call('agentExecute', { ...stored, document, ...write })];

    expect(short.document).toEqual(whole.document);
    expect(short.result).toEqual(whole.result);
  });

  it.each([
    ['a parent that is not there', [{ ...paragraph('a', 'one'), parent: 'gone' }, FEW[1]], ['b']],
    ['a child that names no parent', [{ ...paragraph('a', 'one'), content: ['b'] }, FEW[1]], ['a', 'b']],
    ['a block the loader repairs', [{ ...paragraph('a', 'one'), data: { text: 'plain' } }, FEW[1]], ['a', 'b']],
  ] as Array<[string, Block[], string[]]>)('does not keep a document with %s', async (name, after, root) => {
    const batch = { commands: [{ name: 'history.undo', args: {} }] };

    await call('agentKeepDocument', { documentKey: `bad ${name}`, document: { blocks: FEW } });
    const undone = await call('agentExecute', { documentKey: `bad ${name}`, nextDocumentKey: `not ${name}`, revision, batch, replay: { ...changeBetween(FEW, after), root } });

    expect(undone.result).toMatchObject({ ok: true });
    expect(undone).not.toHaveProperty('kept');
    expect(await call('mcpRead', { documentKey: `not ${name}`, view: {} })).toEqual({ documentNotKept: true });
  });

  it('refuses a step that brings back a block no document may hold, as the whole document does', async () => {
    const deep = Array.from({ length: 60 }).reduce<unknown>(value => ({ a: value }), 'end');
    const after = [...FEW, { ...paragraph('deep', 'x'), data: { text: [{ text: 'x' }], deep } }];
    const batch = { commands: [{ name: 'history.undo', args: {} }] };

    await call('agentKeepDocument', { documentKey: 'flat', document: { blocks: FEW } });
    const undone = await call('agentExecute', { documentKey: 'flat', nextDocumentKey: 'too deep', revision, batch, replay: changeBetween(FEW, after) });

    expect(undone).toMatchObject({ result: { ok: false, error: { code: 'INVALID_ARGS' } }, writes: true, save: false });
    expect(undone).not.toHaveProperty('kept');
  });

  it('says that the call writes', async () => {
    const batch = { commands: [{ name: 'history.undo', args: {} }] };

    await call('agentKeepDocument', { documentKey: 'writes', document: { blocks: FEW } });
    expect(await call('agentExecute', { documentKey: 'writes', revision, batch, replay: changeBetween(FEW, FEW.slice(1)) }))
      .toMatchObject({ result: { ok: true }, writes: true });
  });
});
