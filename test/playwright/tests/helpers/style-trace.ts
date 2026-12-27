import type { Page } from '@playwright/test';

/** `console.timeStamp` labels that bracket the work `countStyled` counts with `{ marked: true }`. */
export const STYLE_MARK_START = 'blok-style-count-start';
export const STYLE_MARK_END = 'blok-style-count-end';

/** The element count of a style recalc trace event, 0 for any other event. */
const styledIn = (event: unknown): number => {
  if (typeof event !== 'object' || event === null || !('name' in event) || event.name !== 'UpdateLayoutTree' || !('args' in event)) {
    return 0;
  }
  const { args } = event;

  return typeof args === 'object' && args !== null && 'elementCount' in args && typeof args.elementCount === 'number'
    ? args.elementCount
    : 0;
};

const tsOf = (event: unknown): number =>
  typeof event === 'object' && event !== null && 'ts' in event && typeof event.ts === 'number' ? event.ts : Number.NaN;

/** The time of the `console.timeStamp(label)` event. */
const markAt = (events: unknown[], label: string): number => {
  const mark = events.find((event) => {
    if (typeof event !== 'object' || event === null || !('name' in event) || event.name !== 'TimeStamp' || !('args' in event)) {
      return false;
    }
    const { args } = event;

    return typeof args === 'object' && args !== null && 'data' in args && typeof args.data === 'object' && args.data !== null
      && 'message' in args.data && args.data.message === label;
  });

  if (mark === undefined) {
    throw new Error(`no console.timeStamp('${label}') in the trace`);
  }

  return tsOf(mark);
};

/**
 * Runs `action` and hands back the trace events of the categories. Chromium only.
 */
const traceOf = async (page: Page, categories: string, action: () => Promise<void>): Promise<unknown[]> => {
  const cdp = await page.context().newCDPSession(page);
  const events: unknown[] = [];

  cdp.on('Tracing.dataCollected', ({ value }) => events.push(...value));
  const done = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve));

  await cdp.send('Tracing.start', { categories, transferMode: 'ReportEvents' });
  await action();
  await cdp.send('Tracing.end');
  await done;
  await cdp.detach();

  return events;
};

/** The script calls that asked for this recalc, inner first: empty for the browser's own one before a paint. */
const askedBy = (event: unknown): string[] => {
  if (typeof event !== 'object' || event === null || !('args' in event)) {
    return [];
  }
  const { args } = event;

  if (typeof args !== 'object' || args === null || !('beginData' in args) || typeof args.beginData !== 'object' || args.beginData === null
    || !('stackTrace' in args.beginData) || !Array.isArray(args.beginData.stackTrace)) {
    return [];
  }

  return args.beginData.stackTrace.map((frame: { functionName: string; url: string; lineNumber: number; columnNumber: number }) =>
    `${frame.functionName || 'anonymous'} ${frame.url.split('/').at(-1)}:${frame.lineNumber}:${frame.columnNumber}`);
};

/** Not a file of the page: Playwright's own trace reads every scroll place, and has no url. */
const isOfPage = (calls: string[]): boolean => calls.length > 0 && !/^\S+ :/.test(calls[0]);

/**
 * Each time the page's scripts make Chrome style at least `atLeast` elements at once
 * while `action` runs, by reading a size, a place or the selection after a
 * change: the element count and the calls that asked, inner first.
 */
export const forcedStyles = async (page: Page, atLeast: number, action: () => Promise<void>): Promise<string[]> => {
  const events = await traceOf(page, 'devtools.timeline,disabled-by-default-devtools.timeline.stack', action);

  return events
    .filter((event) => isOfPage(askedBy(event)) && styledIn(event) >= atLeast)
    .map((event) => `${styledIn(event)} elements: ${askedBy(event).slice(0, 6).join(' < ')}`);
};

/**
 * How many element styles Chrome computes while `action` runs, read from a
 * trace. An element's pseudo-elements and highlights count as more styles.
 * With `marked`, counts only the recalcs between `console.timeStamp(STYLE_MARK_START)`
 * and `console.timeStamp(STYLE_MARK_END)`, so a restyle the page runs on its own
 * meanwhile (a lazy sheet landing) is left out. With `atLeast`, leaves out the
 * smaller recalcs: a fade adds one per frame, so their number depends on the
 * machine. Chromium only.
 */
export const countStyled = async (page: Page, action: () => Promise<void>, { marked = false, atLeast = 0 } = {}): Promise<number> => {
  const events = await traceOf(page, 'devtools.timeline', action);

  const sumOf = (counted: unknown[]): number => counted.map(styledIn).filter((styled) => styled >= atLeast).reduce((sum, styled) => sum + styled, 0);

  if (!marked) {
    return sumOf(events);
  }
  const start = markAt(events, STYLE_MARK_START);
  const end = markAt(events, STYLE_MARK_END);

  return sumOf(events.filter((event) => tsOf(event) >= start && tsOf(event) <= end));
};
