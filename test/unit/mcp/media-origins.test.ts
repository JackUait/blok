// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Caller } from '../../../src/mcp/dispatcher';
import type { BlokMcpOptions } from '../../../src/mcp/options';
import { assembleMcp, type AssembledMcp } from '../../../src/mcp/server';

const caller: Caller = { principal: 'alice', clientName: 'media', scopes: null };
const GOOD = 'https://cdn.example.com/a.png';
const BAD = 'https://evil.example/x.png';

describe('blok-mcp mediaOrigins', () => {
  const state: { dir: string; mcp?: AssembledMcp } = { dir: '' };

  const start = (extra: Partial<BlokMcpOptions> = {}): AssembledMcp => {
    state.mcp = assembleMcp({ transport: { kind: 'stdio' }, auth: { kind: 'none' }, source: { kind: 'files', dir: state.dir }, ...extra });

    return state.mcp;
  };

  const execute = async (mcp: AssembledMcp, commands: unknown[]): Promise<Record<string, unknown>> => {
    const opened = await mcp.dispatch('blok_open', { documentId: 'doc', write: true }, caller);
    const outcome = await mcp.dispatch('blok_execute', { handle: opened.structuredContent.handle, commands }, caller);

    return outcome.structuredContent;
  };

  const savedTypes = (): string[] =>
    (JSON.parse(readFileSync(join(state.dir, 'doc.json'), 'utf-8')) as { blocks: Array<{ type: string }> }).blocks.map(block => block.type);

  beforeEach(() => {
    vi.clearAllMocks();
    state.dir = mkdtempSync(join(tmpdir(), 'blok-mcp-media-'));
    writeFileSync(join(state.dir, 'doc.json'), JSON.stringify({ blocks: [{ id: 'img', type: 'image', data: { url: GOOD } }] }));
  });

  afterEach(async () => {
    await state.mcp?.stop();
    state.mcp = undefined;
    rmSync(state.dir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('refuses an image from an origin the host does not list, and saves nothing', async () => {
    const outcome = await execute(start({ mediaOrigins: ['https://cdn.example.com'] }), [
      { name: 'block.insert', args: { type: 'image', data: { url: BAD } } },
    ]);

    expect(outcome).toMatchObject({ ok: false, error: { code: 'DATA_REJECTED', details: { reason: 'media-url', url: BAD } } });
    expect(savedTypes()).toEqual(['image']);
  });

  it('keeps an image from a listed origin', async () => {
    const outcome = await execute(start({ mediaOrigins: ['https://cdn.example.com'] }), [
      { name: 'block.insert', args: { type: 'image', data: { url: GOOD } } },
    ]);

    expect(outcome).toMatchObject({ ok: true });
    expect(savedTypes()).toEqual(['image', 'image']);
  });

  it('refuses an image inside inline HTML', async () => {
    const outcome = await execute(start({ mediaOrigins: ['https://cdn.example.com'] }), [
      { name: 'block.insert', args: { type: 'paragraph', data: { text: [{ text: 'x ' }, { embed: { html: `<img src="${BAD}">` } }] } } },
    ]);

    expect(outcome).toMatchObject({ ok: false, error: { code: 'DATA_REJECTED', details: { reason: 'media-url', url: BAD } } });
  });

  it('checks nothing without the option', async () => {
    expect(await execute(start(), [{ name: 'block.insert', args: { type: 'image', data: { url: BAD } } }])).toMatchObject({ ok: true });
  });

  it('refuses to copy a file from an origin it does not list, before the uploader fetches it', async () => {
    const uploadByUrl = vi.fn(async () => ({ url: GOOD }));
    const outcome = await execute(start({
      mediaOrigins: ['https://cdn.example.com'],
      uploads: { uploader: { uploadByFile: vi.fn(async () => ({ url: GOOD })), uploadByUrl } },
    }), [{ name: 'image.setSource', args: { id: 'img', url: BAD } }]);

    expect(outcome).toMatchObject({ ok: false, error: { code: 'DATA_REJECTED', details: { reason: 'media-url', url: BAD } } });
    expect(uploadByUrl).not.toHaveBeenCalled();
  });
});
