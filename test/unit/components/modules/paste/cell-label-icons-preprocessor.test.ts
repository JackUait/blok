import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dropCellLabelIcons } from '../../../../../src/components/modules/paste/cell-label-icons-preprocessor';

const SPAN = 'style="font-size:11pt;white-space:pre;white-space:pre-wrap;"';
const docs = (body: string): string => `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-00000000-0000-4000-8000-000000000001">${body}</b>`;
const cell = (inner: string, tag = 'th'): string => `<table><tbody><tr><${tag}><p dir="ltr">${inner}</p></${tag}></tr></tbody></table>`;
const icon = (width = '20', height = '16'): string => `<span ${SPAN}><img alt="Files" src="data:image/png;base64,AAAA" width="${width}" height="${height}" style="border:none;" /></span>`;
const label = (text: string): string => `<span ${SPAN}>${text}</span>`;

const parse = (html: string): HTMLElement => {
  const host = document.createElement('div');

  host.innerHTML = html;

  return host;
};

describe('dropCellLabelIcons', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('drops the small icon Google Docs puts before a cell label, and the space after it', () => {
    const out = parse(dropCellLabelIcons(docs(cell(icon() + label(' Files')))));

    expect(out.querySelector('img')).toBeNull();
    expect(out.querySelector('th')?.textContent).toBe('Files');
  });

  it('keeps an image that is alone in its cell', () => {
    const html = docs(cell(icon('24', '16'), 'td'));

    expect(dropCellLabelIcons(html)).toBe(html);
  });

  it('keeps a larger image before a label', () => {
    const html = docs(cell(icon('80', '60') + label(' Files')));

    expect(dropCellLabelIcons(html)).toBe(html);
  });

  it('keeps a small image that follows text', () => {
    const html = docs(cell(label('Files ') + icon()));

    expect(dropCellLabelIcons(html)).toBe(html);
  });

  it('keeps a small image outside a table', () => {
    const html = docs(`<p dir="ltr">${icon()}${label(' Files')}</p>`);

    expect(dropCellLabelIcons(html)).toBe(html);
  });

  it('leaves html that is not from Google Docs alone', () => {
    const html = cell(icon() + label(' Files'));

    expect(dropCellLabelIcons(html)).toBe(html);
  });
});
