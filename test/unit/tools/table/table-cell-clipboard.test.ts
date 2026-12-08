import { describe, it, expect } from 'vitest';
import type { ClipboardBlockData, TableCellsClipboard } from '../../../../src/tools/table/types';
import {
  serializeCellsToClipboard,
  buildClipboardHtml,
  buildClipboardPlainText,
  parseClipboardHtml,
  parseGenericHtmlTable,
  parsePlainTextGrid,
} from '../../../../src/tools/table/table-cell-clipboard';

describe('table-cell-clipboard', () => {
  // ---------------------------------------------------------------------------
  // serializeCellsToClipboard
  // ---------------------------------------------------------------------------
  describe('serializeCellsToClipboard', () => {
    it('should produce a 2D grid from flat cell-block pairs', () => {
      const entries = [
        { row: 0, col: 0, blocks: [{ tool: 'paragraph', data: { text: 'A' } }] },
        { row: 0, col: 1, blocks: [{ tool: 'paragraph', data: { text: 'B' } }] },
        { row: 1, col: 0, blocks: [{ tool: 'paragraph', data: { text: 'C' } }] },
        { row: 1, col: 1, blocks: [{ tool: 'paragraph', data: { text: 'D' } }] },
      ];

      const result = serializeCellsToClipboard(entries);

      expect(result.rows).toBe(2);
      expect(result.cols).toBe(2);
      expect(result.cells).toEqual([
        [
          { blocks: [{ tool: 'paragraph', data: { text: 'A' } }] },
          { blocks: [{ tool: 'paragraph', data: { text: 'B' } }] },
        ],
        [
          { blocks: [{ tool: 'paragraph', data: { text: 'C' } }] },
          { blocks: [{ tool: 'paragraph', data: { text: 'D' } }] },
        ],
      ]);
    });

    it('should normalize row/col offsets to start at 0', () => {
      const entries = [
        { row: 2, col: 3, blocks: [{ tool: 'paragraph', data: { text: 'X' } }] },
        { row: 2, col: 4, blocks: [{ tool: 'paragraph', data: { text: 'Y' } }] },
        { row: 3, col: 3, blocks: [{ tool: 'paragraph', data: { text: 'Z' } }] },
        { row: 3, col: 4, blocks: [{ tool: 'paragraph', data: { text: 'W' } }] },
      ];

      const result = serializeCellsToClipboard(entries);

      expect(result.rows).toBe(2);
      expect(result.cols).toBe(2);
      expect(result.cells[0][0].blocks[0].data.text).toBe('X');
      expect(result.cells[0][1].blocks[0].data.text).toBe('Y');
      expect(result.cells[1][0].blocks[0].data.text).toBe('Z');
      expect(result.cells[1][1].blocks[0].data.text).toBe('W');
    });

    it('should handle cells with multiple blocks', () => {
      const entries = [
        {
          row: 0,
          col: 0,
          blocks: [
            { tool: 'paragraph', data: { text: 'First' } },
            { tool: 'header', data: { text: 'Second', level: 2 } },
          ],
        },
      ];

      const result = serializeCellsToClipboard(entries);

      expect(result.rows).toBe(1);
      expect(result.cols).toBe(1);
      expect(result.cells[0][0].blocks).toHaveLength(2);
      expect(result.cells[0][0].blocks[0].tool).toBe('paragraph');
      expect(result.cells[0][0].blocks[1].tool).toBe('header');
    });

    it('should handle empty cells (blocks: [])', () => {
      const entries = [
        { row: 0, col: 0, blocks: [] as ClipboardBlockData[] },
        { row: 0, col: 1, blocks: [{ tool: 'paragraph', data: { text: 'Hello' } }] },
      ];

      const result = serializeCellsToClipboard(entries);

      expect(result.cells[0][0].blocks).toEqual([]);
      expect(result.cells[0][1].blocks).toHaveLength(1);
    });

    it('should return empty payload for empty input', () => {
      const result = serializeCellsToClipboard([]);

      expect(result.rows).toBe(0);
      expect(result.cols).toBe(0);
      expect(result.cells).toEqual([]);
    });

    it('should preserve color and textColor from entries', () => {
      const entries = [
        { row: 0, col: 0, blocks: [{ tool: 'paragraph', data: { text: 'A' } }], color: '#ff0000', textColor: '#ffffff' },
        { row: 0, col: 1, blocks: [{ tool: 'paragraph', data: { text: 'B' } }], color: '#00ff00' },
        { row: 1, col: 0, blocks: [{ tool: 'paragraph', data: { text: 'C' } }], textColor: '#0000ff' },
        { row: 1, col: 1, blocks: [{ tool: 'paragraph', data: { text: 'D' } }] },
      ];

      const result = serializeCellsToClipboard(entries);

      expect(result.cells[0][0]).toEqual({
        blocks: [{ tool: 'paragraph', data: { text: 'A' } }],
        color: '#ff0000',
        textColor: '#ffffff',
      });
      expect(result.cells[0][1]).toEqual({
        blocks: [{ tool: 'paragraph', data: { text: 'B' } }],
        color: '#00ff00',
      });
      expect(result.cells[1][0]).toEqual({
        blocks: [{ tool: 'paragraph', data: { text: 'C' } }],
        textColor: '#0000ff',
      });
      // No color or textColor — should not have the keys
      expect(result.cells[1][1]).toEqual({
        blocks: [{ tool: 'paragraph', data: { text: 'D' } }],
      });
    });

    it('should not include color/textColor keys when they are undefined', () => {
      const entries = [
        { row: 0, col: 0, blocks: [{ tool: 'paragraph', data: { text: 'X' } }], color: undefined, textColor: undefined },
      ];

      const result = serializeCellsToClipboard(entries);

      expect(result.cells[0][0]).toEqual({
        blocks: [{ tool: 'paragraph', data: { text: 'X' } }],
      });
      expect('color' in result.cells[0][0]).toBe(false);
      expect('textColor' in result.cells[0][0]).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // buildClipboardHtml
  // ---------------------------------------------------------------------------
  describe('buildClipboardHtml', () => {
    it('should produce a <table> with data-blok-table-cells attribute', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{ blocks: [{ tool: 'paragraph', data: { text: 'Hello' } }] }]],
      };

      const html = buildClipboardHtml(payload);

      expect(html).toContain('<table');
      expect(html).toContain('data-blok-table-cells');
    });

    it('should embed valid JSON in the data attribute', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{ blocks: [{ tool: 'paragraph', data: { text: 'Test' } }] }]],
      };

      const html = buildClipboardHtml(payload);

      // Extract the single-quoted attribute value using regex
      const match = html.match(/data-blok-table-cells='([^']*)'/);

      expect(match).not.toBeNull();

      // Unescape HTML entities before parsing
      const jsonStr = match?.[1]?.replace(/&#39;/g, "'") ?? '';
      const parsed = JSON.parse(jsonStr);

      expect(parsed).toEqual(payload);
    });

    it('should have <td> cells with text content', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 2,
        cells: [
          [
            { blocks: [{ tool: 'paragraph', data: { text: 'Cell A' } }] },
            { blocks: [{ tool: 'paragraph', data: { text: 'Cell B' } }] },
          ],
        ],
      };

      const html = buildClipboardHtml(payload);

      expect(html).toContain('<td>Cell A</td>');
      expect(html).toContain('<td>Cell B</td>');
    });

    it('serializes list blocks as list markup in the visible td HTML (regression: copied cell lists flattened when pasted into external apps)', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [
          [
            {
              blocks: [
                { tool: 'paragraph', data: { text: 'Intro' } },
                { tool: 'list', data: { text: 'alpha', style: 'unordered', checked: false, depth: 0 } },
                { tool: 'list', data: { text: 'nested', style: 'unordered', checked: false, depth: 1 } },
                { tool: 'list', data: { text: 'first', style: 'ordered', checked: false, depth: 0 } },
              ],
            },
          ],
        ],
      };

      const html = buildClipboardHtml(payload);

      expect(html).toContain(
        '<td>Intro<ul><li aria-level="1">alpha</li><li aria-level="2">nested</li></ul>'
        + '<ol><li aria-level="1">first</li></ol></td>'
      );
    });

    it('keeps legacy items-array blocks readable in the visible td HTML', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{ blocks: [{ tool: 'list', data: { items: ['x', 'y'] } }] }]],
      };

      const html = buildClipboardHtml(payload);

      expect(html).toContain('<td>x y</td>');
    });

    it('should handle cells with empty blocks (empty <td>)', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{ blocks: [] }]],
      };

      const html = buildClipboardHtml(payload);

      expect(html).toContain('<td></td>');
    });
  });

  // ---------------------------------------------------------------------------
  // buildClipboardPlainText
  // ---------------------------------------------------------------------------
  describe('buildClipboardPlainText', () => {
    it('should produce tab-separated rows with newline separators', () => {
      const payload: TableCellsClipboard = {
        rows: 2,
        cols: 2,
        cells: [
          [
            { blocks: [{ tool: 'paragraph', data: { text: 'A' } }] },
            { blocks: [{ tool: 'paragraph', data: { text: 'B' } }] },
          ],
          [
            { blocks: [{ tool: 'paragraph', data: { text: 'C' } }] },
            { blocks: [{ tool: 'paragraph', data: { text: 'D' } }] },
          ],
        ],
      };

      const text = buildClipboardPlainText(payload);

      expect(text).toBe('A\tB\nC\tD');
    });

    it('should join multiple blocks in a cell with spaces', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [
          [
            {
              blocks: [
                { tool: 'paragraph', data: { text: 'First' } },
                { tool: 'paragraph', data: { text: 'Second' } },
              ],
            },
          ],
        ],
      };

      const text = buildClipboardPlainText(payload);

      expect(text).toBe('First Second');
    });

    it('should handle empty cells as empty strings', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 2,
        cells: [
          [
            { blocks: [] },
            { blocks: [{ tool: 'paragraph', data: { text: 'Hello' } }] },
          ],
        ],
      };

      const text = buildClipboardPlainText(payload);

      expect(text).toBe('\tHello');
    });

    it('should strip HTML tags and return only visible text', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [
          [
            {
              blocks: [{
                tool: 'paragraph',
                data: { text: '<mark style="color: rgb(68, 131, 97);"><strong>Complete</strong></mark>' },
              }],
            },
          ],
        ],
      };

      const text = buildClipboardPlainText(payload);

      expect(text).toBe('Complete');
    });
  });

  // ---------------------------------------------------------------------------
  // parseClipboardHtml
  // ---------------------------------------------------------------------------
  describe('parseClipboardHtml', () => {
    it('should extract TableCellsClipboard from HTML with data attribute', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{ blocks: [{ tool: 'paragraph', data: { text: 'Test' } }] }]],
      };

      const html = buildClipboardHtml(payload);
      const result = parseClipboardHtml(html);

      expect(result).toEqual(payload);
    });

    it('keeps column widths that match the copied columns', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 2,
        cells: [[{ blocks: [] }, { blocks: [] }]],
        colWidths: [140, 220.5],
      };

      expect(parseClipboardHtml(buildClipboardHtml(payload))?.colWidths).toEqual([140, 220.5]);
    });

    it.each([
      ['a wrong count', [140]],
      ['a zero width', [140, 0]],
      ['a negative width', [140, -5]],
      ['a non-number', [140, '220']],
      ['a non-array', 'wide'],
    ])('drops column widths with %s', (_label, colWidths) => {
      const html = buildClipboardHtml({
        rows: 1,
        cols: 2,
        cells: [[{ blocks: [] }, { blocks: [] }]],
        colWidths,
      } as unknown as TableCellsClipboard);

      const result = parseClipboardHtml(html);

      expect(result).not.toBeNull();
      expect(result).not.toHaveProperty('colWidths');
    });

    it('should roundtrip: buildClipboardHtml -> parseClipboardHtml returns same data', () => {
      const payload: TableCellsClipboard = {
        rows: 2,
        cols: 3,
        cells: [
          [
            { blocks: [{ tool: 'paragraph', data: { text: 'A' } }] },
            { blocks: [{ tool: 'header', data: { text: 'B', level: 2 } }] },
            { blocks: [] },
          ],
          [
            {
              blocks: [
                { tool: 'paragraph', data: { text: 'D' } },
                { tool: 'paragraph', data: { text: 'E' } },
              ],
            },
            { blocks: [{ tool: 'paragraph', data: { text: 'F' } }] },
            { blocks: [{ tool: 'list', data: { items: ['x', 'y'] } }] },
          ],
        ],
      };

      const html = buildClipboardHtml(payload);
      const result = parseClipboardHtml(html);

      expect(result).toEqual(payload);
    });

    it('should roundtrip color and textColor through HTML clipboard', () => {
      const payload: TableCellsClipboard = {
        rows: 2,
        cols: 2,
        cells: [
          [
            { blocks: [{ tool: 'paragraph', data: { text: 'A' } }], color: '#ff0000', textColor: '#ffffff' },
            { blocks: [{ tool: 'paragraph', data: { text: 'B' } }], color: '#00ff00' },
          ],
          [
            { blocks: [{ tool: 'paragraph', data: { text: 'C' } }], textColor: '#0000ff' },
            { blocks: [{ tool: 'paragraph', data: { text: 'D' } }] },
          ],
        ],
      };

      const html = buildClipboardHtml(payload);
      const result = parseClipboardHtml(html);

      expect(result).toEqual(payload);
    });

    it('should return null for HTML without the data attribute', () => {
      const html = '<table><tr><td>Hello</td></tr></table>';
      const result = parseClipboardHtml(html);

      expect(result).toBeNull();
    });

    it('should return null for non-table HTML', () => {
      const html = '<div><p>Not a table</p></div>';
      const result = parseClipboardHtml(html);

      expect(result).toBeNull();
    });

    it('should return null for invalid JSON in data attribute', () => {
      const html = '<table data-blok-table-cells="not-valid-json"><tr><td>X</td></tr></table>';
      const result = parseClipboardHtml(html);

      expect(result).toBeNull();
    });

    it('should decode &lt; and &gt; entities that browsers introduce during clipboard re-serialization', () => {
      // When navigator.clipboard.write() roundtrips through the browser,
      // the browser re-serializes the HTML and encodes < > inside attribute
      // values as &lt; &gt;. This caused styled cell content (mark, bold, etc.)
      // to display as raw HTML text after paste.
      const html = '<table data-blok-table-cells="{&quot;rows&quot;:1,&quot;cols&quot;:1,&quot;cells&quot;:[[{&quot;blocks&quot;:[{&quot;tool&quot;:&quot;paragraph&quot;,&quot;data&quot;:{&quot;text&quot;:&quot;&lt;strong&gt;Hello&lt;/strong&gt;&quot;}}]}]]}"><tr><td><strong>Hello</strong></td></tr></table>';

      const result = parseClipboardHtml(html);

      expect(result).not.toBeNull();
      expect(result?.cells[0][0].blocks[0].data.text).toBe('<strong>Hello</strong>');
    });

    it('should decode &amp; entities without double-decoding', () => {
      // Text containing & characters: "A &amp; B" → browser encodes & as &amp;
      // inside the attribute, so &amp; in JSON becomes &amp;amp; in the attribute.
      const html = '<table data-blok-table-cells="{&quot;rows&quot;:1,&quot;cols&quot;:1,&quot;cells&quot;:[[{&quot;blocks&quot;:[{&quot;tool&quot;:&quot;paragraph&quot;,&quot;data&quot;:{&quot;text&quot;:&quot;A &amp;amp; B&quot;}}]}]]}"><tr><td>A &amp; B</td></tr></table>';

      const result = parseClipboardHtml(html);

      expect(result).not.toBeNull();
      expect(result?.cells[0][0].blocks[0].data.text).toBe('A &amp; B');
    });

    it('should decode mark with style attributes after clipboard round-trip', () => {
      const html = '<table data-blok-table-cells="{&quot;rows&quot;:1,&quot;cols&quot;:1,&quot;cells&quot;:[[{&quot;blocks&quot;:[{&quot;tool&quot;:&quot;paragraph&quot;,&quot;data&quot;:{&quot;text&quot;:&quot;&lt;mark style=\\&quot;color: rgb(68, 131, 97); background-color: transparent;\\&quot;&gt;&lt;i&gt;&lt;strong&gt;Done&lt;/strong&gt;&lt;/i&gt;&lt;/mark&gt;&quot;}}]}]]}"><tr><td><mark><i><strong>Done</strong></i></mark></td></tr></table>';

      const result = parseClipboardHtml(html);

      expect(result).not.toBeNull();
      expect(result?.cells[0][0].blocks[0].data.text).toBe(
        '<mark style="color: rgb(68, 131, 97); background-color: transparent;"><i><strong>Done</strong></i></mark>'
      );
    });

    it('should sanitize <img onerror> XSS payload out of cell block text', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{ blocks: [{ tool: 'paragraph', data: { text: '<img src=x onerror=alert(1)>' } }] }]],
      };

      const html = buildClipboardHtml(payload);
      const result = parseClipboardHtml(html);

      expect(result).not.toBeNull();

      const text = result?.cells[0][0].blocks[0].data.text;

      expect(typeof text).toBe('string');
      expect(text).not.toContain('<img');
      expect(text).not.toContain('onerror=');
    });

    it('should strip <script> from cell block text', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{ blocks: [{ tool: 'paragraph', data: { text: 'A<script>alert(1)</script>B' } }] }]],
      };

      const html = buildClipboardHtml(payload);
      const result = parseClipboardHtml(html);

      expect(result).not.toBeNull();

      const text = result?.cells[0][0].blocks[0].data.text;

      expect(typeof text).toBe('string');
      expect(text).not.toContain('<script');
      expect(text).not.toContain('alert(1)');
    });

    it('should preserve legitimate inline formatting in cell block text', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{
          blocks: [{
            tool: 'paragraph',
            data: { text: '<b>bold</b> <a href="https://x.com">l</a>' },
          }],
        }]],
      };

      const html = buildClipboardHtml(payload);
      const result = parseClipboardHtml(html);

      expect(result).not.toBeNull();

      const text = result?.cells[0][0].blocks[0].data.text;

      expect(typeof text).toBe('string');
      expect(text).toContain('<b>bold</b>');
      expect(text).toContain('href="https://x.com"');
    });
  });

  // ---------------------------------------------------------------------------
  // parseGenericHtmlTable
  // ---------------------------------------------------------------------------
  describe('parseGenericHtmlTable', () => {
    it('should parse a simple HTML table into a TableCellsClipboard', () => {
      const html = '<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      expect(result?.rows).toBe(2);
      expect(result?.cols).toBe(2);
      expect(result?.cells[0][0].blocks[0].data.text).toBe('A');
      expect(result?.cells[0][1].blocks[0].data.text).toBe('B');
      expect(result?.cells[1][0].blocks[0].data.text).toBe('C');
      expect(result?.cells[1][1].blocks[0].data.text).toBe('D');
    });

    it('preserves lists inside cells as list blocks (regression: pasted table lost bullets)', () => {
      const html = '<table><tr>'
        + '<td><ul><li>alpha</li><li>beta<ul><li>nested</li></ul></li></ul></td>'
        + '<td><ol><li>one</li></ol></td>'
        + '</tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();

      const bulletBlocks = result?.cells[0][0].blocks ?? [];

      expect(bulletBlocks.map(b => b.tool)).toEqual(['list', 'list', 'list']);
      expect(bulletBlocks[0].data).toMatchObject({ text: 'alpha', style: 'unordered', depth: 0 });
      expect(bulletBlocks[1].data).toMatchObject({ text: 'beta', style: 'unordered', depth: 0 });
      expect(bulletBlocks[2].data).toMatchObject({ text: 'nested', style: 'unordered', depth: 1 });

      const orderedBlocks = result?.cells[0][1].blocks ?? [];

      expect(orderedBlocks[0].tool).toBe('list');
      expect(orderedBlocks[0].data).toMatchObject({ text: 'one', style: 'ordered' });
    });

    it('should handle Google Docs wrapper HTML', () => {
      const html = `
        <meta charset="utf-8">
        <b id="docs-internal-guid-abc123" style="font-weight:normal;">
          <div dir="ltr">
            <table style="border:none;">
              <tbody>
                <tr>
                  <td style="padding:5pt;"><p dir="ltr"><span>Hello</span></p></td>
                  <td style="padding:5pt;"><p dir="ltr"><span>World</span></p></td>
                </tr>
              </tbody>
            </table>
          </div>
        </b>`;
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      expect(result?.rows).toBe(1);
      expect(result?.cols).toBe(2);
      expect(result?.cells[0][0].blocks[0].data.text).toBe('Hello');
      expect(result?.cells[0][1].blocks[0].data.text).toBe('World');
    });

    it('should handle th elements as cells', () => {
      const html = '<table><tr><th>Header 1</th><th>Header 2</th></tr><tr><td>Data 1</td><td>Data 2</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      expect(result?.rows).toBe(2);
      expect(result?.cols).toBe(2);
      expect(result?.cells[0][0].blocks[0].data.text).toBe('Header 1');
    });

    it('should normalize uneven column counts', () => {
      const html = '<table><tr><td>A</td><td>B</td><td>C</td></tr><tr><td>D</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      expect(result?.rows).toBe(2);
      expect(result?.cols).toBe(3);
      // Second row should be padded with empty paragraph blocks
      expect(result?.cells[1][1].blocks[0].data.text).toBe('');
      expect(result?.cells[1][2].blocks[0].data.text).toBe('');
    });

    it('should return null for HTML without a table', () => {
      const html = '<div><p>Not a table</p></div>';
      const result = parseGenericHtmlTable(html);

      expect(result).toBeNull();
    });

    it('should return null for empty string', () => {
      const result = parseGenericHtmlTable('');

      expect(result).toBeNull();
    });

    it('should return null for a table with no rows', () => {
      const html = '<table></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).toBeNull();
    });

    it('should skip HTML that contains our custom data attribute', () => {
      const html = '<table data-blok-table-cells=\'{"rows":1,"cols":1,"cells":[[{"blocks":[]}]]}\'><tr><td>X</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).toBeNull();
    });

    it('should trim whitespace from cell text', () => {
      const html = '<table><tr><td>  spaced  </td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('spaced');
    });

    it('should create paragraph blocks with tool set to paragraph', () => {
      const html = '<table><tr><td>Test</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].tool).toBe('paragraph');
    });

    // -------------------------------------------------------------------------
    // Gap B: foreign tables with colspan/rowspan were read by physical DOM
    // index — merges were dropped AND cells after a rowspan shifted into the
    // wrong logical column.
    // -------------------------------------------------------------------------

    it('honours rowspan: later-row cells land at correct logical columns', () => {
      const html = '<table><tr><td rowspan="2">Tall</td><td>B1</td></tr><tr><td>B2</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      expect(result?.rows).toBe(2);
      expect(result?.cols).toBe(2);
      expect(result?.cells[0][0].rowspan).toBe(2);
      expect(result?.cells[1][0].covered).toBe(true);
      // B2 must land in logical column 1, not column 0.
      expect(result?.cells[1][1].blocks[0].data.text).toBe('B2');
    });

    it('honours colspan: covered slots are flagged and spans recorded', () => {
      const html = '<table><tr><td colspan="2">Wide</td></tr><tr><td>A</td><td>B</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      expect(result?.rows).toBe(2);
      expect(result?.cols).toBe(2);
      expect(result?.cells[0][0].colspan).toBe(2);
      expect(result?.cells[0][1].covered).toBe(true);
      expect(result?.cells[1][0].blocks[0].data.text).toBe('A');
      expect(result?.cells[1][1].blocks[0].data.text).toBe('B');
    });

    it('does not stamp spans or covered flags on a plain table', () => {
      const html = '<table><tr><td>A</td><td>B</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      result?.cells.flat().forEach(cell => {
        expect(cell.colspan).toBeUndefined();
        expect(cell.rowspan).toBeUndefined();
        expect(cell.covered).toBeUndefined();
      });
    });

    it('should preserve bold formatting from Google Docs style spans', () => {
      const html = '<table><tr><td><span style="font-weight:700">bold text</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('<b>bold text</b>');
    });

    it('should preserve italic formatting from Google Docs style spans', () => {
      const html = '<table><tr><td><span style="font-style:italic">italic text</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('<i>italic text</i>');
    });

    it('should split paragraph boundaries into separate blocks', () => {
      const html = '<table><tr><td><p>line one</p><p>line two</p></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks).toHaveLength(2);
      expect(result?.cells[0][0].blocks[0].data.text).toBe('line one');
      expect(result?.cells[0][0].blocks[1].data.text).toBe('line two');
    });

    it('should produce one block for single-paragraph cells', () => {
      const html = '<table><tr><td><p>only line</p></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks).toHaveLength(1);
      expect(result?.cells[0][0].blocks[0].data.text).toBe('only line');
    });

    it('should preserve links with href', () => {
      const html = '<table><tr><td><a href="https://example.com">click here</a></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('<a href="https://example.com">click here</a>');
    });

    it('should handle nested bold and italic in same span', () => {
      const html = '<table><tr><td><span style="font-weight:700;font-style:italic">bold italic</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('<b><i>bold italic</i></b>');
    });

    it('should handle Google Docs table with mixed formatting', () => {
      const html = `<table><tr>
        <td><p><span style="font-weight:700">Name</span></p></td>
        <td><p><span>plain</span></p></td>
      </tr></table>`;
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('<b>Name</b>');
      expect(result?.cells[0][1].blocks[0].data.text).toBe('plain');
    });

    it('should not leave trailing br tags', () => {
      const html = '<table><tr><td><p>only line</p></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).not.toMatch(/<br>$/);
    });

    it('should handle font-weight bold keyword', () => {
      const html = '<table><tr><td><span style="font-weight:bold">bold text</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('<b>bold text</b>');
    });

    it('should strip disallowed tags but keep their text', () => {
      // <u> is an inline mark cells keep; <big> is not.
      const html = '<table><tr><td><div><big>big</big></div></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('big');
    });

    it('should still return plain text for cells without formatting', () => {
      const html = '<table><tr><td>plain text</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('plain text');
    });

    // -------------------------------------------------------------------------
    // Google Docs color import — inline text colors
    // -------------------------------------------------------------------------

    it('should convert color span to <mark> with color style in cell content', () => {
      const html = '<table><tr><td><span style="color: rgb(255, 0, 0)">red text</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('<mark style="color: #d44c47; background-color: transparent;">red text</mark>');
    });

    it('should read the cell color from the background shorthand', () => {
      const html = '<table><tr><td style="background: #fbecdd">bg</td></tr></table>';

      expect(parseGenericHtmlTable(html)?.cells[0][0].color).toBe('#fbecdd');
    });

    it('should convert background-color span to <mark> with background-color style in cell content', () => {
      const html = '<table><tr><td><span style="background-color: rgb(255, 255, 0)">highlighted</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('<mark style="background-color: #fbf3db;">highlighted</mark>');
    });

    it('should convert bold+color span to nested <b><mark> in cell content', () => {
      const html = '<table><tr><td><span style="font-weight:700; color: rgb(255, 0, 0)">bold red</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('<b><mark style="color: #d44c47; background-color: transparent;">bold red</mark></b>');
    });

    it('should not create <mark> for default black text color in cell content', () => {
      const html = '<table><tr><td><span style="color: rgb(0, 0, 0)">normal text</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).not.toContain('<mark');
    });

    it('should convert span with both color and background-color to <mark> with both styles', () => {
      const html = '<table><tr><td><span style="color: rgb(255, 0, 0); background-color: rgb(255, 255, 0)">colored highlighted</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe(
        '<mark style="color: #d44c47; background-color: #fbf3db;">colored highlighted</mark>'
      );
    });

    it('should convert italic+color span to nested <i><mark> in cell content', () => {
      const html = '<table><tr><td><span style="font-style:italic; color: rgb(0, 0, 255)">italic blue</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('<i><mark style="color: #337ea9; background-color: transparent;">italic blue</mark></i>');
    });

    // -------------------------------------------------------------------------
    // Google Docs color import — cell-level background color
    // -------------------------------------------------------------------------

    it('should extract cell background-color from td style as cell color', () => {
      const html = '<table><tr><td style="background-color: rgb(255, 0, 0)">red cell</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].color).toBe('#fdebec');
      expect(result?.cells[0][0].blocks[0].data.text).toBe('red cell');
    });

    it('should not set color property when td has no background-color', () => {
      const html = '<table><tr><td>plain cell</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].color).toBeUndefined();
    });

    it('should extract cell background-color from th style as cell color', () => {
      const html = '<table><tr><th style="background-color: rgb(0, 128, 255)">blue header</th></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].color).toBe('#e7f3f8');
    });

    it('should handle both cell background-color and inline text color together', () => {
      const html = '<table><tr><td style="background-color: rgb(255, 255, 0)"><span style="color: rgb(255, 0, 0)">red on yellow</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].color).toBe('#fbf3db');
      expect(result?.cells[0][0].blocks[0].data.text).toBe('<mark style="color: #d44c47; background-color: transparent;">red on yellow</mark>');
    });

    it('should extract cell background-color from realistic Google Docs table HTML', () => {
      const html = `
        <table style="border:none;border-collapse:collapse;">
          <tbody>
            <tr>
              <td style="border:solid #000 0.5pt;padding:5pt;background-color:#ff0000;">
                <p dir="ltr"><span style="color: rgb(255, 255, 255); font-weight:700">White bold on red</span></p>
              </td>
              <td style="border:solid #000 0.5pt;padding:5pt;">
                <p dir="ltr"><span>Normal cell</span></p>
              </td>
            </tr>
          </tbody>
        </table>`;
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].color).toBe('#fdebec');
      expect(result?.cells[0][0].blocks[0].data.text).toContain('<b>');
      expect(result?.cells[0][0].blocks[0].data.text).toContain('<mark');
      expect(result?.cells[0][1].color).toBeUndefined();
    });

    it('does not create <mark> for transparent background-color in cell spans (realistic Google Docs)', () => {
      const html = `<table><tbody>
        <tr><td><p><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-weight:400;">plain text</span></p></td></tr>
      </tbody></table>`;
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('plain text');
      expect(result?.cells[0][0].blocks[0].data.text).not.toContain('<mark');
    });

    it('does not create <mark> for hex default black in cell spans (realistic Google Docs)', () => {
      const html = `<table><tbody>
        <tr><td><p><span style="font-size:11pt;color:#000000;background-color:transparent;font-weight:700;">bold only</span></p></td></tr>
      </tbody></table>`;
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('<b>bold only</b>');
      expect(result?.cells[0][0].blocks[0].data.text).not.toContain('<mark');
    });

    it('creates <mark> for actual highlight in cell spans (realistic Google Docs)', () => {
      const html = `<table><tbody>
        <tr><td><p><span style="font-size:11pt;color:#000000;background-color:#ffff00;font-weight:400;">highlighted</span></p></td></tr>
      </tbody></table>`;
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toContain('<mark');
      expect(result?.cells[0][0].blocks[0].data.text).toContain('background-color');
      expect(result?.cells[0][0].blocks[0].data.text).not.toMatch(/[^-]color:\s*#000000/);
    });

    it('adds background-color:transparent for text-color-only mark in cell to prevent browser default yellow', () => {
      const html = `<table><tbody>
        <tr><td><p><span style="font-size:11pt;color:#666666;background-color:transparent;font-weight:400;">gray text</span></p></td></tr>
      </tbody></table>`;
      const result = parseGenericHtmlTable(html);

      const text = result?.cells[0][0].blocks[0].data.text ?? '';

      expect(text).toContain('<mark');
      expect(text).toContain('color: #787774');
      expect(text).toContain('background-color: transparent');
    });

    // -------------------------------------------------------------------------
    // Google Docs color mapping — maps arbitrary colors to Blok presets
    // -------------------------------------------------------------------------

    it('maps span text color to Blok preset in sanitizeCellHtml', () => {
      const html = '<table><tr><td><span style="color:#ff0000">red</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      expect(result?.cells[0][0].blocks[0].data.text).toContain(
        '<mark style="color: #d44c47; background-color: transparent;">red</mark>'
      );
    });

    it('maps span background color to Blok preset in sanitizeCellHtml', () => {
      const html = '<table><tr><td><span style="background-color:#ffff00">yellow</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      expect(result?.cells[0][0].blocks[0].data.text).toContain(
        '<mark style="background-color: #fbf3db;">yellow</mark>'
      );
    });

    it('maps cell-level background color to Blok preset', () => {
      const html = '<table><tr><td style="background-color:#ff0000">red cell</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      expect(result?.cells[0][0].color).toBe('#fdebec');
    });

    it('maps cell-level rgb() background color to Blok preset', () => {
      const html = '<table><tr><td style="background-color:rgb(255, 255, 0)">yellow cell</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      expect(result?.cells[0][0].color).toBe('#fbf3db');
    });

    it('preserves background-color on <a> tag inside table cell', () => {
      const html = '<table><tr><td><a href="https://example.com" style="background-color:#fce5cd;">Link text</a></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      const text = result?.cells[0][0].blocks[0].data.text ?? '';

      expect(text).toContain('<mark');
      expect(text).toContain('background-color:');
      expect(text).toContain('Link text');
    });

    it('does not create inner mark for anchor with only color:inherit in table cell', () => {
      const html = '<table><tr><td><span style="color:#1155cc;background-color:#a64d79;"><a href="https://example.com" style="color:inherit;">Link text</a></span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      const rawText = result?.cells[0][0].blocks[0].data.text;
      const text = typeof rawText === 'string' ? rawText : '';
      const markCount = (text.match(/<mark/g) || []).length;

      expect(markCount).toBe(1);
    });

    it('drops a link color in a table cell so it uses the default link color', () => {
      const html = '<table><tr><td><a href="https://example.com"><span style="color:#1155cc;text-decoration:underline;">Link text</span></a></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      const rawText = result?.cells[0][0].blocks[0].data.text;
      const text = typeof rawText === 'string' ? rawText : '';

      expect(text).not.toContain('#337ea9');
      expect(text).toContain('Link text');
    });

    it('drops a color on the <a> itself in a table cell', () => {
      const html = '<table><tr><td><a href="https://example.com" style="color:#1155cc;">Link text</a></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      const rawText = result?.cells[0][0].blocks[0].data.text;
      const text = typeof rawText === 'string' ? rawText : '';

      expect(text).not.toContain('#337ea9');
      expect(text).toContain('Link text');
    });

    it('drops a non-blue link color in a table cell too', () => {
      const html = '<table><tr><td><a href="https://example.com"><span style="color:#ff0000;">Red link</span></a></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      const rawText = result?.cells[0][0].blocks[0].data.text;
      const text = typeof rawText === 'string' ? rawText : '';

      expect(text).not.toContain('#d44c47');
      expect(text).toContain('Red link');
    });

    // -------------------------------------------------------------------------
    // Bug #7: parseGenericHtmlTable ignores <td> text color
    // -------------------------------------------------------------------------

    it('should extract cell text color from td style as cell textColor', () => {
      const html = '<table><tr><td style="color: rgb(255, 0, 0)">red text cell</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      expect(result?.cells[0][0].textColor).toBe('#d44c47');
      expect(result?.cells[0][0].blocks[0].data.text).toBe('red text cell');
    });

    it('should extract both color and background-color from td style', () => {
      const html = '<table><tr><td style="color: rgb(255, 0, 0); background-color: rgb(255, 255, 0)">red on yellow</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result).not.toBeNull();
      expect(result?.cells[0][0].textColor).toBe('#d44c47');
      expect(result?.cells[0][0].color).toBe('#fbf3db');
    });

    it('should not set textColor when td has no color style', () => {
      const html = '<table><tr><td>plain cell</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].textColor).toBeUndefined();
    });

    it('should extract text color from th style as cell textColor', () => {
      const html = '<table><tr><th style="color: rgb(0, 0, 255)">blue header</th></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].textColor).toBe('#337ea9');
    });

    // -------------------------------------------------------------------------
    // Bug #3: default black text color on <td> should be ignored
    // -------------------------------------------------------------------------

    it('should not set textColor when td has default black rgb(0, 0, 0)', () => {
      const html = '<table><tr><td style="color: rgb(0, 0, 0)">normal text</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].textColor).toBeUndefined();
    });

    it('should not set textColor when td has default black #000000', () => {
      const html = '<table><tr><td style="color: #000000">normal text</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].textColor).toBeUndefined();
    });

    it('should not set textColor when td has black with extra spaces rgb(0,0,0)', () => {
      const html = '<table><tr><td style="color: rgb(0,0,0)">normal text</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].textColor).toBeUndefined();
    });

    it('should not set textColor when td has near-black body text (Gemini rgb(31, 31, 31))', () => {
      const html = '<table><tr><td style="color: rgb(31, 31, 31)">a</td><td style="color: #202124">b</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].textColor).toBeUndefined();
      expect(result?.cells[0][1].textColor).toBeUndefined();
    });

    it('should keep every text color preset while dropping near-black', () => {
      const presets = ['#787774', '#9f6b53', '#d9730d', '#cb9b00', '#448361', '#337ea9', '#9065b0', '#c14c8a', '#d44c47'];
      const html = `<table><tr>${presets.map(color => `<td style="color: ${color}">x</td>`).join('')}</tr></table>`;
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0].map(cell => cell.textColor)).toEqual(presets);
    });

    it('should still extract non-black text color from td alongside default-black filtering', () => {
      const html = `<table><tr>
        <td style="color: rgb(0, 0, 0)">black text</td>
        <td style="color: rgb(255, 0, 0)">red text</td>
      </tr></table>`;
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].textColor).toBeUndefined();
      expect(result?.cells[0][1].textColor).toBe('#d44c47');
    });

    // -------------------------------------------------------------------------
    // Default page background filtering — browsers (and Google Docs) include
    // the resolved page background-color on every span/cell in the clipboard
    // payload. These should not produce <mark> wrappers nor cell colors.
    // -------------------------------------------------------------------------

    it('does not create <mark> for default white page background on span', () => {
      const html = '<table><tr><td><span style="background-color: #ffffff">x</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('x');
      expect(result?.cells[0][0].blocks[0].data.text).not.toContain('<mark');
    });

    it('does not create <mark> for default dark page background on span', () => {
      const html = '<table><tr><td><span style="background-color: rgb(25, 25, 24)">x</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('x');
      expect(result?.cells[0][0].blocks[0].data.text).not.toContain('<mark');
    });

    it('does not set cell color for default white page background on td', () => {
      const html = '<table><tr><td style="background-color: #ffffff">x</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].color).toBeUndefined();
    });

    it('does not set cell color for a near-white page background on td', () => {
      const html = '<table><tr><td style="background-color: rgb(250, 250, 250)">x</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].color).toBeUndefined();
    });

    it('does not set cell color for a zero-alpha background on td', () => {
      const html = '<table><tr><td style="background-color: rgba(0, 0, 0, 0)">x</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].color).toBeUndefined();
    });

    it('does not create <mark> for a near-white page background on span', () => {
      const html = '<table><tr><td><span style="background-color: rgb(250, 250, 250)">x</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toBe('x');
      expect(result?.cells[0][0].blocks[0].data.text).not.toContain('<mark');
    });

    it('still sets cell color for a genuinely visible light gray on td (positive control)', () => {
      const html = '<table><tr><td style="background-color: rgb(217, 217, 217)">x</td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].color).toBe('#f1f1ef');
    });

    it('still creates <mark> for intentional yellow highlight on span (positive control)', () => {
      const html = '<table><tr><td><span style="background-color: rgb(255, 226, 153)">x</span></td></tr></table>';
      const result = parseGenericHtmlTable(html);

      expect(result?.cells[0][0].blocks[0].data.text).toContain('<mark');
      expect(result?.cells[0][0].blocks[0].data.text).toContain('background-color');
    });
  });

  // ---------------------------------------------------------------------------
  // Bug #13: buildClipboardHtml omits colors from <td> elements
  // ---------------------------------------------------------------------------
  describe('buildClipboardHtml — cell color styles', () => {
    it('should include background-color style on td when cell has color', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{ blocks: [{ tool: 'paragraph', data: { text: 'colored' } }], color: '#fbecdd' }]],
      };

      const html = buildClipboardHtml(payload);

      expect(html).toContain('<td style="');
      expect(html).toContain('background-color: #fbecdd');
    });

    it('should include color style on td when cell has textColor', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{ blocks: [{ tool: 'paragraph', data: { text: 'colored' } }], textColor: '#d44c47' }]],
      };

      const html = buildClipboardHtml(payload);

      expect(html).toContain('<td style="');
      expect(html).toContain('color: #d44c47');
    });

    it('should include both color and background-color on td when both are present', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{
          blocks: [{ tool: 'paragraph', data: { text: 'both' } }],
          color: '#fbf3db',
          textColor: '#d44c47',
        }]],
      };

      const html = buildClipboardHtml(payload);

      expect(html).toContain('background-color: #fbf3db');
      expect(html).toContain('color: #d44c47');
    });

    it('should not add style attribute on td when cell has no colors', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{ blocks: [{ tool: 'paragraph', data: { text: 'plain' } }] }]],
      };

      const html = buildClipboardHtml(payload);

      expect(html).toContain('<td>plain</td>');
    });
  });

  // ---------------------------------------------------------------------------
  // Loss #1: non-text cell blocks (image / code / embed) copied out as EMPTY <td>
  // ---------------------------------------------------------------------------
  describe('buildClipboardHtml — non-text blocks in the external HTML flavor', () => {
    it('renders an image block as an <img> instead of an empty cell', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{
          blocks: [{ tool: 'image', data: { file: { url: 'https://cdn.test/cat.png' }, caption: 'A cat' } }],
        }]],
      };

      const html = buildClipboardHtml(payload);

      expect(html).not.toContain('<td></td>');
      expect(html).toContain('<img src="https://cdn.test/cat.png"');
      expect(html).toContain('alt="A cat"');
    });

    it('renders a code block as <pre><code> with escaped source', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{ blocks: [{ tool: 'code', data: { code: 'if (a < b && c) {}' } }] }]],
      };

      const html = buildClipboardHtml(payload);

      expect(html).toContain('<pre><code>if (a &lt; b &amp;&amp; c) {}</code></pre>');
    });

    it('renders an embed block as an <a href>', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{ blocks: [{ tool: 'embed', data: { source: 'https://youtu.be/abc', caption: 'Clip' } }] }]],
      };

      const html = buildClipboardHtml(payload);

      expect(html).toContain('<a href="https://youtu.be/abc">Clip</a>');
    });

    it('renders a bookmark block as an <a href>', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{ blocks: [{ tool: 'bookmark', data: { url: 'https://example.com', title: 'Example' } }] }]],
      };

      const html = buildClipboardHtml(payload);

      expect(html).toContain('<a href="https://example.com">Example</a>');
    });

    it('keeps paragraph and list runs around a non-text block', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{
          blocks: [
            { tool: 'paragraph', data: { text: 'Before' } },
            { tool: 'image', data: { file: { url: 'https://cdn.test/x.png' } } },
            { tool: 'list', data: { text: 'alpha', style: 'unordered', checked: false, depth: 0 } },
          ],
        }]],
      };

      const html = buildClipboardHtml(payload);

      expect(html).toContain(
        '<td>Before<img src="https://cdn.test/x.png"><ul><li aria-level="1">alpha</li></ul></td>'
      );
    });

    it('carries non-text blocks in the plain-text flavor', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 2,
        cells: [[
          { blocks: [{ tool: 'image', data: { file: { url: 'https://cdn.test/cat.png' }, caption: 'A cat' } }] },
          { blocks: [{ tool: 'code', data: { code: 'let x = 1;' } }] },
        ]],
      };

      expect(buildClipboardPlainText(payload)).toBe('A cat\tlet x = 1;');
    });
  });

  // ---------------------------------------------------------------------------
  // Loss #2: cell placement (9-way alignment) is a dead clipboard field
  // ---------------------------------------------------------------------------
  describe('buildClipboardHtml — cell placement', () => {
    it('emits text-align / vertical-align for a placed cell', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{
          blocks: [{ tool: 'paragraph', data: { text: 'centered' } }],
          placement: 'middle-center',
        }]],
      };

      const html = buildClipboardHtml(payload);

      expect(html).toContain('text-align: center');
      expect(html).toContain('vertical-align: middle');
    });

    it('emits bottom-right placement as right/bottom alignment', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{
          blocks: [{ tool: 'paragraph', data: { text: 'br' } }],
          placement: 'bottom-right',
        }]],
      };

      const html = buildClipboardHtml(payload);

      expect(html).toContain('text-align: right');
      expect(html).toContain('vertical-align: bottom');
    });

    it('reads alignment back off a generic external table into placement', () => {
      const result = parseGenericHtmlTable(
        '<table><tr>'
        + '<td style="text-align: center; vertical-align: bottom">A</td>'
        + '<td>B</td>'
        + '</tr></table>'
      );

      expect(result?.cells[0][0].placement).toBe('bottom-center');
      expect(result?.cells[0][1].placement).toBeUndefined();
    });

    it('reads legacy align/valign/bgcolor attributes off a pasted cell', () => {
      const result = parseGenericHtmlTable(
        '<table><tr>'
        + '<td align="right" valign="bottom">A</td>'
        + '<td bgcolor="#ffff00">B</td>'
        + '<td bgcolor="javascript:alert(1)">C</td>'
        + '</tr></table>'
      );

      expect(result?.cells[0][0].placement).toBe('bottom-right');
      expect(result?.cells[0][1].color).toBeDefined();
      expect(result?.cells[0][2].color).toBeUndefined();
    });

    it('reads only a keyword from a legacy align attribute', () => {
      const result = parseGenericHtmlTable(
        '<table><tr><td align="center;background-color:#ff0000">A</td></tr></table>'
      );

      expect(result?.cells[0][0].color).toBeUndefined();
    });

    it('lets the inline style win over a legacy attribute', () => {
      const result = parseGenericHtmlTable(
        '<table><tr>'
        + '<td style="text-align: right" align="center" valign="middle">A</td>'
        + '<td style="background: transparent" bgcolor="#ffff00">B</td>'
        + '</tr></table>'
      );

      expect(result?.cells[0][0].placement).toBe('middle-right');
      expect(result?.cells[0][1].color).toBeUndefined();
    });

    it('round-trips placement through the external HTML flavor', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{ blocks: [{ tool: 'paragraph', data: { text: 'x' } }], placement: 'middle-right' }]],
      };

      // Strip the private JSON attribute so only the external flavor is read back.
      const external = buildClipboardHtml(payload).replace(/ data-blok-table-cells='[^']*'/, '');

      expect(parseGenericHtmlTable(external)?.cells[0][0].placement).toBe('middle-right');
    });

    it('adds no alignment styles when the cell has no placement', () => {
      const payload: TableCellsClipboard = {
        rows: 1,
        cols: 1,
        cells: [[{ blocks: [{ tool: 'paragraph', data: { text: 'plain' } }] }]],
      };

      const html = buildClipboardHtml(payload);

      expect(html).not.toContain('text-align');
      expect(html).not.toContain('vertical-align');
    });
  });

  // Placement left/right means the grid's start/end, so an RTL grid exports
  // the side the user sees and marks the table dir="rtl".
  describe('buildClipboardHtml — placement in an RTL grid', () => {
    const placed = (placement: TableCellsClipboard['cells'][number][number]['placement']): TableCellsClipboard => ({
      rows: 1,
      cols: 1,
      cells: [[{ blocks: [{ tool: 'paragraph', data: { text: 'x' } }], placement }]],
    });
    const stripJson = (html: string): string => html.replace(/ data-blok-table-cells='[^']*'/, '');

    it('exports *-right as text-align: left and *-left as text-align: right on a dir="rtl" table', () => {
      const end = buildClipboardHtml(placed('bottom-right'), 'rtl');
      const start = buildClipboardHtml(placed('middle-left'), 'rtl');

      expect(end).toContain('text-align: left; vertical-align: bottom');
      expect(start).toContain('text-align: right; vertical-align: middle');
      expect(end).toMatch(/^<table dir="rtl" /);
      expect(buildClipboardHtml(placed('top-center'), 'rtl')).toContain('text-align: center');
    });

    it('keeps the LTR export unchanged', () => {
      const payload = placed('bottom-right');

      expect(buildClipboardHtml(payload, 'ltr')).toBe(buildClipboardHtml(payload));
      expect(buildClipboardHtml(payload)).not.toContain('dir=');
      expect(buildClipboardHtml(payload)).toContain('text-align: right');
    });

    for (const direction of ['ltr', 'rtl'] as const) {
      for (const placement of ['top-left', 'middle-right', 'bottom-center', 'bottom-left'] as const) {
        it(`${direction}: ${placement} survives the external flavor round trip`, () => {
          const external = stripJson(buildClipboardHtml(placed(placement), direction));
          const expected = placement === 'top-left' ? undefined : placement;

          expect(parseGenericHtmlTable(external)?.cells[0][0].placement).toBe(expected);
        });

        it(`${direction}: ${placement} survives the Blok JSON round trip`, () => {
          const html = buildClipboardHtml(placed(placement), direction);

          expect(parseClipboardHtml(html)?.cells[0][0].placement).toBe(placement);
        });
      }
    }

    it('reads a right-aligned cell of an external RTL table as the grid start', () => {
      const result = parseGenericHtmlTable(
        '<table dir="rtl"><tr>'
        + '<td style="text-align: right">A</td>'
        + '<td style="text-align: left">B</td>'
        + '</tr></table>'
      );

      expect(result?.cells[0][0].placement).toBeUndefined();
      expect(result?.cells[0][1].placement).toBe('top-right');
    });

    it('takes the grid direction from an ancestor of the pasted table', () => {
      const result = parseGenericHtmlTable(
        '<div dir="rtl"><table><tr><td style="text-align: left">A</td></tr></table></div>'
      );

      expect(result?.cells[0][0].placement).toBe('top-right');
    });

    it('takes the grid direction from the clipboard document body', () => {
      const result = parseGenericHtmlTable(
        '<html><body dir="rtl"><table><tr><td style="text-align: left">A</td></tr></table></body></html>'
      );

      expect(result?.cells[0][0].placement).toBe('top-right');
    });

    it('takes the grid direction from an inline direction style on the table or a wrapper', () => {
      const onTable = parseGenericHtmlTable(
        '<table style="direction: rtl"><tr><td style="text-align: left">A</td></tr></table>'
      );
      const onWrapper = parseGenericHtmlTable(
        '<div style="direction:rtl"><table><tr><td style="text-align: left">A</td></tr></table></div>'
      );

      expect(onTable?.cells[0][0].placement).toBe('top-right');
      expect(onWrapper?.cells[0][0].placement).toBe('top-right');
    });

    it('lets a table own dir="ltr" win over an RTL wrapper', () => {
      const result = parseGenericHtmlTable(
        '<div dir="rtl"><table dir="ltr"><tr><td style="text-align: right">A</td></tr></table></div>'
      );

      expect(result?.cells[0][0].placement).toBe('top-right');
    });

    it('does not read flex-direction as the grid direction', () => {
      const result = parseGenericHtmlTable(
        '<div dir="rtl" style="flex-direction: row"><table><tr><td style="text-align: left">A</td></tr></table></div>'
      );

      expect(result?.cells[0][0].placement).toBe('top-right');
    });

    it('reads text-align start/end as the grid start/end in both directions', () => {
      const row = '<tr><td style="text-align: start">A</td><td style="text-align: end">B</td></tr>';

      for (const dir of ['ltr', 'rtl']) {
        const result = parseGenericHtmlTable(`<table dir="${dir}">${row}</table>`);

        expect(result?.cells[0][0].placement).toBeUndefined();
        expect(result?.cells[0][1].placement).toBe('top-right');
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Loss #3: clipboard HTML never emits colspan/rowspan, and merge-covered
  // positions emit phantom empty <td>s (external apps lose the merge).
  // ---------------------------------------------------------------------------
  describe('buildClipboardHtml — merged cells', () => {
    const mergedPayload = (): TableCellsClipboard => ({
      rows: 2,
      cols: 3,
      cells: [
        [
          { blocks: [{ tool: 'paragraph', data: { text: 'merged' } }], colspan: 2, rowspan: 2 },
          { blocks: [], covered: true },
          { blocks: [{ tool: 'paragraph', data: { text: 'R0C2' } }] },
        ],
        [
          { blocks: [], covered: true },
          { blocks: [], covered: true },
          { blocks: [{ tool: 'paragraph', data: { text: 'R1C2' } }] },
        ],
      ],
    });

    it('emits colspan/rowspan on the merge origin', () => {
      const html = buildClipboardHtml(mergedPayload());

      expect(html).toContain('colspan="2"');
      expect(html).toContain('rowspan="2"');
    });

    it('skips merge-covered positions so external apps get no phantom cells', () => {
      const html = buildClipboardHtml(mergedPayload());

      const doc = new DOMParser().parseFromString(html, 'text/html');
      const rows = doc.querySelectorAll('tr');

      expect(rows[0].querySelectorAll('td')).toHaveLength(2);
      expect(rows[1].querySelectorAll('td')).toHaveLength(1);
    });

    it('writes an empty field for merge-covered positions in the plain-text flavor', () => {
      expect(buildClipboardPlainText(mergedPayload())).toBe('merged\t\tR0C2\n\t\tR1C2');
    });

    it('keeps later cells in their column when a covered slot sits mid-row', () => {
      const payload: TableCellsClipboard = {
        rows: 2,
        cols: 3,
        cells: [
          [
            { blocks: [{ tool: 'paragraph', data: { text: 'A' } }] },
            { blocks: [{ tool: 'paragraph', data: { text: 'tall' } }], rowspan: 2 },
            { blocks: [{ tool: 'paragraph', data: { text: 'C' } }] },
          ],
          [
            { blocks: [{ tool: 'paragraph', data: { text: 'D' } }] },
            { blocks: [], covered: true },
            { blocks: [{ tool: 'paragraph', data: { text: 'F' } }] },
          ],
        ],
      };

      const text = buildClipboardPlainText(payload);
      const grid = parsePlainTextGrid(text);

      expect(text).toBe('A\ttall\tC\nD\t\tF');
      expect(grid?.cells[1][2].blocks.map(block => block.data.text)).toEqual(['F']);
      expect(grid?.cells[1][1].blocks.map(block => block.data.text)).not.toContain('F');
    });

    it('keeps markup in plain text as text, so a tab paste gives no image or bold', () => {
      const grid = parsePlainTextGrid('<img src=x onerror=alert(1)>\t<b>x</b> & y\n1\t2');

      expect(grid?.cells[0].map(cell => cell.blocks)).toEqual([
        [{ tool: 'paragraph', data: { text: '&lt;img src=x onerror=alert(1)&gt;' } }],
        [{ tool: 'paragraph', data: { text: '&lt;b&gt;x&lt;/b&gt; &amp; y' } }],
      ]);
    });
  });

  // ---------------------------------------------------------------------------
  // Round-trip property: everything a copied range carries must survive
  // buildClipboardHtml -> parseClipboardHtml byte-for-byte.
  // ---------------------------------------------------------------------------
  describe('clipboard payload round-trip (image / code / list / merge / colors / placement / tunes)', () => {
    it('round-trips a rich payload through the HTML flavor unchanged', () => {
      const payload: TableCellsClipboard = {
        rows: 2,
        cols: 2,
        cells: [
          [
            {
              blocks: [{ tool: 'image', data: { file: { url: 'https://cdn.test/cat.png' }, caption: 'A cat' } }],
              colspan: 2,
              placement: 'middle-center',
              color: '#fbecdd',
            },
            { blocks: [], covered: true },
          ],
          [
            {
              blocks: [
                { tool: 'code', data: { code: 'const a = 1;' } },
                { tool: 'list', data: { text: 'alpha', style: 'unordered', checked: false, depth: 0 } },
              ],
              textColor: '#d44c47',
            },
            {
              blocks: [{ tool: 'paragraph', data: { text: 'tuned' }, tunes: { textAlign: { alignment: 'center' } } }],
            },
          ],
        ],
      };

      const parsed = parseClipboardHtml(buildClipboardHtml(payload));

      expect(parsed).toEqual(payload);
    });
  });

  describe('nested children in a clipboard cell', () => {
    const toggleWithChild = (childText: string): TableCellsClipboard => ({
      rows: 1,
      cols: 1,
      cells: [[{
        blocks: [{
          tool: 'toggle',
          data: { text: 'Toggle' },
          children: [{ tool: 'paragraph', data: { text: childText } }],
        }],
      }]],
    });

    it('sanitizes the text of a nested child on parse', () => {
      const html = buildClipboardHtml(toggleWithChild('<img src="x" onerror="alert(1)">child'));
      const parsed = parseClipboardHtml(html);
      const child = parsed?.cells[0][0].blocks[0].children?.[0];

      expect(child?.data.text).toBe('child');
    });

    it('keeps a nested child\'s text in the external HTML and plain-text flavors', () => {
      const payload = toggleWithChild('child');

      expect(buildClipboardHtml(payload)).toContain('<details><summary>Toggle</summary>child</details>');
      expect(buildClipboardPlainText(payload)).toBe('Toggle child');
    });
  });
});
