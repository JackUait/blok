import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { caretLineIndex, LineRowMeter } from '../../../../src/tools/code/line-geometry';

const codeWith = (html: string): HTMLElement => {
  const code = document.createElement('code');

  code.innerHTML = html;
  document.body.appendChild(code);

  return code;
};

const putCaret = (node: Node, offset: number): void => {
  const range = document.createRange();

  range.setStart(node, offset);
  range.collapse(true);
  document.getSelection()?.removeAllRanges();
  document.getSelection()?.addRange(range);
};

describe('caretLineIndex', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.getSelection()?.removeAllRanges();
  });

  it('counts newlines before the caret across highlight spans', () => {
    const code = codeWith('<span class="token">a</span>\nb\n<span>cc</span>');
    const last = code.querySelectorAll('span')[1].firstChild;

    if (!last) throw new Error('no text');
    putCaret(last, 1);

    expect(caretLineIndex(code)).toBe(2);
  });

  it('puts a caret right after a newline on the next line', () => {
    const code = codeWith('a\nb');
    const text = code.firstChild;

    if (!text) throw new Error('no text');
    putCaret(text, 2);

    expect(caretLineIndex(code)).toBe(1);
  });

  it('is null for a caret outside the code', () => {
    const code = codeWith('a');
    const other = codeWith('b');

    if (!other.firstChild) throw new Error('no text');
    putCaret(other.firstChild, 0);

    expect(caretLineIndex(code)).toBeNull();
  });

  it('is null for a ranged selection', () => {
    const code = codeWith('abc');
    const range = document.createRange();

    if (!code.firstChild) throw new Error('no text');
    range.setStart(code.firstChild, 0);
    range.setEnd(code.firstChild, 2);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);

    expect(caretLineIndex(code)).toBeNull();
  });
});

describe('LineRowMeter on unwrapped lines', () => {
  it('gives every line one row when nothing wraps', () => {
    expect(new LineRowMeter().measure(codeWith('a\n\nb'))).toStrictEqual([1, 1, 1]);
  });
});

describe('LineRowMeter with wrapped lines', () => {
  const rect = (top: number, width: number): DOMRect => new DOMRect(0, top, width, 16);
  const original = Range.prototype.getClientRects;

  afterEach(() => {
    Range.prototype.getClientRects = original;
    document.body.replaceChildren();
  });

  /** 20px rows; the code is one row taller than its line count, so each line is measured. */
  const measure = (text: string, rectsPerLine: DOMRect[][]): number[] => {
    const code = codeWith(text);
    const calls = { count: 0 };

    code.style.lineHeight = '20px';
    Object.defineProperty(code, 'clientHeight', { configurable: true, value: (text.split('\n').length + 1) * 20 });
    Range.prototype.getClientRects = function getClientRects(): DOMRectList {
      const rects = rectsPerLine[calls.count] ?? [];

      calls.count += 1;

      return rects as unknown as DOMRectList;
    };

    return new LineRowMeter().measure(code);
  };

  it('counts the rows a wrapped line takes', () => {
    expect(measure('a\nbb\nccc', [[rect(0, 8)], [rect(20, 16)], [rect(40, 24), rect(60, 24)]])).toStrictEqual([1, 1, 2]);
  });

  it('ignores the zero-width box WebKit reports at the end of the line above', () => {
    expect(measure('a\nbb\nccc', [
      [rect(0, 8)],
      [rect(0, 0), rect(20, 16)],
      [rect(20, 0), rect(40, 24), rect(60, 24)],
    ])).toStrictEqual([1, 1, 2]);
  });
});

describe('LineRowMeter after an edit', () => {
  const ROW = 20;
  const WRAPS = 'long';

  /** A line holding `long` takes two rows. */
  const rowsIn = (text: string): number => (text.includes(WRAPS) ? 2 : 1);

  const size = (code: HTMLElement, width = 300): void => {
    const total = (code.textContent ?? '').split('\n').reduce((sum, line) => sum + rowsIn(line), 0);

    Object.defineProperty(code, 'clientHeight', { configurable: true, value: total * ROW });
    Object.defineProperty(code, 'clientWidth', { configurable: true, value: width });
  };

  const setUp = (text: string): { code: HTMLElement; measured: () => string[] } => {
    const code = codeWith(text);
    const seen: string[] = [];

    code.style.lineHeight = `${ROW}px`;
    size(code);
    vi.spyOn(Range.prototype, 'getClientRects').mockImplementation(function (this: Range) {
      const line = this.toString();

      seen.push(line);

      return [new DOMRect(0, 0, 10, rowsIn(line) * ROW)] as unknown as DOMRectList;
    });

    return { code, measured: () => seen.splice(0) };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('measures only the line that changed', () => {
    const { code, measured } = setUp('a\nlong b\nc\nd');
    const meter = new LineRowMeter();

    expect(meter.measure(code)).toStrictEqual([1, 2, 1, 1]);
    measured();

    code.textContent = 'a\nlong b\ncx\nd';
    size(code);

    expect(meter.measure(code)).toStrictEqual([1, 2, 1, 1]);
    expect(measured()).toStrictEqual(['cx']);
  });

  it('keeps the rows of the lines around an added and a removed line', () => {
    const { code, measured } = setUp('a\nlong b\nc\nlong d');
    const meter = new LineRowMeter();

    meter.measure(code);
    measured();

    code.textContent = 'a\nlong b\nlong new\nc\nlong d';
    size(code);
    expect(meter.measure(code)).toStrictEqual([1, 2, 2, 1, 2]);
    expect(measured()).toStrictEqual(['long new']);

    code.textContent = 'a\nc\nlong d';
    size(code);
    expect(meter.measure(code)).toStrictEqual([1, 1, 2]);
    expect(measured()).toStrictEqual([]);
  });

  it('measures every line when the kept rows do not add up to the height', () => {
    const { code, measured } = setUp('a\nlong b\nc');
    const meter = new LineRowMeter();

    meter.measure(code);
    measured();
    // A style made one more line wrap, and the text is the same.
    Object.defineProperty(code, 'clientHeight', { configurable: true, value: 5 * ROW });

    meter.measure(code);
    expect(measured()).toStrictEqual(['a', 'long b', 'c']);
  });

  it('measures every line at a new width', () => {
    const { code, measured } = setUp('a\nlong b');
    const meter = new LineRowMeter();

    meter.measure(code);
    measured();
    size(code, 200);
    meter.measure(code);
    expect(measured()).toStrictEqual(['a', 'long b']);
  });
});
