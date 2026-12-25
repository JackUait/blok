import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { openFilePreview } from '../../../../src/tools/file/preview-modal';

vi.mock('../../../../src/tools/file/text-preview', () => ({
  loadTextPreview: vi.fn(),
}));
vi.mock('../../../../src/tools/file/office-preview', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../../../../src/tools/file/office-preview');
  return {
    ...actual,
    fillOfficeBody: vi.fn().mockResolvedValue(undefined),
  };
});
vi.mock('../../../../src/markdown/markdownToHtml', () => ({
  markdownToHtml: vi.fn(),
}));
vi.mock('../../../../src/tools/code/prism-loader', () => ({
  tokenizePrism: vi.fn().mockResolvedValue('<span class="token">x</span>'),
  isHighlightable: vi.fn().mockReturnValue(true),
}));
vi.mock('../../../../src/tools/code/prism-applier', () => ({
  // eslint-disable-next-line no-param-reassign
  applyPrismHighlight: vi.fn((el: HTMLElement, html: string) => { el.innerHTML = html; return () => {}; }),
  ensurePrismStyles: vi.fn(),
  disposePrismStyles: vi.fn(),
}));

vi.mock('../../../../src/tools/code/line-geometry', () => ({
  rowHeight: vi.fn().mockReturnValue(0),
  measureLineRows: vi.fn().mockReturnValue([]),
}));

import { loadTextPreview } from '../../../../src/tools/file/text-preview';
import { measureLineRows, rowHeight } from '../../../../src/tools/code/line-geometry';
import { markdownToHtml } from '../../../../src/markdown/markdownToHtml';
import { fillOfficeBody } from '../../../../src/tools/file/office-preview';

const labels = { close: 'Close preview' };

const LABELS = {
  close: 'Close', raw: 'Source', render: 'Preview',
  loading: 'Loading…', error: 'Error', download: 'Download',
  backToContent: 'Return to the document',
};

function getDialog(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>('[role="dialog"]');
}

afterEach(() => {
  document.body.querySelectorAll('[role="dialog"], .blok-file-preview-backdrop').forEach((el) => el.remove());
  document.body.innerHTML = '';
  document.body.style.overflow = '';
});

describe('openFilePreview — pdf isolation', () => {
  const RAW = 'blob:https://example.com/raw';
  const WRAPPED = 'blob:https://example.com/wrapped';

  const flush = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };

  const stubBlobFetch = (type: string): void => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(['<script>x</script>'], { type }) }));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue(WRAPPED);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows an open-in-new-tab link instead of framing an http(s) pdf', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    openFilePreview({ url: 'https://example.com/a.pdf', fileName: 'a.pdf', labels: { ...labels, openInNewTab: 'Open in new tab' } });

    expect(document.body.querySelector('iframe')).toBeNull();
    const link = document.body.querySelector<HTMLAnchorElement>('[data-action="preview-open-external"]');
    expect(link?.getAttribute('href')).toBe('https://example.com/a.pdf');
    expect(link?.target).toBe('_blank');
    expect(link?.rel).toBe('noopener noreferrer');
    expect(link?.textContent).toBe('Open in new tab');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('frames a blob pdf only after re-typing its bytes as application/pdf', async () => {
    stubBlobFetch('text/html');
    openFilePreview({ url: RAW, fileName: 'a.pdf', labels });
    await flush();

    const created = vi.mocked(URL.createObjectURL).mock.calls[0]?.[0];
    expect(created instanceof Blob && created.type).toBe('application/pdf');
    const frame = document.body.querySelector<HTMLIFrameElement>('[data-role="file-preview-frame"]');
    expect(frame?.getAttribute('src')).toBe(WRAPPED);
    expect(frame?.getAttribute('referrerpolicy')).toBe('no-referrer');
  });

  it('never frames or links the raw blob url', async () => {
    stubBlobFetch('text/html');
    openFilePreview({ url: RAW, fileName: 'a.pdf', labels: { ...labels, openInNewTab: 'Open in new tab' } });

    expect(document.body.querySelector(`[src="${RAW}"], [href="${RAW}"]`)).toBeNull();
    await flush();

    expect(document.body.querySelector(`[src="${RAW}"], [href="${RAW}"]`)).toBeNull();
    expect(document.body.querySelector('[data-action="preview-open-tab"]')?.getAttribute('href')).toBe(WRAPPED);
  });

  it('shows the error fallback and no frame when the blob cannot be read', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    openFilePreview({ url: RAW, fileName: 'a.pdf', labels });
    await flush();

    expect(document.body.querySelector('[data-role="file-preview-frame"]')).toBeNull();
    expect(document.body.querySelector('[data-role="file-preview-error"]')).not.toBeNull();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it('creates no url when closed before the blob is read', async () => {
    const pending: { resolve: (value: unknown) => void } = { resolve: () => undefined };
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise((resolve) => { pending.resolve = resolve; })));
    const teardown = openFilePreview({ url: RAW, fileName: 'a.pdf', labels });

    teardown();
    pending.resolve({ ok: true, blob: async () => new Blob(['%PDF'], { type: 'application/pdf' }) });
    await flush();

    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it('revokes its own url, not the saved one, on close', async () => {
    stubBlobFetch('application/pdf');
    const teardown = openFilePreview({ url: RAW, fileName: 'a.pdf', labels });
    await flush();

    teardown();

    expect(URL.revokeObjectURL).toHaveBeenCalledWith(WRAPPED);
    expect(URL.revokeObjectURL).not.toHaveBeenCalledWith(RAW);
  });
});

