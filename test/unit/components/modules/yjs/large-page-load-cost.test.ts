import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import { UndoHistory } from '../../../../../src/components/modules/yjs/undo-history';
import { DATA_ATTR } from '../../../../../src/components/constants/data-attributes';
import { Header } from '../../../../../src/tools/header';
import { ListItem } from '../../../../../src/tools/list';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { OutputBlockData } from '../../../../../types';

interface TestEditor {
  isReady: Promise<unknown>;
  destroy: () => void;
}

const FEW = 10;
const MANY = 40;
/** Searched for once per late sheet, when it arrives: only the first editor on a page pays. */
const LATE_STYLES = 'style[data-blok-styles]';
/** Room for a busy machine: the test counts searches, not time. */
const SLOW = 60_000;

const quiet = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) {
    await new Promise(resolve => {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    });
  }
};

const page = (count: number): OutputBlockData[] => Array.from({ length: count }, (_, i) => [
  { id: `b${i}`, type: 'header', data: { text: `Part <b>${i}</b>`, level: 2 } },
  { id: `b${i}`, type: 'list', data: { text: `Item <i>${i}</i>`, style: 'unordered' } },
  { id: `b${i}`, type: 'paragraph', data: { text: `Line ${i} with <b>bold</b> and <i>italic</i>.` } },
][i % 3]);

let editor: TestEditor | undefined;
let holder: HTMLDivElement;

/**
 * Selectors searched for in the whole editor while a page of `count` blocks loads.
 * Each one visits every element, so one per block makes the load quadratic.
 */
const editorWideSearches = async (count: number): Promise<string[]> => {
  const searches: string[] = [];
  const spies = [Element.prototype, Document.prototype].map((prototype) => {
    const original = prototype.querySelectorAll;

    return vi.spyOn(prototype, 'querySelectorAll').mockImplementation(function (this: Element | Document, selector: string) {
      const redactor = holder.querySelector(`[${DATA_ATTR.redactor}]`);

      if (redactor !== null && this.contains(redactor) && selector !== LATE_STYLES) searches.push(selector);

      return original.call(this, selector);
    });
  });

  editor = new Blok({
    holder,
    tools: { paragraph: Paragraph, header: Header, list: ListItem },
    data: { blocks: page(count) },
  });
  await editor.isReady;
  await quiet();
  spies.forEach((spy) => spy.mockRestore());

  expect(holder.querySelectorAll(`[${DATA_ATTR.element}]`)).toHaveLength(count);
  editor.destroy();
  editor = undefined;

  return searches;
};

/** How often each selector was searched for. */
const tally = (searches: string[]): Record<string, number> => searches.reduce<Record<string, number>>((counts, selector) => ({
  ...counts,
  [selector]: (counts[selector] ?? 0) + 1,
}), {});

describe('loading a large page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // A browser hands out mutation records between two frame callbacks; jsdom runs them all first.
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now()), 0));
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => window.clearTimeout(handle));
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    editor?.destroy();
    editor = undefined;
    holder.remove();
  });

  it('searches the whole editor no more often for many blocks than for a few', async () => {
    const few = await editorWideSearches(FEW);
    const many = await editorWideSearches(MANY);

    expect(few).not.toHaveLength(0);
    expect(tally(many)).toEqual(tally(few));
  }, SLOW);

  it('looks for the caret no more often for many blocks than for a few', async () => {
    const lookups = vi.spyOn(UndoHistory.prototype, 'captureCaretSnapshot');

    await editorWideSearches(FEW);
    const few = lookups.mock.calls.length;

    lookups.mockClear();
    await editorWideSearches(MANY);

    expect(lookups.mock.calls.length).toBe(few);
  }, SLOW);
});
