// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultAgentActor } from '../../../src/mcp/actor';
import { isObject } from '../../../src/shared/type-guards';
import { invoke } from '../../../src/view/server-runtime';

const MCP = { pageTitles: 'off', sync: false, source: true, uploads: false, mode: 'stored', write: true };

const execute = async (document: Record<string, unknown>, command: Record<string, unknown>): Promise<Record<string, unknown>> => {
  const response: unknown = JSON.parse(await invoke('agentExecute', JSON.stringify({
    mcp: MCP,
    document,
    actor: defaultAgentActor('alice', 'Desktop'),
    batch: { commands: [command] },
  })));

  if (!isObject(response)) {
    throw new TypeError('agentExecute must return a JSON object.');
  }

  return response;
};

const insertThroughMcp = (block: Record<string, unknown>): Promise<Record<string, unknown>> =>
  execute({ blocks: [] }, { name: 'block.insert', args: block });

// A document saved before the gate: it already holds script URLs.
const LEGACY = { blocks: [
  { id: 'db', type: 'database', content: ['r1', 'r2'], data: {
    schema: [
      { id: 't', name: 'Name', type: 'title', position: 'a0' },
      { id: 'f', name: 'Files', type: 'files', position: 'a1' },
      { id: 'u', name: 'Link', type: 'url', position: 'a2' },
      { id: 'x', name: 'Note', type: 'text', position: 'a3' },
    ],
    views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [] }],
    activeViewId: 'v1',
  } },
  { id: 'r1', type: 'database-row', parent: 'db', data: {
    properties: { t: 'One', f: [{ id: '1', name: 'a', url: 'javascript:legacy' }], u: 'javascript:oldlink' }, position: 'a0',
  } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Two' }, position: 'a1' } },
  { id: 'db2', type: 'database', content: [], data: {
    schema: [{ id: 't2', name: 'Name', type: 'title', position: 'a0' }, { id: 'f2', name: 'Files', type: 'files', position: 'a1' }],
    views: [{ id: 'v2', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [] }],
    activeViewId: 'v2',
  } },
  { id: 'bm', type: 'bookmark', data: { url: 'javascript:legacy', title: 'Old' } },
  { id: 'tg', type: 'toggle', content: ['im'], data: { text: 'T' } },
  { id: 'im', type: 'image', parent: 'tg', data: { url: 'javascript:legacy' } },
] };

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

describe('server runtime: a document that already holds script URLs', () => {
  it.each<[string, Record<string, unknown>]>([
    ['renaming the row', { name: 'database.setRowValues', args: { id: 'db', rowId: 'r1', values: { t: 'Renamed' } } }],
    ['setting another cell', { name: 'database.setRowValues', args: { id: 'db', rowId: 'r1', values: { x: 'hi' } } }],
    ['duplicating the files property', { name: 'database.duplicateProperty', args: { id: 'db', propertyId: 'f' } }],
    ['duplicating the url property', { name: 'database.duplicateProperty', args: { id: 'db', propertyId: 'u' } }],
    ['moving the row to another database', { name: 'database.moveRowTo', args: { id: 'db', rowId: 'r1', databaseId: 'db2' } }],
    ['duplicating the row', { name: 'database.duplicateRow', args: { id: 'db', rowId: 'r1' } }],
    ['duplicating the bookmark', { name: 'block.duplicate', args: { id: 'bm' } }],
    ['duplicating a toggle with the image inside', { name: 'block.duplicate', args: { id: 'tg' } }],
  ])('stays editable: %s', async (_label, command) => {
    expect(await execute(LEGACY, command)).toMatchObject({ result: { ok: true } });
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['a url cell', { name: 'database.setRowValues', args: { id: 'db', rowId: 'r2', values: { u: 'javascript:alert(1)' } } }, 'javascript:alert(1)'],
    ['the url cell of a new row', { name: 'database.addRow', args: { id: 'db', values: { u: 'javascript:alert(1)' } } }, 'javascript:alert(1)'],
    ['a new file next to the stored one', {
      name: 'database.setRowValues',
      args: { id: 'db', rowId: 'r1', values: { f: [{ id: '1', name: 'a', url: 'javascript:legacy' }, { id: '2', name: 'b', url: 'javascript:new' }] } },
    }, 'javascript:new'],
  ])('refuses a new script URL in %s and stores nothing', async (_label, command, url) => {
    const response = await execute(LEGACY, command);

    expect(response).toMatchObject({
      result: { ok: false, error: { code: 'DATA_REJECTED', details: { reason: 'unsafe-url', url } } },
    });
    expect(JSON.stringify(response.document)).not.toContain(url);
  });
});
