import type { Page } from '@playwright/test';

/**
 * Launch Chromium with this for `countWork`. It misses calls of code that the
 * compiler has optimized: one key press counted 46,000 to 95,000, and really is
 * 210,000 every time.
 */
export const EXACT_COUNTS = '--js-flags=--no-opt --no-maglev';

/**
 * How many times each function and each loop body of the page's scripts runs
 * while `action` runs, by its place in the built files. Unlike a time, it is
 * the same on a busy machine, so a test can compare it between two document
 * sizes. Work inside the browser (layout, `indexOf`) is not counted. Chromium
 * only.
 * @param page - the page
 * @param action - what to measure; it must wait until its effect is on screen
 */
export const countWork = async (page: Page, action: () => Promise<void>): Promise<Map<string, number>> => {
  const cdp = await page.context().newCDPSession(page);

  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  // The first take resets the counters.
  await cdp.send('Profiler.takePreciseCoverage');
  await action();

  const { result } = await cdp.send('Profiler.takePreciseCoverage');

  await cdp.send('Profiler.stopPreciseCoverage');
  await cdp.detach();

  const places = result
    .filter(({ url }) => url.includes('/dist/'))
    .flatMap(({ url, functions }) => functions.flatMap(({ functionName, ranges }) =>
      ranges.map(({ startOffset, count }) => ({ place: `${url}:${startOffset} ${functionName}`, count }))));
  const counts = new Map<string, number>();

  places.forEach(({ place, count }) => counts.set(place, (counts.get(place) ?? 0) + count));

  return counts;
};

/**
 * How many ranges the page makes while `act` runs. The browser updates each one
 * on every later DOM change until it is collected.
 * @param page - the page
 * @param act - what to measure
 */
export const rangesOf = async (page: Page, act: () => Promise<void>): Promise<number> => {
  const made = await page.evaluateHandle(() => {
    const own = document.createRange;
    const counter = { made: 0 };

    document.createRange = (): Range => {
      counter.made++;

      return own.call(document);
    };

    return counter;
  });

  await act();

  const count = await made.evaluate((counter) => {
    Reflect.deleteProperty(document, 'createRange');

    return counter.made;
  });

  await made.dispose();

  return count;
};

/**
 * How many elements the page's `querySelector` calls walk over while `act`
 * runs, by selector. The browser walks them itself, so `countWork` sees one
 * call whether the call reads ten elements or the whole page.
 * @param page - the page
 * @param act - what to measure
 */
export const countSearched = async (page: Page, act: () => Promise<void>): Promise<Map<string, number>> => {
  const counter = await page.evaluateHandle(() => {
    const walked: Record<string, number> = {};
    const undo = [Element.prototype, Document.prototype, DocumentFragment.prototype].map((owner: ParentNode) => {
      const { querySelector, querySelectorAll } = owner;
      const note = (root: ParentNode, selector: string, stoppedEarly: boolean): void => {
        // One entry for all block ids.
        const place = selector.replace(/"[^"]*"/g, '""');

        walked[place] = (walked[place] ?? 0) + (stoppedEarly ? 1 : querySelectorAll.call(root, '*').length);
      };

      Object.assign(owner, {
        querySelector(this: ParentNode, selector: string): Element | null {
          const found = querySelector.call(this, selector);

          note(this, selector, found !== null);

          return found;
        },
        querySelectorAll(this: ParentNode, selector: string): NodeListOf<Element> {
          note(this, selector, false);

          return querySelectorAll.call(this, selector);
        },
      });

      return () => Object.assign(owner, { querySelector, querySelectorAll });
    });

    return { walked, stop: () => undo.forEach((each) => each()) };
  });

  await act();

  const walked = await counter.evaluate(({ walked: counts, stop }) => {
    stop();

    return counts;
  });

  await counter.dispose();

  return new Map(Object.entries(walked));
};
