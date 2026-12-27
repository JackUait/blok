// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { invoke } from '../../../src/view/server-runtime';

type Answer = Record<string, unknown>;

const mcp = { mode: 'stored', write: true };
const actor = { id: 'agent:c', name: 'c', kind: 'agent' };
const document = { blocks: [{ id: 'a', type: 'paragraph', data: { text: 'one' } }] };

const call = async (op: string, input: Record<string, unknown>): Promise<Answer> =>
  JSON.parse(await invoke(op, JSON.stringify({ mcp, actor, ...input }))) as Answer;

const insert = (text: string): Record<string, unknown> => ({ commands: [{ name: 'text.insert', args: { id: 'a', at: 0, text } }] });
const history = (name: string): Record<string, unknown> => ({ commands: [{ name, args: {} }] });

describe('a document the engine keeps', () => {
  // A write stamps its time, and two answers are compared.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks for a document it does not hold', async () => {
    await expect(call('mcpRead', { documentKey: 'never-sent', view: {} })).resolves.toEqual({ documentNotKept: true });
    await expect(call('agentExecute', { documentKey: 'never-sent', batch: insert('x') })).resolves.toEqual({ documentNotKept: true });
  });

  it('reads the same with only its key', async () => {
    const whole = await call('mcpRead', { documentKey: 'read', document, history: {}, view: { detail: 'full' } });

    await expect(call('mcpRead', { documentKey: 'read', view: { detail: 'full' } })).resolves.toEqual(whole);
  });

  it('answers what a call with the whole document answers, and only what changed of it', async () => {
    const first = await call('agentExecute', { documentKey: 'w0', nextDocumentKey: 'w1', document, history: {}, batch: insert('two ') });
    const second = await call('agentExecute', { documentKey: 'w1', nextDocumentKey: 'w2', batch: insert('three ') });
    const whole = await call('agentExecute', { document: first.document, history: first.history, batch: insert('three ') });

    expect(second.result).toEqual(whole.result);
    expect(second.document).toEqual(whole.document);
    expect(second.historySteps).toMatchObject({ past: [{ past: 0 }, 'before'], future: [] });
    expect(second).not.toHaveProperty('history');

    const undone = await call('agentExecute', { documentKey: 'w2', nextDocumentKey: 'w3', batch: history('history.undo') });

    expect(undone.document).toEqual(first.document);
    expect(undone.historySteps).toMatchObject({ past: [{ past: 0 }], future: ['before'] });
  });

  it('takes a document before the first call on it, and then answers only what that call changed', async () => {
    const loaded = { blocks: [{ id: 'a', type: 'paragraph', data: { text: [{ text: 'one' }] } }] };

    await expect(call('agentKeepDocument', { documentKey: 'k0', document: loaded })).resolves.toEqual({});
    const written = await call('agentExecute', { documentKey: 'k0', nextDocumentKey: 'k1', batch: insert('two ') });
    const whole = await call('agentExecute', { document: loaded, history: {}, batch: insert('two ') });

    expect(written.document).toEqual(whole.document);
    expect(written.historySteps).toMatchObject({ past: ['before'], future: [] });
  });

  it('does not write out the whole document of a live room, whose host never asks if it has the text', async () => {
    const long = { blocks: [{ id: 'a', type: 'paragraph', data: { text: [{ text: 'x'.repeat(9000) }] } }, { id: 'b', type: 'paragraph', data: { text: [{ text: 'y'.repeat(9000) }] } }] };
    const input = (key: string, mode: string): string => JSON.stringify({ mcp: { mode, write: true }, actor: { id: 'agent:c', name: 'c', kind: 'agent' }, documentKey: key, document: long });
    const wholeTexts = async (key: string, mode: string): Promise<number> => {
      const text = input(key, mode);
      const write = JSON.stringify.bind(JSON);
      const lengths: number[] = [];
      const stringify = vi.spyOn(JSON, 'stringify').mockImplementation((value: unknown) => {
        const written = write(value);

        // `undefined` has no text.
        lengths.push((written as string | undefined)?.length ?? 0);

        return written;
      });

      await invoke('agentKeepDocument', text);
      stringify.mockRestore();

      return lengths.filter(length => length > 18000).length;
    };

    await expect(wholeTexts('text0', 'stored')).resolves.toBe(1);
    await expect(wholeTexts('text1', 'live')).resolves.toBe(0);
  });

  it('gives back a document it had to repair', async () => {
    const broken = { blocks: [{ id: 'a', type: 'paragraph', data: { text: 'one' }, parent: 'gone' }] };

    await call('agentKeepDocument', { documentKey: 'r0', document: broken });
    const written = await call('agentExecute', { documentKey: 'r0', nextDocumentKey: 'r1', batch: insert('two ') });
    const whole = await call('agentExecute', { document: broken, history: {}, batch: insert('two ') });

    expect(written.history).toEqual(whole.history);
  });

  it('leaves the state of a call the host could not save', async () => {
    await call('agentExecute', { documentKey: 's0', nextDocumentKey: 's1', document, history: {}, batch: insert('lost ') });
    const again = await call('agentExecute', { documentKey: 's0', nextDocumentKey: 's2', batch: insert('saved ') });

    expect(again.document).toMatchObject({ blocks: [{ data: { text: [{ text: 'saved one' }] } }] });
  });

  it('answers a batch that changed nothing with no document', async () => {
    await call('agentExecute', { documentKey: 'n0', nextDocumentKey: 'n1', document, history: {}, batch: insert('two ') });
    const read = await call('agentExecute', { documentKey: 'n1', nextDocumentKey: 'n2', batch: { commands: [{ name: 'doc.read', args: {} }] } });
    const refused = await call('agentExecute', { mcp: { ...mcp, write: false }, documentKey: 'n1', nextDocumentKey: 'n3', batch: insert('x') });

    expect(read).toMatchObject({ unchanged: true, save: false, result: { ok: true } });
    expect(refused).toMatchObject({ unchanged: true, save: false, result: { ok: false, error: { code: 'READ_ONLY' } } });
    expect(read).not.toHaveProperty('document');
    expect(refused).not.toHaveProperty('document');
  });

  it('keeps the document of a live room without steps, since the room holds those', async () => {
    const live = { mcp: { mode: 'live', write: true } };
    const written = await call('agentExecute', { ...live, documentKey: 'l0', nextDocumentKey: 'l1', document, batch: insert('two ') });
    const next = { ...live, documentKey: 'l1', nextDocumentKey: 'l2' };
    const read = await call('agentExecute', { ...next, batch: { commands: [{ name: 'doc.read', args: {} }] } });
    const undone = await call('agentExecute', { ...next, batch: history('history.undo') });
    const again = await call('agentExecute', { ...next, batch: insert('three ') });

    expect(written.document).toMatchObject({ blocks: [{ data: { text: [{ text: 'two one' }] } }] });
    expect(read).toMatchObject({ unchanged: true, result: { ok: true } });
    expect(undone).toMatchObject({ result: { ok: false, error: { code: 'NOTHING_TO_UNDO' } } });
    expect(again.document).toMatchObject({ blocks: [{ data: { text: [{ text: 'three two one' }] } }] });
    expect(again).not.toHaveProperty('historySteps');
  });

  it('keeps no steps for a host that runs a batch in its own room', async () => {
    const room = { mcp: undefined, runtime: 'csharp-live' };
    const written = await call('agentExecute', { ...room, documentKey: 'h0', nextDocumentKey: 'h1', document, batch: insert('two ') });
    const next = { ...room, documentKey: 'h1', nextDocumentKey: 'h2' };
    const read = await call('agentExecute', { ...next, batch: { commands: [{ name: 'doc.read', args: {} }] } });
    const undone = await call('agentExecute', { ...next, batch: history('history.undo') });
    const again = await call('agentExecute', { ...next, batch: insert('three ') });
    const whole = await call('agentExecute', { ...room, document: written.document, batch: insert('three ') });

    expect(written).not.toHaveProperty('history');
    expect(read).toMatchObject({ unchanged: true, result: { ok: true } });
    expect(undone).toMatchObject({ result: { ok: false, error: { code: 'NOTHING_TO_UNDO' } } });
    expect(again).toEqual(whole);
  });

  it('refuses undo past a write to another document', async () => {
    await call('agentExecute', { documentKey: 'o0', nextDocumentKey: 'o1', document, history: {}, batch: insert('two ') });
    const undone = await call('agentExecute', { documentKey: 'o2', documentFrom: 'o1', nextDocumentKey: 'o3', batch: history('history.undo') });

    expect(undone).toMatchObject({ result: { ok: false, error: { code: 'UNDO_OTHER_DOCUMENT' } } });
  });

  describe('counts what the undo steps hold', () => {
    const large = 1_900_000;
    const paragraph = (id: string, text: string): Record<string, unknown> => ({ id, type: 'paragraph', data: { text } });
    const replace = (from: string, to: string, fill: string): Record<string, unknown> => ({ commands: [
      { name: 'block.delete', args: { id: from } },
      { name: 'block.insert', args: { id: to, type: 'paragraph', data: { text: [{ text: fill.repeat(large) }] } } },
    ] });
    /** Whether the engine still holds another document after two writes to one of 1.9 million characters. */
    const holdsOther = async (name: string, writes: Array<Record<string, unknown>>): Promise<boolean> => {
      const wide = { blocks: [paragraph('a', 'one'), paragraph('l', 'a'.repeat(large))] };

      await call('mcpRead', { documentKey: `${name}-other`, document, history: {}, view: {} });
      await writes.reduce<Promise<number>>(async (last, batch) => {
        const at = await last;
        const sent = at === 0 ? { document: wide, history: {} } : {};
        const written = await call('agentExecute', { documentKey: `${name}${at}`, nextDocumentKey: `${name}${at + 1}`, ...sent, batch });

        expect(written).toMatchObject({ result: { ok: true } });

        return at + 1;
      }, Promise.resolve(0));

      return !('documentNotKept' in await call('mcpRead', { documentKey: `${name}-other`, view: {} }));
    };

    it('when each step holds a text of its own', async () => {
      await expect(holdsOther('own', [replace('l', 'm', 'b'), replace('m', 'n', 'c')])).resolves.toBe(false);
    });

    it('but not the blocks a step shares with the document', async () => {
      await expect(holdsOther('shared', [insert('two '), insert('three ')])).resolves.toBe(true);
    });

    it('nor steps that are gone', async () => {
      await expect(holdsOther('gone', [replace('l', 'm', 'b'), history('history.undo'), insert('two ')])).resolves.toBe(true);
    });
  });
});
