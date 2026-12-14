// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentFailure } from '../../../../src/shared/agent/errors';
import { unsafeUrlProblems } from '../../../../src/shared/agent/media-gate';
import { planOn, stubPorts, TOOLS, tool } from './fixtures';

import type { AgentPorts } from '../../../../src/shared/agent/types';
import type { AgentCommand, OutputData } from '../../../../types';

const doc: OutputData = { blocks: [
  { id: 'p', type: 'paragraph', data: { text: [{ text: 'P' }] } },
  { id: 'a', type: 'audio', data: { url: 'https://cdn.example/a.mp3' } },
  { id: 'old', type: 'bookmark', data: { url: 'javascript:alert(1)', title: 'Old' } },
  { id: 'oldImage', type: 'image', data: { url: 'javascript:alert(1)' } },
] };

const tools = new Map([
  ...TOOLS,
  ['image', tool('image')],
  ['audio', tool('audio')],
  ['video', tool('video')],
  ['file', tool('file')],
  ['bookmark', tool('bookmark')],
  ['embed', tool('embed')],
  ['database-row', tool('database-row')],
]);

const refusal = (commands: AgentCommand[], ports?: AgentPorts): AgentFailure['error'] => {
  try {
    planOn(doc, commands, { tools, ...(ports !== undefined && { ports }) });
  } catch (error) {
    if (error instanceof AgentFailure) {
      return error.error;
    }
    throw error;
  }
  throw new Error('Expected the batch to be refused');
};

