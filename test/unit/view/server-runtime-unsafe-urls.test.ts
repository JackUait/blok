// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultAgentActor } from '../../../src/mcp/actor';
import { isObject } from '../../../src/shared/type-guards';
import { invoke } from '../../../src/view/server-runtime';

const MCP = { pageTitles: 'off', sync: false, source: true, uploads: false, mode: 'stored', write: true };

const insertThroughMcp = async (block: Record<string, unknown>): Promise<Record<string, unknown>> => {
  const response: unknown = JSON.parse(await invoke('agentExecute', JSON.stringify({
    mcp: MCP,
    document: { blocks: [] },
    actor: defaultAgentActor('alice', 'Desktop'),
    batch: { commands: [{ name: 'block.insert', args: block }] },
  })));

  if (!isObject(response)) {
    throw new TypeError('agentExecute must return a JSON object.');
  }

  return response;
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('server runtime: script URLs in agent-written block data', () => {
  it.each<[string, Record<string, unknown>, string]>([
    ['an image url', { type: 'image', data: { url: 'javascript:alert(1)' } }, 'javascript:alert(1)'],
    ['an html data: image url', { type: 'image', data: { url: 'data:text/html,<script>alert(1)</script>' } }, 'data:text/html,<script>alert(1)</script>'],
    ['a video url', { type: 'video', data: { url: 'vbscript:msgbox(1)' } }, 'vbscript:msgbox(1)'],
    ['a bookmark url', { type: 'bookmark', data: { url: 'javascript:alert(1)' } }, 'javascript:alert(1)'],
    ['a bookmark image', { type: 'bookmark', data: { url: 'https://site.example', image: 'javascript:alert(2)' } }, 'javascript:alert(2)'],
  ])('refuses %s and stores nothing', async (_label, block, url) => {
    const response = await insertThroughMcp(block);

    expect(response).toMatchObject({
      result: { ok: false, error: { code: 'DATA_REJECTED', details: { reason: 'unsafe-url', url } } },
    });
    expect(response.document).toEqual({ blocks: [] });
  });

  it('stores an http image', async () => {
    const response = await insertThroughMcp({ type: 'image', data: { url: 'https://cdn.example/i.png' } });

    expect(response).toMatchObject({ result: { ok: true } });
  });
});
