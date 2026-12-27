import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { createZip } from '../../../../scripts/lib/zip-writer.mjs';
import { ZipParts } from '../../../../src/tools/file/zip-parts';

const loaders = vi.hoisted(() => ({
  loadBinaryPreview: vi.fn(),
  loadDocxRenderer: vi.fn(),
  openZipParts: vi.fn(),
  loadPptxRenderer: vi.fn(),
}));

vi.mock('../../../../src/tools/file/binary-preview', () => ({
  loadBinaryPreview: loaders.loadBinaryPreview,
}));

vi.mock('../../../../src/tools/file/office-loaders', () => ({
  loadDocxRenderer: loaders.loadDocxRenderer,
  openZipParts: loaders.openZipParts,
  loadPptxRenderer: loaders.loadPptxRenderer,
}));

import { fillOfficeBody, isOfficeKind, readWorkbook, renderXlsxInto } from '../../../../src/tools/file/office-preview';
import type { FilePreviewOptions } from '../../../../src/tools/file/preview-modal';


const SHEET_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

const sheetXml = (rows: string): string =>
  `<?xml version="1.0"?><worksheet xmlns="${SHEET_NS}"><sheetData>${rows}</sheetData></worksheet>`;

const sharedXml = (strings: string[]): string =>
  `<?xml version="1.0"?><sst xmlns="${SHEET_NS}">${strings.map((s) => `<si>${s}</si>`).join('')}</sst>`;

const workbook = (files: Record<string, string>): ArrayBuffer => {
  const zip = createZip(Object.entries(files).map(([name, data]) => ({ name, data })));

  // A small Buffer can be a view into Node's shared pool, so copy out its own bytes.
  return new Uint8Array(zip).buffer;
};

const renderSheet = async (files: Record<string, string>): Promise<HTMLElement> => {
  const container = document.createElement('div');

  document.body.appendChild(container);
  await renderXlsxInto(workbook(files), container);

  return container;
};

const rowTexts = (container: HTMLElement): string[][] =>
  Array.from(container.querySelectorAll('tbody tr')).map((tr) =>
    Array.from(tr.querySelectorAll('td')).map((td) => td.textContent ?? ''));

/** The text of every cell, without the grid's letters and numbers. */
const cellsText = (container: HTMLElement): string =>
  Array.from(container.querySelectorAll('td')).map((td) => td.textContent ?? '').join('');

const firstCells = async (files: Record<string, string>): Promise<string[]> =>
  (await readWorkbook(workbook(files))).map((sheet) => sheet.rows[0]?.[0]?.text ?? '');

