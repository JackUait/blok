/**
 * Split tab-separated text into rows of fields, reading quoted fields the way
 * spreadsheets write them: `"line1\nline2"` is one field, `""` inside is a quote.
 * A field counts as quoted only when it starts with `"` and its closing quote
 * sits right before a tab, a line break or the end. Any other quote is text,
 * so `say "hi"` keeps its quotes. One trailing line break ends the last row.
 * @param text - the clipboard text
 */
export const splitTsv = (text: string): string[][] => {
  const source = text.replace(/\r?\n$/, '');
  const rows: string[][] = [[]];
  const isEnd = (char: string | undefined): boolean =>
    char === undefined || char === '\t' || char === '\n' || char === '\r';

  /** Index of the quote that closes a field opened at `start`, or -1. */
  const closingQuote = (start: number): number => {
    const scan = { at: start + 1 };

    while (scan.at < source.length) {
      if (source[scan.at] === '"' && isEnd(source[scan.at + 1])) {
        return scan.at;
      }
      if (source[scan.at] === '"' && source[scan.at + 1] !== '"') {
        return -1;
      }
      scan.at += source[scan.at] === '"' ? 2 : 1;
    }

    return -1;
  };

  /** End of the field starting at `start`; `close` is its closing quote or -1. */
  const fieldEnd = (start: number, close: number): number => {
    const scan = { at: close === -1 ? start : close + 1 };

    while (!isEnd(source[scan.at])) {
      scan.at++;
    }

    return scan.at;
  };

  const cursor = { at: 0 };

  for (;;) {
    const start = cursor.at;
    const close = source[start] === '"' ? closingQuote(start) : -1;
    const end = fieldEnd(start, close);

    rows[rows.length - 1].push(close === -1 ? source.slice(start, end) : source.slice(start + 1, close).replace(/""/g, '"'));

    if (end >= source.length) {
      return rows;
    }
    if (source[end] !== '\t') {
      rows.push([]);
    }
    cursor.at = source[end] === '\r' && source[end + 1] === '\n' ? end + 2 : end + 1;
  }
};
