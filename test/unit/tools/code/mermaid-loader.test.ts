import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { pageTheme } from '../../../../src/tools/code/page-theme';

const mockInitialize = vi.fn();
const mockRender = vi.fn().mockResolvedValue({ svg: '<svg>diagram</svg>' });
const mockParse = vi.fn().mockResolvedValue({ diagramType: 'flowchart' });

vi.mock('mermaid', () => ({
  default: {
    initialize: mockInitialize,
    render: mockRender,
    parse: mockParse,
  },
}));

describe('mermaid-loader', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('renders Mermaid code to SVG string', async () => {
    const { renderMermaid } = await import('../../../../src/tools/code/mermaid-loader');
    const svg = await renderMermaid('graph TD; A-->B;', pageTheme);

    expect(mockRender).toHaveBeenCalledWith(expect.any(String), 'graph TD; A-->B;');
    expect(svg).toBe('<svg>diagram</svg>');
  });

  it('calls mermaid.initialize with startOnLoad false and securityLevel strict', async () => {
    const { renderMermaid } = await import('../../../../src/tools/code/mermaid-loader');

    await renderMermaid('graph TD; A-->B;', pageTheme);

    expect(mockInitialize).toHaveBeenCalledWith(
      expect.objectContaining({ startOnLoad: false, securityLevel: 'strict' })
    );
  });

  it('calls mermaid.initialize only once across multiple renders', async () => {
    const { renderMermaid } = await import('../../../../src/tools/code/mermaid-loader');

    const first = await renderMermaid('graph TD; A-->B;', pageTheme);
    const second = await renderMermaid('graph LR; C-->D;', pageTheme);

    expect(first).toBe('<svg>diagram</svg>');
    expect(second).toBe('<svg>diagram</svg>');
    expect(mockInitialize).toHaveBeenCalledTimes(1);
  });

  it('returns error HTML when mermaid.render() rejects', async () => {
    mockRender.mockRejectedValueOnce(new Error('Mermaid render error'));

    const { renderMermaid } = await import('../../../../src/tools/code/mermaid-loader');
    const html = await renderMermaid('invalid%%%', pageTheme);

    expect(html).toContain('Mermaid render error');
  });

  it('escapes markup in Mermaid error messages', async () => {
    mockRender.mockRejectedValueOnce(new Error('<img src=x onerror=alert(1)>'));

    const { renderMermaid } = await import('../../../../src/tools/code/mermaid-loader');
    const html = await renderMermaid('invalid%%%', pageTheme);

    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img');
  });

  it('returns error HTML when mermaid.parse() returns false (invalid syntax)', async () => {
    mockParse.mockResolvedValueOnce(false);

    const { renderMermaid } = await import('../../../../src/tools/code/mermaid-loader');
    const html = await renderMermaid('not a valid diagram', pageTheme);

    expect(html).toContain('Invalid Mermaid syntax');
    expect(mockRender).not.toHaveBeenCalled();
  });

  describe('theme', () => {
    afterEach(() => {
      document.documentElement.removeAttribute('data-blok-theme');
    });

    it('draws a dark diagram on a dark page, and a light one after the page turns light', async () => {
      const { renderMermaid } = await import('../../../../src/tools/code/mermaid-loader');

      document.documentElement.setAttribute('data-blok-theme', 'dark');
      await renderMermaid('graph TD; A-->B;', pageTheme);
      await renderMermaid('graph TD; A-->C;', pageTheme);
      expect(mockInitialize.mock.calls.map(([config]: { theme: string }[]) => config.theme)).toEqual(['dark']);

      document.documentElement.setAttribute('data-blok-theme', 'light');
      await renderMermaid('graph TD; A-->B;', pageTheme);
      expect(mockInitialize.mock.calls.map(([config]: { theme: string }[]) => config.theme)).toEqual(['dark', 'default']);
    });
  });
});