describe('openFilePreview', () => {
  it('takes the direction of the block that opened it', () => {
    const block = document.createElement('div');

    block.style.direction = 'rtl';
    document.body.appendChild(block);
    openFilePreview({ url: 'https://example.com/a.pdf', fileName: 'a.pdf', labels, directionSource: block });

    expect(document.body.querySelector('[data-role="file-preview-backdrop"]')?.getAttribute('dir')).toBe('rtl');
  });

  it('appends a dialog and frames no http(s) url', () => {
    openFilePreview({ url: 'https://example.com/a.pdf', fileName: 'a.pdf', labels });

    expect(getDialog()).not.toBeNull();
    expect(document.body.querySelector('[data-role="file-preview-frame"]')).toBeNull();
  });

  it('renders an error fallback and no iframe for a data: url', () => {
    openFilePreview({ url: 'data:text/html,<script>alert(1)</script>', mimeType: 'application/pdf', labels });

    expect(document.body.querySelector('[data-role="file-preview-frame"]')).toBeNull();
    expect(document.body.querySelector('[data-role="file-preview-error"]')).not.toBeNull();
  });

  it('renders an open-in-new-tab anchor for a pdf pointing at the file', () => {
    openFilePreview({ url: 'https://example.com/a.pdf', fileName: 'a.pdf', labels: { ...labels, openInNewTab: 'Open in new tab' } });

    const open = document.body.querySelector<HTMLAnchorElement>('[data-action="preview-open-tab"]');
    expect(open).not.toBeNull();
    expect(open?.getAttribute('href')).toBe('https://example.com/a.pdf');
    expect(open?.target).toBe('_blank');
    expect(open?.rel).toContain('noopener');
    expect(open?.getAttribute('aria-label')).toBe('Open in new tab');
  });

  it('omits the open-in-new-tab anchor for a blob text file', () => {
    vi.mocked(loadTextPreview).mockResolvedValue({ ok: true, text: '' });
    const teardown = openFilePreview({ url: 'blob:https://example.com/notes', fileName: 'notes.txt', labels: { ...labels, openInNewTab: 'Open in new tab' } });

    expect(document.body.querySelector('[data-action="preview-open-tab"]')).toBeNull();
    teardown();
  });

  it('closes on Escape keydown', () => {
    openFilePreview({ url: 'https://example.com/a.pdf', labels });
    expect(getDialog()).not.toBeNull();

     
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(getDialog()).toBeNull();
  });

  it('closes when the backdrop is pressed but not when the dialog is pressed', () => {
    openFilePreview({ url: 'https://example.com/a.pdf', labels });

    const dialog = getDialog();
    if (!dialog) throw new Error('dialog missing');
    // A pointer press inside the dialog surface must not dismiss.
    const insidePress = new PointerEvent('pointerdown', { bubbles: true });
    Object.defineProperty(insidePress, 'target', { value: dialog });
    document.dispatchEvent(insidePress);
    expect(getDialog()).not.toBeNull();

    const backdrop = document.body.querySelector<HTMLElement>('[data-role="file-preview-backdrop"]');
    if (!backdrop) throw new Error('backdrop missing');
    // A pointer press on the dim backdrop (outside the surface) dismisses.
    const outsidePress = new PointerEvent('pointerdown', { bubbles: true });
    Object.defineProperty(outsidePress, 'target', { value: backdrop });
    document.dispatchEvent(outsidePress);
    expect(getDialog()).toBeNull();
  });

  it('closes when the close button is clicked', () => {
    openFilePreview({ url: 'https://example.com/a.pdf', labels });

    const close = document.body.querySelector<HTMLButtonElement>('[data-action="close-preview"]');
    if (!close) throw new Error('close button missing');
    close.click();

    expect(getDialog()).toBeNull();
  });

  it('makes background siblings inert while open and clears it on teardown (H4)', () => {
    const behind = document.createElement('div');
    behind.setAttribute('data-role', 'editor-behind');
    document.body.appendChild(behind);

    const teardown = openFilePreview({ url: 'https://example.com/a.pdf', labels });
    expect(behind.hasAttribute('inert')).toBe(true);

    teardown();
    expect(behind.hasAttribute('inert')).toBe(false);
  });

  it('focuses the close button on open', () => {
    openFilePreview({ url: 'https://example.com/a.pdf', labels });

    const close = document.body.querySelector<HTMLButtonElement>('[data-action="close-preview"]');
    expect(close).toHaveFocus();
  });

  it('restores focus to the previously focused element after teardown', () => {
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();
    expect(trigger).toHaveFocus();

    const teardown = openFilePreview({ url: 'https://example.com/a.pdf', labels });
    teardown();

    expect(trigger).toHaveFocus();
  });

  it('is idempotent when teardown is called twice', () => {
    const teardown = openFilePreview({ url: 'https://example.com/a.pdf', labels });
    teardown();
    expect(() => teardown()).not.toThrow();
    expect(getDialog()).toBeNull();
  });

  it('locks body scroll while open and restores the prior value on close', () => {
    document.body.style.overflow = 'scroll';

    const teardown = openFilePreview({ url: 'https://example.com/a.pdf', labels });
    expect(document.body.style.overflow).toBe('hidden');

    teardown();
    expect(document.body.style.overflow).toBe('scroll');
  });

  it('restores body scroll when closed via the close button', () => {
    openFilePreview({ url: 'https://example.com/a.pdf', labels });
    expect(document.body.style.overflow).toBe('hidden');

    const close = document.body.querySelector<HTMLButtonElement>('[data-action="close-preview"]');
    if (!close) throw new Error('close button missing');
    close.click();

    expect(document.body.style.overflow).toBe('');
  });
});

