/*
 * Reads `url(...)` in CSS as /url\(\s*(['"]?)([^'")]*)\1\s*\)/gi would, in linear time. That regex
 * backtracks: `url(` and a few thousand spaces, which an agent can write, took seconds.
 * Plain arrays and loops only: the server runtime bundle runs in goja, Jint and QuickJS.
 */

const URL_NAME = /url\(/gi;
const STOPS = `'")`;

/** For each index, the first index at or after it whose character `stops`, or the length. */
const nextIndexes = (css: string, stops: (char: string) => boolean): number[] => {
  const next = new Array<number>(css.length + 1);

  next[css.length] = css.length;
  [...Array(css.length).keys()].reverse().forEach((index) => {
    next[index] = stops(css[index]) ? index : next[index + 1];
  });

  return next;
};

interface Scan {
  css: string;
  nextStop: number[];
  nextSingle: number[];
  nextDouble: number[];
  nextNonSpace: number[];
}

/** The `url(...)` whose name ends at `from`: its URL and where it ends, or null when the regex would not match there. */
const urlAt = (scan: Scan, from: number): { url: string; end: number } | null => {
  const { css, nextStop, nextSingle, nextDouble, nextNonSpace } = scan;
  const start = nextNonSpace[from];
  const quote = css[start] === '"' || css[start] === "'" ? css[start] : '';

  if (quote === '') {
    const end = nextStop[start];

    return css[end] === ')' ? { url: css.slice(start, end), end: end + 1 } : null;
  }
  const urlStart = start + 1;
  const urlEnd = (quote === '"' ? nextDouble : nextSingle)[urlStart];

  // The URL may hold none of ' " ), so the first of them must be the closing quote.
  if (urlEnd === css.length || nextStop[urlStart] !== urlEnd) {
    return null;
  }
  const close = nextNonSpace[urlEnd + 1];

  return css[close] === ')' ? { url: css.slice(urlStart, urlEnd), end: close + 1 } : null;
};

/** The URLs the regex would match, and how many `url(` names the CSS holds in all. */
export const cssUrlMatches = (css: string): { urls: string[]; names: number } => {
  const scan: Scan = {
    css,
    nextStop: nextIndexes(css, char => STOPS.includes(char)),
    nextSingle: nextIndexes(css, char => char === "'"),
    nextDouble: nextIndexes(css, char => char === '"'),
    nextNonSpace: nextIndexes(css, char => !/\s/.test(char)),
  };
  const urls: string[] = [];
  const names = [...css.matchAll(URL_NAME)].map(match => match.index);
  const resumeAt = { index: 0 };

  for (const name of names) {
    const found = name < resumeAt.index ? null : urlAt(scan, name + 'url('.length);

    if (found !== null) {
      urls.push(found.url);
      resumeAt.index = found.end;
    }
  }

  return { urls, names: names.length };
};
