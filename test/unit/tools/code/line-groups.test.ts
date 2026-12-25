import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LineGroups } from '../../../../src/tools/code/line-groups';

const LINES = 600;
const lineHtml = (line: string): string => `<span class="token keyword">${line}</span>;\n`;
const htmlOf = (lines: string[]): string => lines.map((line) => (line === '' ? '\n' : lineHtml(line))).join('');
const textOf = (lines: string[]): string => lines.map((line) => (line === '' ? '\n' : `${line};\n`)).join('');
const makeLines = (count = LINES): string[] => Array.from({ length: count }, (_, index) => `line${index}`);

const groupsOf = (code: HTMLElement): Element[] => Array.from(code.querySelectorAll('[data-line-group]'));

/** The offsets where one group ends and the next begins. */
const seamsOf = (code: HTMLElement): number[] => {
  const place = { at: 0 };

  return groupsOf(code).map((group) => {
    place.at += group.textContent?.length ?? 0;

    return place.at;
  });
};

const textNodes = (root: Node): Text[] => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);

  return Array.from({ length: 10_000 }, () => walker.nextNode()).filter((node): node is Text => node instanceof Text);
};

const select = (code: HTMLElement, from: number, to = from): void => {
  const at = (target: number): [Text, number] => {
    const place = { left: target };
    const node = textNodes(code).find((text) => {
      if (place.left < text.length) {
        return true;
      }
      place.left -= text.length;

      return false;
    });

    if (node === undefined) {
      throw new Error('no such offset');
    }

    return [node, place.left];
  };

  getSelection()?.setBaseAndExtent(...at(from), ...at(to));
};

const offsetsOf = (code: HTMLElement): [number, number] => {
  const selection = getSelection();
  const offset = (node: Node | null, at: number): number => {
    const range = document.createRange();

    range.selectNodeContents(code);
    range.setEnd(node ?? code, at);

    return range.toString().length;
  };

  return [offset(selection?.anchorNode ?? null, selection?.anchorOffset ?? 0), offset(selection?.focusNode ?? null, selection?.focusOffset ?? 0)];
};

const beforeInput = (inputType: string): InputEvent => new InputEvent('beforeinput', { inputType });