describe('openFilePreview — text kinds', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    document.body.style.overflow = '';
    vi.clearAllMocks();
  });

  it('renders a plain <pre> for a text file', async () => {
    vi.mocked(loadTextPreview).mockResolvedValue({ ok: true, text: 'plain body' });
    const teardown = openFilePreview({ url: 'notes.txt', fileName: 'notes.txt', labels: LABELS });
    await vi.waitFor(() => {
      const pre = document.querySelector('[data-role="file-preview-text"]');
      expect(pre?.textContent).toBe('plain body');
    });
    teardown();
  });

  it('highlights a code file via Prism', async () => {
    vi.mocked(loadTextPreview).mockResolvedValue({ ok: true, text: 'const x = 1;' });
    const teardown = openFilePreview({ url: 'app.ts', fileName: 'app.ts', labels: LABELS });
    await vi.waitFor(() => {
      expect(document.querySelector('[data-role="file-preview-code"] .token')).not.toBeNull();
    });
    teardown();
  });

  it('numbers each line of a code file in a gutter beside the code', async () => {
    vi.mocked(loadTextPreview).mockResolvedValue({ ok: true, text: 'a\nb\n\nd\n' });
    const teardown = openFilePreview({ url: 'app.ts', fileName: 'app.ts', labels: LABELS });
    await vi.waitFor(() => {
      expect(document.querySelector('[data-role="file-preview-code"] .token')).not.toBeNull();
    });

    const gutter = document.querySelector<HTMLElement>('[data-role="file-preview-code"] [data-role="file-preview-gutter"]');
    // The trailing newline ends line 4; it does not start a fifth line.
    expect(Array.from(gutter?.children ?? [], (line) => line.textContent)).toEqual(['1', '2', '3', '4']);
    expect(gutter?.getAttribute('aria-hidden')).toBe('true');
    expect(document.querySelector('[data-role="file-preview-code"] code')?.contains(gutter ?? null)).toBe(false);
    teardown();
  });

  it('stretches a line number to cover every row its wrapped line takes', async () => {
    vi.mocked(rowHeight).mockReturnValue(20);
    vi.mocked(measureLineRows).mockReturnValue([1, 3, 1]);
    vi.mocked(loadTextPreview).mockResolvedValue({ ok: true, text: 'a\na very long line\nc' });
    const teardown = openFilePreview({ url: 'app.ts', fileName: 'app.ts', labels: LABELS });

    await vi.waitFor(() => {
      const lines = document.querySelectorAll<HTMLElement>('[data-role="file-preview-gutter"] > *');
      expect(Array.from(lines, (line) => line.style.height)).toEqual(['', '60px', '']);
    });
    teardown();
  });

  it('keeps line numbers out of plain-text previews', async () => {
    vi.mocked(loadTextPreview).mockResolvedValue({ ok: true, text: 'a\nb' });
    const teardown = openFilePreview({ url: 'notes.txt', fileName: 'notes.txt', labels: LABELS });
    await vi.waitFor(() => {
      expect(document.querySelector('[data-role="file-preview-text"]')).not.toBeNull();
    });
    expect(document.querySelector('[data-role="file-preview-gutter"]')).toBeNull();
    teardown();
  });

  it('shows the Markdown render view by default and toggles to raw', async () => {
    vi.mocked(loadTextPreview).mockResolvedValue({ ok: true, text: '# Hi' });
    vi.mocked(markdownToHtml).mockResolvedValue('<h1>Hi</h1>');
    const teardown = openFilePreview({ url: 'readme.md', fileName: 'readme.md', labels: LABELS });

    await vi.waitFor(() => {
      expect(document.querySelector('[data-role="file-preview-md-render"]')?.innerHTML).toContain('<h1>Hi</h1>');
    });
    expect(markdownToHtml).toHaveBeenCalledWith('# Hi', {
      baseUrl: 'readme.md',
      backToContentLabel: 'Return to the document',
    });

    const rawBtn = document.querySelector<HTMLButtonElement>('[data-action="preview-raw"]');
    rawBtn?.click();
    await vi.waitFor(() => {
      const raw = document.querySelector('[data-role="file-preview-md-raw"]');
      expect(raw).not.toBeNull();
      expect((raw as HTMLElement).hidden).toBe(false);
    });
    teardown();
  });

  it('shows an error with a download link when the fetch fails', async () => {
    vi.mocked(loadTextPreview).mockResolvedValue({ ok: false, reason: 'fetch-error' });
    const teardown = openFilePreview({ url: 'notes.txt', fileName: 'notes.txt', labels: LABELS });
    await vi.waitFor(() => {
      expect(document.querySelector('[data-role="file-preview-error"]')).not.toBeNull();
      expect(document.querySelector('[data-action="preview-download"]')).not.toBeNull();
    });
    teardown();
  });

  it('shows the error fallback when the markdown renderer fails to load', async () => {
    vi.mocked(loadTextPreview).mockResolvedValue({ ok: true, text: '# Hi' });
    vi.mocked(markdownToHtml).mockRejectedValueOnce(new Error('chunk failed'));
    const teardown = openFilePreview({ url: 'readme.md', fileName: 'readme.md', labels: LABELS });

    await vi.waitFor(() => {
      expect(document.querySelector('[data-role="file-preview-error"]')).not.toBeNull();
    });
    teardown();
  });

  it('does not write to the DOM if torn down before the fetch resolves', async () => {
    let resolve!: (v: { ok: true; text: string }) => void;
    vi.mocked(loadTextPreview).mockReturnValue(new Promise(r => { resolve = r; }));
    const teardown = openFilePreview({ url: 'notes.txt', fileName: 'notes.txt', labels: LABELS });
    teardown();
    resolve({ ok: true, text: 'late' });
    await Promise.resolve();
    expect(document.querySelector('[data-role="file-preview-text"]')).toBeNull();
  });

  it('writes no error card if the renderer fails after the preview closed', async () => {
    const render = { fail: (_error: Error): void => undefined };
    vi.mocked(loadTextPreview).mockResolvedValue({ ok: true, text: '# Hi' });
    vi.mocked(markdownToHtml).mockReturnValueOnce(new Promise((_, reject) => { render.fail = reject; }));
    const teardown = openFilePreview({ url: 'readme.md', fileName: 'readme.md', labels: LABELS });
    const dialog = getDialog();
    await vi.waitFor(() => expect(markdownToHtml).toHaveBeenCalled());

    teardown();
    render.fail(new Error('chunk failed'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(dialog?.querySelector('[data-role="file-preview-error"]')).toBeNull();
  });

  it('routes docx files to fillOfficeBody', async () => {
    const teardown = openFilePreview({ url: 'blob:x', fileName: 'a.docx', labels: LABELS });
    expect(fillOfficeBody).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      expect.objectContaining({ fileName: 'a.docx' }),
      'docx',
      expect.any(Function),
      expect.any(Function),
      expect.any(Object),
    );
    teardown();
  });

  it('routes xlsx files to fillOfficeBody', () => {
    const teardown = openFilePreview({ url: 'blob:x', fileName: 'a.xlsx', labels: LABELS });
    expect(fillOfficeBody).toHaveBeenCalledWith(expect.any(HTMLElement), expect.any(Object), 'xlsx', expect.any(Function), expect.any(Function), expect.any(Object));
    teardown();
  });

  it('routes pptx files to fillOfficeBody', () => {
    const teardown = openFilePreview({ url: 'blob:x', fileName: 'a.pptx', labels: LABELS });
    expect(fillOfficeBody).toHaveBeenCalledWith(expect.any(HTMLElement), expect.any(Object), 'pptx', expect.any(Function), expect.any(Function), expect.any(Object));
    teardown();
  });

  it('releases what an office renderer registered once the modal closes', () => {
    const release = vi.fn();
    vi.mocked(fillOfficeBody).mockImplementationOnce((_body, _opts, _kind, _isClosed, onTeardown) => {
      onTeardown?.(release);

      return Promise.resolve();
    });

    const teardown = openFilePreview({ url: 'blob:x', fileName: 'a.pptx', labels: LABELS });
    expect(release).not.toHaveBeenCalled();
    teardown();

    expect(release).toHaveBeenCalledTimes(1);
  });

  it('does not route pdf files to fillOfficeBody', () => {
    const teardown = openFilePreview({ url: 'blob:x', fileName: 'a.pdf', labels: LABELS });
    expect(fillOfficeBody).not.toHaveBeenCalled();
    teardown();
  });
});
