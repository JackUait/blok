// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as agentRuntime from '../../../src/view/agent-runtime';
import { invoke } from '../../../src/view/server-runtime';

vi.mock('../../../src/view/agent-runtime', async (importOriginal) => {
  const original = await importOriginal<typeof agentRuntime>();

  return { ...original, createHeadlessAgentSetup: vi.fn(original.createHeadlessAgentSetup) };
});

const builds = vi.mocked(agentRuntime.createHeadlessAgentSetup);

const execute = async (id: string, setup: Record<string, unknown> = {}): Promise<unknown> => {
  const answer: unknown = JSON.parse(await invoke('agentExecute', JSON.stringify({
    actor: { id: 'agent', name: 'Agent', kind: 'agent' },
    document: { blocks: [{ id: 'p', type: 'paragraph', data: { text: 'Hello' } }] },
    batch: { commands: [{ name: 'block.insert', args: { id, type: 'paragraph', data: { text: 'New' }, position: 'end' } }] },
    ...setup,
  })));

  return answer;
};

describe('agentExecute contract', () => {
  beforeEach(() => {
    builds.mockClear();
  });

  it('is built once for calls with the same setup', async () => {
    const setup = { overrides: { quote: { hidden: true } } };

    expect(await execute('a', setup)).toMatchObject({ result: { ok: true } });
    expect(await execute('b', setup)).toMatchObject({ result: { ok: true } });
    expect(builds).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['overrides', { overrides: { paragraph: { hidden: true } } }, { result: { ok: false } }],
    ['services', { services: ['versionHistory'] }, { result: { ok: true } }],
    ['the runtime', { runtime: 'csharp-live' }, { result: { ok: true } }],
    ['comments', { comments: false }, { result: { ok: true } }],
  ])('is not shared across different %s', async (_name, setup, expected) => {
    await execute('a');
    builds.mockClear();

    expect(await execute('b', setup)).toMatchObject(expected);
    expect(builds).toHaveBeenCalledTimes(1);
    // The first setup still answers as before.
    expect(await execute('c')).toMatchObject({ result: { ok: true } });
  });

  it('keeps only the newest setups', async () => {
    const setupOf = (guidance: string): Record<string, unknown> => ({ overrides: { quote: { guidance } } });

    await execute('a', setupOf('first'));
    for (const guidance of ['1', '2', '3', '4']) {
      await execute('a', setupOf(guidance));
    }
    builds.mockClear();
    await execute('a', setupOf('4'));
    expect(builds).toHaveBeenCalledTimes(0);
    await execute('a', setupOf('first'));
    expect(builds).toHaveBeenCalledTimes(1);
  });

  it('refuses a bad custom tools file on every call', async () => {
    await execute('a');
    await expect(execute('a', { customTools: null })).rejects.toThrow();
    await expect(execute('a', { customTools: 7 })).rejects.toThrow();
    await expect(execute('b', { customTools: 7 })).rejects.toThrow();
  });
});
