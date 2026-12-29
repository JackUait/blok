import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ClearFormatInlineTool } from '../../../../src/components/inline-tools/inline-tool-clear-format';
import { CodeInlineTool } from '../../../../src/components/inline-tools/inline-tool-code';
import { applyMark, hasMark, removeMark } from '../../../../src/components/marks/mark-engine';
import { splitRangeByEditingHost } from '../../../../src/components/selection/cross-block-range';
import type { MarkSpec } from '../../../../types/api/marks';

const strong: MarkSpec = { tag: 'strong', aliasTags: ['b'] };
const color: MarkSpec<string> = { tag: 'mark', style: { color: (value: string): string => value } };

const root = document.createElement('div');

/** One editing host per text, selected from the first one's second letter to the last one's second letter. */
const selectOver = (texts: string[]): Range => {
  root.replaceChildren(...texts.map((html) => {
    const host = document.createElement('div');

    host.setAttribute('contenteditable', 'true');
    host.innerHTML = html;

    return host;
  }));

  const range = document.createRange();

  range.setStart(textOf(root.firstElementChild), 1);
  range.setEnd(textOf(root.lastElementChild), 1);
  select(range);

  return range;
};

const textOf = (host: Element | null): Text => {
  const node = host === null ? null : document.createTreeWalker(host, NodeFilter.SHOW_TEXT).nextNode();

  if (!(node instanceof Text)) {
    throw new Error('no text');
  }

  return node;
};

const select = (range: Range): void => {
  const selection = window.getSelection();

  selection?.removeAllRanges();
  selection?.addRange(range);
};

const current = (): Range => {
  const range = window.getSelection()?.getRangeAt(0);

  if (range === undefined) {
    throw new Error('no selection');
  }

  return range;
};

const ACTIONS: Record<string, () => void> = {
  'asking whether text is bold': () => {
    hasMark(strong, current());
  },
  'making text bold': () => {
    applyMark(strong, undefined, current());
  },
  'coloring text': () => {
    applyMark(color, 'red', current());
  },
  'removing bold': () => {
    removeMark(strong, current());
  },
  'inline code': () => {
    new CodeInlineTool()['toggleCode']();
  },
  'clearing formatting': () => {
    new ClearFormatInlineTool()['clearFormatting']();
  },
};

/** What a block between the two ends can hold. */
const MIDDLE = [
  'plain',
  'a <b>bold</b> word',
  '<strong>all bold</strong>',
  '<strong>all bold, a space at the end </strong>',
  '<i>all italic, a space at the end </i>',
  'a <i>slanted <b>bold</b></i> one',
  '<b>one</b><strong>two</strong>',
  '<b>outer <b>inner</b></b>',
  '<mark style="color: blue;">blue</mark> and <mark style="background-color: yellow;">yellow</mark>',
  'some <code>code</code> here',
  '<code>only code</code>',
  '<a href="https://x.test/">a <b>link</b></a>',
  'line<br>break ',
  '   ',
];

describe('marks on text over many blocks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.append(root);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.getSelection()?.removeAllRanges();
    root.remove();
  });

  it.each(Object.keys(ACTIONS))('%s selects and makes ranges no more often for more blocks', (name) => {
    const workFor = (blocks: number): number[] => {
      selectOver(Array.from({ length: blocks }, () => 'some <b>bold</b> text'));
      const made = vi.spyOn(Document.prototype, 'createRange');
      const selected = vi.spyOn(Selection.prototype, 'addRange');

      ACTIONS[name]();
      const work = [made.mock.calls.length, selected.mock.calls.length];

      made.mockRestore();
      selected.mockRestore();

      return work;
    };

    expect(workFor(60)).toEqual(workFor(6));
  });

  it('splitting a selection makes a range only for the blocks at its ends', () => {
    const range = selectOver(Array.from({ length: 30 }, () => 'text'));
    const made = vi.spyOn(Document.prototype, 'createRange');
    const shares = splitRangeByEditingHost(range);

    expect(shares).toHaveLength(30);
    expect(made.mock.calls.length).toBeLessThan(5);
    expect(shares[7].range.toString()).toBe('text');
    expect(shares[7].range).toBe(shares[7].range);
  });

  it.each(Object.keys(ACTIONS))('%s gives a block between the ends what it gives that block alone', (name) => {
    const alone = MIDDLE.map((html) => {
      selectOver([html]);
      const host = root.firstElementChild;
      const range = document.createRange();

      if (host === null) {
        throw new Error('no block');
      }
      range.selectNodeContents(host);
      select(range);
      // The whole selection decides whether code goes on or off: here it always goes on.
      if (name === 'inline code' && host.querySelector('code') !== null && host.childNodes.length === 1) {
        return host.innerHTML;
      }
      ACTIONS[name]();

      return host.innerHTML;
    });

    selectOver(['first', ...MIDDLE, 'last']);
    ACTIONS[name]();

    // A range edit can leave an empty tag behind; it is never saved.
    const withoutEmptyTags = (html: string): string => html.replace(/<(\w+)><\/\1>/g, '');

    expect(Array.from(root.children).slice(1, -1).map((host) => host.innerHTML)).toEqual(alone.map(withoutEmptyTags));
  });

  it('keeps the selection on the same text', () => {
    Object.keys(ACTIONS).forEach((name) => {
      selectOver(['first', 'a <b>bold</b> word', 'last']);
      ACTIONS[name]();

      expect(current().toString(), name).toBe('irsta bold wordl');
    });
  });
});
