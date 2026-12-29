/** The diagram code is downloaded for the first diagram. A failed download shows on the block and is tried again. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { API, BlockAPI } from '../../../../types';

const DRAWING = '../../../../src/tools/code/mermaid-loader';
const download = { count: 0, failures: 0 };
const renderMermaid = vi.fn();

const draw = async (language: string): Promise<HTMLElement> => {
  const { CodeTool } = await import('../../../../src/tools/code');

  return new CodeTool({
    data: { code: 'graph TD', language },
    config: {},
    api: {
      styles: { block: 'blok-block' },
      i18n: { t: (key: string) => key, has: () => false },
      events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
    } as unknown as API,
    readOnly: true,
    block: { id: 'a', name: 'code', holder: document.createElement('div'), dispatchChange: vi.fn() } as unknown as BlockAPI,
  }).render();
};

const preview = (el: HTMLElement): string => el.querySelector('[data-blok-testid="code-preview"]')?.innerHTML ?? '';

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  Object.assign(download, { count: 0, failures: 0 });
  renderMermaid.mockResolvedValue('<svg></svg>');
  vi.doMock('mermaid', () => ({ default: {} }));
  vi.doMock(DRAWING, () => {
    download.count += 1;
    if (download.failures > 0) {
      download.failures -= 1;
      throw new Error('offline');
    }

    return { renderMermaid };
  });
});

afterEach(() => {
  vi.doUnmock(DRAWING);
  vi.doUnmock('mermaid');
  vi.restoreAllMocks();
});

describe('the diagram code', () => {
  it('is not downloaded for other code', async () => {
    await draw('javascript');
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });

    expect(download.count).toBe(0);
  });

  it('draws a diagram on a page that is only read', async () => {
    const el = await draw('mermaid');

    await vi.waitFor(() => expect(preview(el)).toBe('<svg></svg>'));
  });

  it('shows a failed download, and tries again for the next diagram', async () => {
    download.failures = 1;
    const first = await draw('mermaid');

    await vi.waitFor(() => expect(preview(first)).toContain('text-red-500'));
    const second = await draw('mermaid');

    await vi.waitFor(() => expect(preview(second)).toBe('<svg></svg>'));
  });
});
