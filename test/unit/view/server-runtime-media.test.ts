// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isObject } from '../../../src/shared/type-guards';
import { invoke } from '../../../src/view/server-runtime';

import type { AgentActor, AgentBatch, AgentCommand } from '../../../types/agent';
import type { OutputData } from '../../../types/data-formats/output-data';

const actor: AgentActor = { id: 'agent-x', name: 'Agent', kind: 'agent' };
const mcp = { source: true, mode: 'stored', write: true, mediaOrigins: ['https://cdn.example.com'] };
const EVIL = 'https://evil.example/x.png';

const document: OutputData = { blocks: [
  { id: 'p1', type: 'paragraph', data: { text: 'Hello' } },
  { id: 'c1', type: 'code', data: { code: 'x', language: 'plain' } },
  { id: 'm1', type: 'code', data: { code: `graph TD\n  A["<img src='${EVIL}'>"]`, language: 'plain' } },
] };

const run = async (commands: AgentCommand[]): Promise<Record<string, unknown>> => {
  const batch: AgentBatch = { commands };
  const response: unknown = JSON.parse(await invoke('agentExecute', JSON.stringify({ mcp, document, actor, batch })));

  if (!isObject(response) || !isObject(response.result)) {
    throw new TypeError('agentExecute must return a result.');
  }

  return response.result;
};

const refusedWith = (url: string): Record<string, unknown> => ({ ok: false, error: { code: 'DATA_REJECTED', details: { reason: 'media-url', url } } });

const code = (text: string, language = 'html'): AgentCommand => ({ name: 'block.insert', args: { type: 'code', data: { code: text, language } } });

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('mediaOrigins on text that never renders as HTML', () => {
  it.each([
    ['a script tag', '<script src="https://cdn.jsdelivr.net/npm/x"></script>'],
    ['a stylesheet link', '<link rel="stylesheet" href="https://x.example/s.css">'],
    ['a style with url()', '<div style="background:url(https://x.example/a.png)">'],
    ['an iframe with text', '<iframe>fallback</iframe>'],
    ['noscript text', '<noscript>Enable JS</noscript>'],
    ['a JSX path with a backslash', '<Path d="C:\\tmp" />'],
  ])('lets a code block hold %s', async (_label, text) => {
    expect(await run([code(text)])).toMatchObject({ ok: true });
  });

  it('lets a paragraph show markup typed as text, which renders escaped', async () => {
    expect(await run([{ name: 'block.insert', args: { type: 'paragraph', data: { text: [{ text: `<img src="${EVIL}">` }] } } }]))
      .toMatchObject({ ok: true });
  });
});

describe('mediaOrigins on attributes that load nothing', () => {
  it.each([
    ['a link href with a backslash', '<a href="https://x.example/a\\b">a</a>'],
    ['a link href with url(', '<a href="https://x.example/?q=url(">a</a>'],
    ['a title with a backslash', '<span title="C:\\dir">a</span>'],
  ])('lets %s through', async (_label, html) => {
    expect(await run([{ name: 'block.insert', args: { type: 'paragraph', data: { text: [{ embed: { html } }] } } }])).toMatchObject({ ok: true });
  });
});

describe('mediaOrigins on rich text with a backslash', () => {
  it('lets an inline equation through', async () => {
    const result = await run([{ name: 'block.insert', args: { type: 'paragraph', data: { text: [{ embed: { equation: { expression: '\\frac{1}{2}' } } }] } } }]);

    expect(result).toMatchObject({ ok: true, blocks: [{ data: { text: [{ embed: { equation: { expression: '\\frac{1}{2}' } } }] } }] });
  });

  it('lets a link mark with a backslash through', async () => {
    const href = 'https://x.example/a\\b';
    const result = await run([{ name: 'block.insert', args: { type: 'paragraph', data: { text: [{ text: 'a', marks: { link: { href } } }] } } }]);

    expect(result).toMatchObject({ ok: true, blocks: [{ data: { text: [{ text: 'a', marks: { link: { href } } }] } }] });
  });
});

describe('mediaOrigins on HTML that renders', () => {
  it('refuses an image in a paragraph embed segment', async () => {
    expect(await run([{ name: 'block.insert', args: { type: 'paragraph', data: { text: [{ text: 'x ' }, { embed: { html: `<img src="${EVIL}">` } }] } } }]))
      .toMatchObject(refusedWith(EVIL));
  });

  it('refuses HTML it cannot read, and names the sentinel as the URL', async () => {
    const html = '<img src="https://cdn.example.com/x.png" style="background: image-set(\'https://cdn.example.com/y.png\' 1x)">';

    expect(await run([{ name: 'block.insert', args: { type: 'paragraph', data: { text: [{ embed: { html } }] } } }]))
      .toMatchObject(refusedWith('blok:html-the-media-check-cannot-read'));
  });

  it('takes a scheme-relative URL as https', async () => {
    expect(await run([{ name: 'block.insert', args: { type: 'image', data: { url: '//cdn.example.com/a.png' } } }])).toMatchObject({ ok: true });
    expect(await run([{ name: 'block.insert', args: { type: 'image', data: { url: '//evil.example/a.png' } } }])).toMatchObject(refusedWith('//evil.example/a.png'));
  });

  it('refuses an image in a table cell', async () => {
    expect(await run([{ name: 'table.create', args: { rows: 1, cols: 1, cells: [[[{ embed: { html: `<img src="${EVIL}">` } }]]] } }]))
      .toMatchObject(refusedWith(EVIL));
  });

  it('refuses a custom mark that renders as an image', async () => {
    expect(await run([{ name: 'block.insert', args: { type: 'paragraph', data: { text: [{ text: 'x', marks: { 'tag:img': { src: EVIL } } }] } } }]))
      .toMatchObject(refusedWith(EVIL));
  });

  it('refuses a mermaid diagram with an HTML label, which mermaid renders as HTML', async () => {
    expect(await run([code(`graph TD\n  A["<img src='${EVIL}'>"]`, 'mermaid')])).toMatchObject(refusedWith(EVIL));
  });

  it('refuses turning a code block into mermaid when its code would load', async () => {
    expect(await run([{ name: 'block.update', args: { id: 'm1', data: { language: 'mermaid' } } }])).toMatchObject(refusedWith(EVIL));
  });

  it('refuses new mermaid code in a code block that is already mermaid', async () => {
    const mermaidDoc = { blocks: [{ id: 'm2', type: 'code', data: { code: 'graph TD', language: 'mermaid' } }] };
    const batch: AgentBatch = { commands: [{ name: 'block.update', args: { id: 'm2', data: { code: `graph TD\n  A["<img src='${EVIL}'>"]` } } }] };
    const response: unknown = JSON.parse(await invoke('agentExecute', JSON.stringify({ mcp, document: mermaidDoc, actor, batch })));

    expect(isObject(response) && response.result).toMatchObject(refusedWith(EVIL));
  });
});
