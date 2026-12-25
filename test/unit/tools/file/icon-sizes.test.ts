/**
 * Each icon of the file tool is the drawing made for the size it is shown at:
 * the 16 drawing at 16 px, the 20 drawing at 20 px. The sizes themselves are
 * pinned in test/unit/styles/media-icon-sizes.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../src/tools/code/prism-loader', () => ({
  tokenizePrism: vi.fn().mockResolvedValue(null),
  isHighlightable: vi.fn().mockReturnValue(false),
}));
vi.mock('../../../../src/tools/code/prism-applier', () => ({
  applyPrismHighlight: vi.fn(),
  ensurePrismStyles: vi.fn(),
  disposePrismStyles: vi.fn(),
}));
vi.mock('../../../../src/tools/code/line-geometry', () => ({
  rowHeight: vi.fn().mockReturnValue(0),
  measureLineRows: vi.fn().mockReturnValue([]),
}));

import { renderCode } from '../../../../src/tools/file/code-view';
import { renderLog, renderPlainText } from '../../../../src/tools/file/log-view';
import { detachedChrome, type PreviewChrome } from '../../../../src/tools/file/preview-chrome';

const SMALL = '0 0 16 16';

/** A chrome that keeps the bar a view hands it. */
const chromeWithBar = (): { chrome: PreviewChrome; icons(): (string | null)[] } => {
  const body = document.createElement('div');
  const slots: { bar: HTMLElement | null } = { bar: null };

  document.body.appendChild(body);

  return {
    chrome: { ...detachedChrome(body), setBar: (bar) => { slots.bar = bar; } },
    icons: () => [...(slots.bar?.querySelectorAll('.blok-file-preview-bar-icon svg') ?? [])].map((svg) => svg.getAttribute('viewBox')),
  };
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('file preview bar — the drawing fits the size', () => {
  it('draws the copy icon of a code file from the 16 set', async () => {
    const h = chromeWithBar();

    await renderCode(h.chrome, 'const a = 1;', 'typescript');

    expect(h.icons()).toEqual([SMALL]);
  });

  it('draws the copy icon of a log from the 16 set', () => {
    const h = chromeWithBar();

    renderLog(h.chrome, '2026-11-13 09:00:00 INFO  started\n2026-11-13 09:00:01 ERROR failed');

    expect(h.icons()).toEqual([SMALL]);
  });

  it('draws the copy icon of a plain text file from the 16 set', () => {
    const h = chromeWithBar();

    renderPlainText(h.chrome, 'hello');

    expect(h.icons()).toEqual([SMALL]);
  });
});