describe('office preview mutants', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // restoreAllMocks in afterEach drops the implementations, so re-prime here.
    loaders.openZipParts.mockImplementation((buf: ArrayBuffer) => ZipParts.open(buf));
    loaders.loadBinaryPreview.mockResolvedValue({ ok: false, reason: 'fetch-error' });
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  describe('isOfficeKind', () => {
    it.each(['docx', 'xlsx', 'pptx'] as const)('accepts %s', (kind) => {
      expect(isOfficeKind(kind)).toBe(true);
    });

    it('rejects a non-office preview kind', () => {
      expect(isOfficeKind('pdf')).toBe(false);
      expect(isOfficeKind('markdown')).toBe(false);
      expect(isOfficeKind('code')).toBe(false);
      expect(isOfficeKind('text')).toBe(false);
    });

    it('rejects a missing kind', () => {
      expect(isOfficeKind(null)).toBe(false);
    });
  });

  describe('rendering a workbook', () => {
    it('reads one sheet per worksheet and draws the first', async () => {
      const files = {
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1" t="inlineStr"><is><t>one</t></is></c></row>'),
        'xl/worksheets/sheet2.xml': sheetXml('<row><c r="A1" t="inlineStr"><is><t>two</t></is></c></row>'),
      };

      expect(await firstCells(files)).toEqual(['one', 'two']);
      const container = await renderSheet(files);
      expect(container.querySelectorAll('table')).toHaveLength(1);
      expect(cellsText(container)).toBe('one');
    });

    it('orders sheets numerically, not as strings', async () => {
      expect(await firstCells({
        'xl/worksheets/sheet10.xml': sheetXml('<row><c r="A1" t="inlineStr"><is><t>ten</t></is></c></row>'),
        'xl/worksheets/sheet2.xml': sheetXml('<row><c r="A1" t="inlineStr"><is><t>two</t></is></c></row>'),
      })).toEqual(['two', 'ten']);
    });

    it('ignores files that are not worksheets', async () => {
      expect(await firstCells({
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1" t="inlineStr"><is><t>one</t></is></c></row>'),
        'xl/workbook.xml': '<workbook/>',
        'docProps/core.xml': '<props/>',
      })).toEqual(['one']);
    });

    it('ignores an archive entry whose name only starts like a worksheet', async () => {
      expect(await firstCells({
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1" t="inlineStr"><is><t>one</t></is></c></row>'),
        'xl/worksheets/sheet1.xml.bak': sheetXml('<row><c r="A1" t="inlineStr"><is><t>bak</t></is></c></row>'),
      })).toEqual(['one']);
    });

    it('ignores a worksheet path nested below the archive root', async () => {
      expect(await firstCells({
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1" t="inlineStr"><is><t>one</t></is></c></row>'),
        'backup/xl/worksheets/sheet2.xml': sheetXml('<row><c r="A1" t="inlineStr"><is><t>nested</t></is></c></row>'),
      })).toEqual(['one']);
    });

    it('names a sheet by its workbook tab, or by its number without one', async () => {
      const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
      const sheets = await readWorkbook(workbook({
        'xl/workbook.xml': `<workbook xmlns="${SHEET_NS}" xmlns:r="${REL}"><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1"><v>1</v></c></row>'),
        'xl/worksheets/sheet2.xml': sheetXml('<row><c r="A1"><v>2</v></c></row>'),
      }));

      expect(sheets.map((sheet) => sheet.name)).toEqual(['Budget', 'Sheet 2']);
    });

    it('shows a number the way its cell style formats it, and keeps the raw number for totals', async () => {
      const [sheet] = await readWorkbook(workbook({
        'xl/styles.xml': `<styleSheet xmlns="${SHEET_NS}"><fonts><font/><font><b/></font></fonts><cellXfs><xf numFmtId="0" fontId="0"/><xf numFmtId="3" fontId="1"/></cellXfs></styleSheet>`,
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1" s="1"><v>40000</v></c><c r="B1" s="0"><v>40000</v></c><c r="C1"><v>40000</v></c></row>'),
      }));

      expect(sheet.rows[0]).toEqual([
        { text: (40000).toLocaleString(undefined, { useGrouping: true }), value: 40000, bold: true },
        { text: '40000', value: 40000 },
        { text: '40000', value: 40000 },
      ]);
    });
  });

  describe('cell text', () => {
    it('resolves a shared string by index', async () => {
      const container = await renderSheet({
        'xl/sharedStrings.xml': sharedXml(['<t>zero</t>', '<t>one</t>']),
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1" t="s"><v>1</v></c></row>'),
      });

      expect(cellsText(container)).toBe('one');
    });

    it('joins the runs of a shared string', async () => {
      const container = await renderSheet({
        'xl/sharedStrings.xml': sharedXml(['<r><t>a</t></r><r><t>b</t></r>']),
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1" t="s"><v>0</v></c></row>'),
      });

      expect(cellsText(container)).toBe('ab');
    });

    it('renders an empty cell for a shared index that is not there', async () => {
      const container = await renderSheet({
        'xl/sharedStrings.xml': sharedXml(['<t>only</t>']),
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1" t="s"><v>9</v></c></row>'),
      });

      expect(container.querySelector('td')?.textContent).toBe('');
    });

    it('joins the runs of an inline string', async () => {
      const container = await renderSheet({
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1" t="inlineStr"><is><t>a</t><t>b</t></is></c></row>'),
      });

      expect(cellsText(container)).toBe('ab');
    });

    it('reads a plain value cell', async () => {
      const container = await renderSheet({
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1"><v>42</v></c></row>'),
      });

      expect(cellsText(container)).toBe('42');
    });

    it('renders an empty cell when there is no value at all', async () => {
      const container = await renderSheet({
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1"/></row>'),
      });

      expect(container.querySelector('td')?.textContent).toBe('');
    });

    it('resolves a shared cell with no value element to the first shared string', async () => {
      const container = await renderSheet({
        'xl/sharedStrings.xml': sharedXml(['<t>zero</t>', '<t>one</t>']),
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1" t="s"/></row>'),
      });

      expect(container.querySelector('td')?.textContent).toBe('zero');
    });

    it('renders an empty cell when the workbook has no sharedStrings part', async () => {
      const container = await renderSheet({
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1" t="s"><v>0</v></c></row>'),
      });

      expect(container.querySelector('td')?.textContent).toBe('');
    });
  });

  describe('numeric alignment', () => {
    it('marks a plain number as numeric', async () => {
      const container = await renderSheet({
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1"><v>42</v></c></row>'),
      });

      expect(container.querySelector('td')?.className).toBe('blok-file-preview-xlsx-num');
    });

    it('leaves a shared string unmarked even when it looks like a number', async () => {
      const container = await renderSheet({
        'xl/sharedStrings.xml': sharedXml(['<t>42</t>']),
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1" t="s"><v>0</v></c></row>'),
      });

      expect(container.querySelector('td')?.className).toBe('');
    });

    it('leaves a formula string result unmarked', async () => {
      const container = await renderSheet({
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1" t="str"><v>42</v></c></row>'),
      });

      expect(container.querySelector('td')?.className).toBe('');
    });

    it('leaves an inline string that looks like a number unmarked', async () => {
      const container = await renderSheet({
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1" t="inlineStr"><is><t>42</t></is></c></row>'),
      });

      expect(container.querySelector('td')?.textContent).toBe('42');
      expect(container.querySelector('td')?.className).toBe('');
    });

    it('leaves non-numeric text unmarked', async () => {
      const container = await renderSheet({
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1"><v>abc</v></c></row>'),
      });

      expect(container.querySelector('td')?.className).toBe('');
    });

    it('leaves a blank cell unmarked', async () => {
      const container = await renderSheet({
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1"><v>   </v></c></row>'),
      });

      expect(container.querySelector('td')?.className).toBe('');
    });
  });

  describe('column placement', () => {
    it('keeps a sparse row aligned by padding the gaps', async () => {
      const container = await renderSheet({
        'xl/worksheets/sheet1.xml': sheetXml(
          '<row><c r="A1" t="inlineStr"><is><t>a</t></is></c><c r="C1" t="inlineStr"><is><t>c</t></is></c></row>',
        ),
      });

      expect(rowTexts(container)).toStrictEqual([['a', '', 'c']]);
    });

    it('reads a two-letter column reference in base 26', async () => {
      const container = await renderSheet({
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="AA1" t="inlineStr"><is><t>x</t></is></c></row>'),
      });

      expect(rowTexts(container)[0]).toHaveLength(27);
      expect(rowTexts(container)[0][26]).toBe('x');
    });

    it('falls back to document order for a cell with no reference', async () => {
      const container = await renderSheet({
        'xl/worksheets/sheet1.xml': sheetXml(
          '<row><c t="inlineStr"><is><t>a</t></is></c><c t="inlineStr"><is><t>b</t></is></c></row>',
        ),
      });

      expect(rowTexts(container)).toStrictEqual([['a', 'b']]);
    });

    it('reads a reference with no column letters as the first column', async () => {
      const container = await renderSheet({
        'xl/worksheets/sheet1.xml': sheetXml('<row><c r="1" t="inlineStr"><is><t>a</t></is></c></row>'),
      });

      expect(rowTexts(container)).toStrictEqual([['']]);
    });
  });

  describe('xlsx untrusted packages', () => {
    it('leaves out a sheet that declares a DOCTYPE, so entities never expand', async () => {
      const bomb = '<?xml version="1.0"?><!DOCTYPE w [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">]>'
        + `<worksheet xmlns="${SHEET_NS}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&b;</t></is></c></row></sheetData></worksheet>`;
      const container = document.createElement('div');

      await renderXlsxInto(await workbook({ 'xl/worksheets/sheet1.xml': bomb }), container);

      expect(container.querySelector('td')).toBeNull();
      expect(cellsText(container)).toBe('');
    });

    it('still shows the good sheets when one sheet is not well-formed XML', async () => {
      const c = await renderSheet({
        'xl/worksheets/sheet1.xml': sheetXml('<row r="1"><c r="A1"><v>7</v></c></row>'),
        'xl/worksheets/sheet2.xml': `<?xml version="1.0"?><worksheet xmlns="${SHEET_NS}"><sheetData>`,
      });

      expect(rowTexts(c)).toEqual([['7']]);
    });

    it('refuses a sheet that inflates past the preview limit', async () => {
      const buf = workbook({
        'xl/worksheets/sheet1.xml': sheetXml(`<row r="1"><c r="A1" t="inlineStr"><is><t>${'a'.repeat(65 * 1024 * 1024)}</t></is></c></row>`),
      });

      await expect(renderXlsxInto(buf, document.createElement('div'))).rejects.toThrow(/too large/);
    }, 30_000);
  });

  describe('fillOfficeBody', () => {
    const options = (): FilePreviewOptions => ({
      url: 'blob:file',
      fileName: 'report.docx',
      labels: { close: 'Close', error: 'Preview failed', download: 'Save file' },
    });

    const sheetBuffer = async (): Promise<ArrayBuffer> => workbook({
      'xl/worksheets/sheet1.xml': sheetXml('<row><c r="A1" t="inlineStr"><is><t>one</t></is></c></row>'),
    });

    it('shows the error block and no office container when the fetch fails', async () => {
      loaders.loadBinaryPreview.mockResolvedValue({ ok: false, reason: 'fetch-error' });
      const body = document.createElement('div');

      await fillOfficeBody(body, options(), 'xlsx', () => false);

      // A failed fetch must not pull a renderer chunk in to render nothing.
      expect(loaders.openZipParts).not.toHaveBeenCalled();
      expect(body.querySelector('[data-role="file-preview-error-title"]')?.textContent).toBe('Preview failed');
      expect(body.querySelector('.blok-file-preview-office')).toBeNull();
    });

    it('renders a workbook into a kind-named container', async () => {
      loaders.loadBinaryPreview.mockResolvedValue({ ok: true, buf: await sheetBuffer() });
      const body = document.createElement('div');

      await fillOfficeBody(body, options(), 'xlsx', () => false);

      const container = body.querySelector<HTMLElement>('.blok-file-preview-office');

      expect(body.children).toHaveLength(1);
      expect(container?.className).toBe('blok-file-preview-office blok-file-preview-xlsx');
      expect(container?.getAttribute('data-role')).toBe('file-preview-xlsx');
      expect(container === null || container === undefined ? null : cellsText(container)).toBe('one');
      expect(loaders.loadPptxRenderer).not.toHaveBeenCalled();
    });

    it('hands a docx body to the docx renderer', async () => {
      const buf = new ArrayBuffer(8);
      const render = vi.fn<(data: ArrayBuffer, host: HTMLElement) => Promise<() => void>>(async () => () => undefined);

      loaders.loadBinaryPreview.mockResolvedValue({ ok: true, buf });
      loaders.loadDocxRenderer.mockResolvedValue(render);
      const body = document.createElement('div');

      await fillOfficeBody(body, options(), 'docx', () => false);

      expect(render).toHaveBeenCalledTimes(1);
      expect(render.mock.calls[0][0]).toBe(buf);
      expect(render.mock.calls[0][1].className).toBe('blok-file-preview-office blok-file-preview-docx');
      expect(loaders.loadPptxRenderer).not.toHaveBeenCalled();
    });

    it('passes the docx release function to the caller', async () => {
      const release = vi.fn();
      const onRelease = vi.fn();
      loaders.loadBinaryPreview.mockResolvedValue({ ok: true, buf: new ArrayBuffer(8) });
      loaders.loadDocxRenderer.mockResolvedValue(vi.fn(async () => release));

      await fillOfficeBody(document.createElement('div'), options(), 'docx', () => false, onRelease);

      expect(onRelease).toHaveBeenCalledWith(release);
      expect(release).not.toHaveBeenCalled();
    });

    it('releases the docx resources at once when the modal closed while it rendered', async () => {
      const release = vi.fn();
      const onRelease = vi.fn();
      const closed = { value: false };
      loaders.loadBinaryPreview.mockResolvedValue({ ok: true, buf: new ArrayBuffer(8) });
      loaders.loadDocxRenderer.mockResolvedValue(vi.fn(async () => {
        closed.value = true;

        return release;
      }));

      await fillOfficeBody(document.createElement('div'), options(), 'docx', () => closed.value, onRelease);

      expect(release).toHaveBeenCalledTimes(1);
      expect(onRelease).not.toHaveBeenCalled();
    });

    it('hands a pptx body to the pptx viewer', async () => {
      const buf = new ArrayBuffer(8);
      const open = vi.fn<(data: ArrayBuffer, host: HTMLElement) => Promise<unknown>>(async () => ({}));

      loaders.loadBinaryPreview.mockResolvedValue({ ok: true, buf });
      loaders.loadPptxRenderer.mockResolvedValue({ open });
      const body = document.createElement('div');

      await fillOfficeBody(body, options(), 'pptx', () => false);

      expect(open).toHaveBeenCalledTimes(1);
      expect(open.mock.calls[0][0]).toBe(buf);
      // The viewer draws into the filmstrip, inside the pptx container.
      expect(open.mock.calls[0][1].getAttribute('data-role')).toBe('file-preview-film');
      expect(open.mock.calls[0][1].parentElement?.getAttribute('data-role')).toBe('file-preview-pptx');
      expect(loaders.loadDocxRenderer).not.toHaveBeenCalled();
    });

    it('warns with the failing kind and shows the error block when the renderer throws', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      loaders.loadBinaryPreview.mockResolvedValue({ ok: true, buf: new ArrayBuffer(8) });
      loaders.loadDocxRenderer.mockResolvedValue(vi.fn(async () => {
        throw new Error('boom');
      }));
      const body = document.createElement('div');

      await fillOfficeBody(body, options(), 'docx', () => false);

      expect(warn.mock.calls[0][0]).toBe('[blok] Failed to render docx preview:');
      expect(warn.mock.calls[0][1]).toStrictEqual(new Error('boom'));
      expect(body.querySelector('[data-role="file-preview-error-title"]')?.textContent).toBe('Preview failed');
    });

    it('keeps the container when the modal closed during a failing render', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      loaders.loadBinaryPreview.mockResolvedValue({ ok: true, buf: new ArrayBuffer(8) });
      loaders.loadDocxRenderer.mockResolvedValue(vi.fn(async () => {
        throw new Error('boom');
      }));
      const isClosed = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
      const body = document.createElement('div');

      await fillOfficeBody(body, options(), 'docx', isClosed);

      expect(body.querySelector('[data-role="file-preview-error"]')).toBeNull();
      expect(body.querySelector('.blok-file-preview-office')).not.toBeNull();
    });
  });
});