const insert = (type: string, data: Record<string, unknown>): AgentCommand => ({ name: 'block.insert', args: { type, data } });

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('script URLs an agent writes into block data', () => {
  it.each<[string, AgentCommand, string]>([
    ['an image url', insert('image', { url: 'javascript:alert(1)' }), 'javascript:alert(1)'],
    ['an html data: image url', insert('image', { url: 'data:text/html,<script>alert(1)</script>' }), 'data:text/html,<script>alert(1)</script>'],
    ['a smuggled image url', insert('image', { url: 'java\nscript:alert(1)' }), 'java\nscript:alert(1)'],
    ['an image rendition', insert('image', { url: 'https://cdn.example/i.png', variants: [{ url: 'javascript:x', mimeType: 'image/webp' }] }), 'javascript:x'],
    ['a video url', insert('video', { url: 'vbscript:msgbox(1)' }), 'vbscript:msgbox(1)'],
    ['an audio cover', insert('audio', { url: 'https://cdn.example/a.mp3', coverUrl: 'javascript:x' }), 'javascript:x'],
    ['a file url', insert('file', { url: 'javascript:x', fileName: 'a.pdf' }), 'javascript:x'],
    ['a bookmark url', insert('bookmark', { url: 'javascript:alert(1)' }), 'javascript:alert(1)'],
    ['a bookmark data: url', insert('bookmark', { url: 'data:text/html,x' }), 'data:text/html,x'],
    ['a bookmark image', insert('bookmark', { url: 'https://site.example', image: 'javascript:alert(2)' }), 'javascript:alert(2)'],
    ['a bookmark favicon', insert('bookmark', { url: 'https://site.example', favicon: 'javascript:x' }), 'javascript:x'],
    ['an embed source', insert('embed', { service: 'x', source: 'javascript:x', embed: 'https://e.example' }), 'javascript:x'],
    ['an embed frame url', insert('embed', { service: 'x', source: 'https://e.example', embed: 'data:text/html,x' }), 'data:text/html,x'],
    ['a row cover', insert('database-row', { properties: {}, position: 'a', cover: 'javascript:x' }), 'javascript:x'],
    ['a row file cell', insert('database-row', { properties: { f: [{ id: '1', name: 'x', url: 'javascript:x' }] }, position: 'a' }), 'javascript:x'],
    ['a change to an existing block', { name: 'block.update', args: { id: 'a', data: { coverUrl: 'javascript:x' } } }, 'javascript:x'],
  ])('refuses %s', (_label, command, url) => {
    expect(refusal([command])).toMatchObject({
      code: 'DATA_REJECTED',
      commandIndex: 0,
      path: '/commands/0',
      details: { reason: 'unsafe-url', url },
    });
  });

  it('refuses a script URL in a nested child block', () => {
    const error = refusal([{ name: 'block.insert', args: {
      type: 'toggle', data: {}, children: [{ id: 'kid', type: 'image', data: { url: 'javascript:x' } }],
    } }]);

    expect(error).toMatchObject({ code: 'DATA_REJECTED', details: { reason: 'unsafe-url', blockId: 'kid', field: 'url' } });
  });

  it('names the field and the URL in the message', () => {
    const { message } = refusal([insert('bookmark', { url: 'https://site.example', image: 'javascript:alert(2)' })]);

    expect(message).toContain('image');
    expect(message).toContain('javascript:alert(2)');
  });

  it('refuses even when the host has no media hook', () => {
    expect(refusal([insert('image', { url: 'javascript:x' })], stubPorts())).toMatchObject({ details: { reason: 'unsafe-url' } });
  });

  it('reports a script URL once, not again as a media refusal, when the host has a hook', () => {
    const media = { allows: vi.fn(() => false), urlsInHtml: vi.fn(() => []) };
    const error = refusal([insert('image', { url: 'javascript:x' })], stubPorts({ media }));

    expect(error.details).toMatchObject({ reason: 'unsafe-url' });
    expect(error.others).toBeUndefined();
  });

  it.each<[string, AgentCommand]>([
    ['an http image', insert('image', { url: 'https://cdn.example/i.png' })],
    ['a raster data: image', insert('image', { url: 'data:image/png;base64,AAAA' })],
    ['an SVG data: image', insert('image', { url: 'data:image/svg+xml;base64,PHN2Zy8+' })],
    ['a blob: image', insert('image', { url: 'blob:https://app.example/1' })],
    ['a blob: file from the default uploader', insert('file', { url: 'blob:https://app.example/1' })],
    ['a relative image', insert('image', { url: '/uploads/i.png' })],
    ['a custom scheme link', insert('bookmark', { url: 'slack://open' })],
    ['an http bookmark', insert('bookmark', { url: 'https://site.example', image: 'https://site.example/og.png' })],
  ])('lets %s through', (_label, command) => {
    expect(() => planOn(doc, [command], { tools })).not.toThrow();
  });

  it('keeps a document that already holds a script URL editable', () => {
    expect(() => planOn(doc, [
      { name: 'block.update', args: { id: 'old', data: { title: 'New' } } },
      { name: 'block.update', args: { id: 'oldImage', data: { caption: 'Hi' } } },
      { name: 'block.move', args: { id: 'old', position: 0 } },
    ], { tools })).not.toThrow();
  });

  it('lets a convert carry a URL the block already held, and refuses one it brings in', () => {
    const old = { type: 'bookmark', data: { url: 'javascript:old' } };
    const carried = unsafeUrlProblems({ op: 'replaceType', id: 'b', type: 'embed', data: { service: 'x', source: 'javascript:old', embed: '' } }, 0, () => old);
    const added = unsafeUrlProblems({ op: 'replaceType', id: 'b', type: 'embed', data: { service: 'x', source: 'javascript:new', embed: '' } }, 0, () => old);

    expect(carried).toEqual([]);
    expect(added).toEqual([expect.objectContaining({ details: expect.objectContaining({ url: 'javascript:new', field: 'source' }) })]);
  });

  it('lists every refused URL in one failure', () => {
    const error = refusal([insert('image', { url: 'javascript:a' }), insert('bookmark', { url: 'javascript:b' })]);

    expect(error.others).toEqual([expect.objectContaining({ code: 'DATA_REJECTED', commandIndex: 1 })]);
  });
});
