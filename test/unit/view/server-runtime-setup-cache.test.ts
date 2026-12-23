// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as toolManifest from '../../../src/shared/tool-manifest';
import * as agentRuntime from '../../../src/view/agent-runtime';
import { invoke } from '../../../src/view/server-runtime';

vi.mock('../../../src/view/agent-runtime', async (importOriginal) => {
  const original = await importOriginal<typeof agentRuntime>();

  return { ...original, createHeadlessAgentSetup: vi.fn(original.createHeadlessAgentSetup) };
});

vi.mock('../../../src/shared/tool-manifest', async (importOriginal) => {
  const original = await importOriginal<typeof toolManifest>();

  return { ...original, buildToolManifest: vi.fn(original.buildToolManifest) };
});

const manifests = vi.mocked(toolManifest.buildToolManifest);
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

const mcpExecute = async (mcp: Record<string, unknown>, data: Record<string, unknown> = { text: 'New' }, type = 'paragraph'): Promise<unknown> => {
  const answer: unknown = JSON.parse(await invoke('agentExecute', JSON.stringify({
    actor: { id: 'agent', name: 'Agent', kind: 'agent' },
    document: { blocks: [{ id: 'p', type: 'paragraph', data: { text: 'Hello' } }] },
    batch: { commands: [{ name: 'block.insert', args: { type, data, position: 'end' } }] },
    mcp,
  })));

  return answer;
};

describe('an MCP handle\'s contract', () => {
  beforeEach(() => {
    builds.mockClear();
  });

  it('is built once for calls with the same start options', async () => {
    const options = { mode: 'stored', write: true, overrides: { quote: { hidden: true } } };

    expect(await mcpExecute(options)).toMatchObject({ result: { ok: true } });
    expect(await mcpExecute(options)).toMatchObject({ result: { ok: true } });
    // The grant shapes the call, not the contract.
    expect(await mcpExecute({ ...options, write: false })).toMatchObject({ result: { ok: false } });
    expect(builds).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['mode', { mode: 'live' }],
    ['overrides', { overrides: { quote: { guidance: 'Short.' } } }],
    ['manifest', { manifest: { formatVersion: 1, blocks: [], inlineTools: [], tunes: [] } }],
    ['page titles', { pageTitles: 'page-map' }],
    ['rich text fields', { richTextFields: { custom: ['body'] } }],
    ['sync', { sync: true }],
    ['source', { source: true }],
    ['uploads', { uploads: true }],
    ['comments', { comments: false }],
    ['media origins', { mediaOrigins: ['https://cdn.example'] }],
  ])('is not shared across a different %s', async (_name, change) => {
    const base = { mode: 'stored' };

    await mcpExecute(base);
    builds.mockClear();
    await mcpExecute({ ...base, ...change });
    expect(builds).toHaveBeenCalledTimes(1);
  });

  it('shares one tool manifest between the listing and both modes', async () => {
    const options = { overrides: { quote: { guidance: 'Shared.' } } };
    const surface = await invoke('mcpSurface', JSON.stringify(options));

    manifests.mockClear();
    expect(await invoke('mcpSurface', JSON.stringify({ overrides: { quote: { guidance: 'Other.' } } }))).not.toBe(surface);
    expect(manifests).toHaveBeenCalledTimes(1);

    manifests.mockClear();
    expect(await invoke('mcpSurface', JSON.stringify(options))).toBe(surface);
    await mcpExecute({ ...options, mode: 'stored' });
    await mcpExecute({ ...options, mode: 'live' });
    expect(manifests).toHaveBeenCalledTimes(1);
  });

  it('keeps each handle to its own media origins', async () => {
    const image = { url: 'https://cdn.example/a.png' };

    expect(await mcpExecute({ mode: 'stored', write: true, mediaOrigins: ['https://cdn.example'] }, image, 'image')).toMatchObject({ result: { ok: true } });
    expect(await mcpExecute({ mode: 'stored', write: true, mediaOrigins: ['https://other.example'] }, image, 'image')).toMatchObject({ result: { ok: false } });
  });
});