describe('LineGroups', () => {
  const setUp = (lines: string[]): { code: HTMLElement; groups: LineGroups } => {
    const code = document.createElement('code');

    code.setAttribute('contenteditable', 'true');
    document.body.appendChild(code);

    const groups = new LineGroups(code);

    groups.write(htmlOf(lines));

    return { code, groups };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    document.body.replaceChildren();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('leaves short code without groups', () => {
    const { code } = setUp(makeLines(300));

    expect(groupsOf(code)).toHaveLength(0);
    expect(code.innerHTML).toBe(htmlOf(makeLines(300)));
  });

  it('draws long code in groups of whole lines, with the same text and a flat end', () => {
    const { code } = setUp(makeLines());

    expect(groupsOf(code).length).toBeGreaterThan(5);
    expect(code.textContent).toBe(textOf(makeLines()));
    expect(groupsOf(code).every((group) => group.textContent?.endsWith('\n'))).toBe(true);
    expect(code.lastElementChild?.hasAttribute('data-line-group')).toBe(false);
  });

  // Else the page jumps a line when the browser holds on to a line that moves.
  it('keeps the browser from holding the scroll place by the lines of grouped code', () => {
    const { code, groups } = setUp(makeLines());

    expect(code.classList.contains('[overflow-anchor:none]')).toBe(true);

    groups.write(htmlOf(makeLines(10)));

    expect(code.classList.contains('[overflow-anchor:none]')).toBe(false);
  });

  it('never cuts next to an empty line or inside a token', () => {
    const lines = makeLines().map((line, index) => (index % 50 < 3 ? '' : line));
    const comment = `<span class="token comment">/*\n${'x\n'.repeat(120)}*/</span>\n`;
    const { code, groups } = setUp(lines);
    const isCleanCut = (): boolean => seamsOf(code).every((seam) => {
      const text = code.textContent ?? '';

      return text[seam] !== '\n' && text.slice(seam - 2, seam) !== '\n\n' && text[seam - 1] === '\n';
    });

    expect(isCleanCut()).toBe(true);

    groups.write(comment + htmlOf(makeLines()));

    expect(isCleanCut()).toBe(true);
    expect(code.querySelector('.comment')?.textContent).toContain('*/');
    expect(code.querySelectorAll('.comment')).toHaveLength(1);
  });

  // A group added or removed makes the browser restyle every group after it.
  it('changes only the edited line, inside the group it is in', () => {
    const { code, groups } = setUp(makeLines());
    const before = groupsOf(code);
    const lines = makeLines();
    const observer = new MutationObserver(() => undefined);

    lines[120] = 'changed';
    observer.observe(code, { childList: true, subtree: true });
    groups.write(htmlOf(lines));

    const records = observer.takeRecords();

    observer.disconnect();
    expect(code.textContent).toBe(textOf(lines));
    expect(groupsOf(code)).toStrictEqual(before);
    expect(records.length).toBeGreaterThan(0);
    expect(records.length).toBeLessThan(5);
    expect(new Set(records.map(({ target }) => target)).size).toBe(1);
  });

  it('takes a line that is only ">" for text, not for the end of a tag', () => {
    const { code, groups } = setUp(makeLines());

    groups.write('>\n'.repeat(LINES));

    expect(groupsOf(code).length).toBeGreaterThan(5);
    expect(code.textContent).toBe('>\n'.repeat(LINES));
  });

  it('draws a group again after an edit in the page, even when its text came back', () => {
    const { code, groups } = setUp(makeLines());
    const first = groupsOf(code)[0];

    first.querySelector('span')?.replaceWith('line0');
    groups.write(htmlOf(makeLines()));

    expect(groupsOf(code)[0].querySelector('span')?.textContent).toBe('line0');
    expect(code.textContent).toBe(textOf(makeLines()));
  });

  it('never leaves an empty line at a cut after an edit', () => {
    const { code, groups } = setUp(makeLines());
    const lines = makeLines();
    const firstOfSecond = textOf(lines).slice(0, seamsOf(code)[0]).split('\n').length - 1;

    lines.splice(firstOfSecond, 0, '');
    groups.write(htmlOf(lines));

    const text = code.textContent ?? '';

    expect(text).toBe(textOf(lines));
    expect(seamsOf(code).every((seam) => text[seam] !== '\n' && text.slice(seam - 2, seam) !== '\n\n')).toBe(true);
  });

  it('goes back to flat code when most lines are deleted', () => {
    const { code, groups } = setUp(makeLines());

    groups.write(htmlOf(makeLines(10)));

    expect(code.innerHTML).toBe(htmlOf(makeLines(10)));
  });

  it('joins the two groups a delete reaches, and keeps the caret', () => {
    const { code, groups } = setUp(makeLines());
    const [seam] = seamsOf(code);
    const count = groupsOf(code).length;

    select(code, seam);
    groups.beforeInput(beforeInput('deleteContentBackward'));

    expect(groupsOf(code)).toHaveLength(count - 1);
    expect(offsetsOf(code)).toStrictEqual([seam, seam]);
    expect(code.textContent).toBe(textOf(makeLines()));
  });

  it('joins the next group for a Delete right before its line break', () => {
    const { code, groups } = setUp(makeLines());
    const seams = seamsOf(code);
    const count = seams.length;

    select(code, seams[0] - 1);
    groups.beforeInput(beforeInput('deleteContentForward'));
    expect(groupsOf(code)).toHaveLength(count - 1);

    select(code, seams[count - 1] - 1);
    groups.beforeInput(beforeInput('deleteContentForward'));
    expect(groupsOf(code)).toHaveLength(count - 2);
  });

  it('joins every group under a selection, and keeps its direction', () => {
    const { code, groups } = setUp(makeLines());
    const seams = seamsOf(code);
    const count = groupsOf(code).length;

    select(code, seams[2] + 3, seams[0] - 3);
    groups.beforeInput(beforeInput('insertText'));

    expect(groupsOf(code)).toHaveLength(count - 3);
    expect(offsetsOf(code)).toStrictEqual([seams[2] + 3, seams[0] - 3]);
  });

  it('opens the last group when a delete reaches the flat end', () => {
    const { code, groups } = setUp(makeLines());
    const seams = seamsOf(code);

    select(code, seams[seams.length - 1]);
    groups.beforeInput(beforeInput('deleteContentBackward'));

    expect(groupsOf(code)).toHaveLength(seams.length - 1);
    expect(code.textContent).toBe(textOf(makeLines()));
  });

  it('joins nothing while a letter is typed inside a group or a word is composed', () => {
    const { code, groups } = setUp(makeLines());
    const before = groupsOf(code);
    const [seam] = seamsOf(code);

    select(code, seam);
    groups.beforeInput(beforeInput('insertText'));
    select(code, 5);
    groups.beforeInput(beforeInput('deleteContentBackward'));
    select(code, seam - 3, seam + 3);
    groups.beforeInput(beforeInput('insertCompositionText'));

    expect(groupsOf(code)).toStrictEqual(before);
  });
});
