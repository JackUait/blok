/**
 * Draws long code in groups of lines. The browser lays out a text of thousands
 * of lines again on every letter; in groups it lays out only the edited one.
 */
import { LINE_GROUP_ATTR, textOffset, textPosition } from './line-geometry';
import { replaceChanged } from './prism-applier';

/** Shorter code stays flat. */
const GROUPED_FROM = 400;
const GROUP_LINES = 50;

const countLines = (html: string): number => html.split('\n').length - 1;

/** Whether `html` shows no text: only the start and end of tokens. */
const isBare = (html: string): boolean => /^(?:<[^>]*>)*$/.test(html);

/** Whether the first line of `html` is empty. */
const startsEmpty = (html: string): boolean => html.includes('\n') && isBare(html.slice(0, html.indexOf('\n')));

/** Whether `html` ends with a whole line that has text in it. */
const endsWithLine = (html: string): boolean => {
  const [rest, last] = html.slice(-2000).split('\n').reverse();

  return last !== undefined && isBare(rest) && !isBare(last);
};

/**
 * Cuts highlighted code after whole lines, outside every token. Never next to
 * an empty line: the arrow keys skip an empty line at the edge of a group.
 */
const cut = (html: string): string[] => {
  const parts: string[] = [];
  const place = { from: 0, depth: 0, lines: 0, left: countLines(html) };

  for (const { 0: mark, index } of html.matchAll(/<\/?span|\n/g)) {
    if (mark !== '\n') {
      place.depth += mark === '<span' ? 1 : -1;
      continue;
    }

    place.lines++;
    place.left--;

    const isDue = place.lines >= GROUP_LINES && place.left >= GROUP_LINES / 2 && place.depth === 0;

    if (isDue && !startsEmpty(html.slice(index + 1, index + 500)) && endsWithLine(html.slice(place.from, index + 1))) {
      parts.push(html.slice(place.from, index + 1));
      place.from = index + 1;
      place.lines = 0;
    }
  }

  return [...parts, html.slice(place.from)];
};

const isGroup = (node: Node | undefined): node is HTMLElement =>
  node instanceof HTMLElement && node.hasAttribute(LINE_GROUP_ATTR);

const makeGroup = (): HTMLElement => {
  // A span, not a div: a block element would make the editor split the code into inputs.
  const group = document.createElement('span');

  group.setAttribute(LINE_GROUP_ATTR, '');
  group.className = 'block';

  return group;
};

export class LineGroups {
  /** What each untouched group was drawn from. */
  private readonly drawn = new WeakMap<Node, string>();
  /** What the flat end was drawn from; null once something changed there. */
  private end: string | null = null;
  private readonly observer: MutationObserver;

  constructor(private readonly code: HTMLElement) {
    this.observer = new MutationObserver((records) => this.forgetChanged(records));
    this.observer.observe(code, { childList: true, characterData: true, subtree: true });
  }

  /** Makes `html` the content of the code, keeping the groups that did not change. */
  public write(html: string): void {
    this.forgetChanged(this.observer.takeRecords());

    const isLong = countLines(html) >= GROUPED_FROM;

    // The browser would hold the scroll place by a line that moves, and the page would jump.
    this.code.classList.toggle('[overflow-anchor:none]', isLong);

    if (!isLong) {
      replaceChanged(this.code, html);
      this.end = null;
    } else {
      this.writeGroups(html);
    }

    this.observer.takeRecords();
  }

  /** Joins the groups a native edit reaches: a browser cannot join two lines across them. */
  public beforeInput(event: InputEvent): void {
    // Moving nodes under a composed word would end it.
    if (event.inputType === 'insertCompositionText') {
      return;
    }

    const isTyping = event.inputType === 'insertText' || event.inputType === 'insertReplacementText';

    this.joinAtSelection(isTyping, event.getTargetRanges?.() ?? []);
  }

  /**
   * @param isTyping - the edit changes nothing around a bare caret
   * @param targets - what the browser says it will change
   */
  public joinAtSelection(isTyping = false, targets: StaticRange[] = []): void {
    const selection = this.code.ownerDocument.getSelection();

    if (!isGroup(this.code.firstChild ?? undefined) || !selection?.anchorNode || !selection.focusNode || !this.code.contains(selection.anchorNode)) {
      return;
    }
    if (isTyping && selection.isCollapsed && targets.every((target) => target.collapsed)) {
      return;
    }

    const anchor = textOffset(this.code, selection.anchorNode, selection.anchorOffset);
    const focus = textOffset(this.code, selection.focusNode, selection.focusOffset);
    const ends = targets.flatMap((target) => [
      textOffset(this.code, target.startContainer, target.startOffset),
      textOffset(this.code, target.endContainer, target.endOffset),
    ]);

    // One more on each side: the line break at the edge may go too.
    if (!this.join(Math.min(anchor, focus, ...ends) - 1, Math.max(anchor, focus, ...ends) + 1)) {
      return;
    }

    const from = textPosition(this.code, anchor);
    const to = textPosition(this.code, focus);

    if (from !== null && to !== null) {
      selection.setBaseAndExtent(from.node, from.offset, to.node, to.offset);
    }
  }

  /** Makes one group of all that hold text between two offsets. Returns whether anything moved. */
  private join(from: number, to: number): boolean {
    const place = { at: 0 };
    const reached = Array.from(this.code.children).filter(isGroup).filter((group) => {
      const start = place.at;

      place.at += group.textContent?.length ?? 0;

      return start <= to && place.at >= from;
    });
    const [first, ...rest] = reached;

    if (first === undefined) {
      return false;
    }
    if (to >= place.at) {
      reached.forEach((group) => group.replaceWith(...Array.from(group.childNodes)));

      return true;
    }

    rest.forEach((group) => {
      first.append(...Array.from(group.childNodes));
      group.remove();
    });

    return rest.length > 0;
  }

  private forgetChanged(records: MutationRecord[]): void {
    records.forEach(({ target, addedNodes, removedNodes }) => {
      const element = target instanceof Element ? target : target.parentElement;
      const group = element?.closest(`[${LINE_GROUP_ATTR}]`);

      if (group) {
        this.drawn.delete(group);
      } else if (target !== this.code || [...Array.from(addedNodes), ...Array.from(removedNodes)].some((node) => !(node instanceof HTMLBRElement))) {
        // The tool adds and removes the line break at the very end by itself.
        this.end = null;
      }
    });
  }

  private writeGroups(html: string): void {
    const children = Array.from(this.code.childNodes);
    const firstLoose = children.findIndex((node) => !isGroup(node));
    const groups = children.slice(0, firstLoose === -1 ? children.length : firstLoose);
    const start = this.equalAtStart(html, groups);
    const end = this.equalAtEnd(html, groups, start);
    const [last, ...before] = cut(html.slice(start.at, end.at)).reverse();
    const isEndDrawn = end.count > 0 || end.hasEnd;
    const parts = (isEndDrawn ? [last, ...before] : before).filter((part) => part !== '').reverse();
    const until = end.hasEnd ? groups.length - end.count : children.length;
    const next = children[until] ?? null;
    const changed = children.slice(start.count, until);
    // A group added or removed restyles every group after it, so a changed one stays and gets new content.
    const reused = changed.filter(isGroup).slice(0, parts.length);

    changed.slice(reused.length).forEach((node) => node.remove());
    parts.forEach((part, index) => {
      const group = reused[index] ?? this.code.insertBefore(makeGroup(), next);

      replaceChanged(group, part);
      this.drawn.set(group, part);
    });

    if (!isEndDrawn) {
      const flat = makeGroup();

      flat.innerHTML = last;
      this.code.append(...Array.from(flat.childNodes));
      this.end = last;
    }
  }

  private equalAtStart(html: string, groups: Node[]): { count: number; at: number } {
    const place = { count: 0, at: 0 };

    groups.every((group) => {
      const drawn = this.drawn.get(group);

      if (drawn === undefined || !html.startsWith(drawn, place.at)) {
        return false;
      }
      place.count++;
      place.at += drawn.length;

      return true;
    });

    if (place.count > 0 && startsEmpty(html.slice(place.at, place.at + 500))) {
      place.count--;
      place.at -= this.drawn.get(groups[place.count])?.length ?? 0;
    }

    return place;
  }

  private equalAtEnd(html: string, groups: Node[], start: { count: number; at: number }): { count: number; at: number; hasEnd: boolean } {
    if (this.end === null || !html.endsWith(this.end) || html.length - this.end.length < start.at) {
      return { count: 0, at: html.length, hasEnd: false };
    }

    const place = { count: 0, at: html.length - this.end.length };

    groups.slice(start.count).reverse().every((group) => {
      const drawn = this.drawn.get(group);

      if (drawn === undefined || place.at - drawn.length < start.at || !html.endsWith(drawn, place.at)) {
        return false;
      }
      place.count++;
      place.at -= drawn.length;

      return true;
    });

    if (place.at === start.at || endsWithLine(html.slice(start.at, place.at))) {
      return { ...place, hasEnd: true };
    }
    if (place.count === 0) {
      return { count: 0, at: html.length, hasEnd: false };
    }

    return { count: place.count - 1, at: place.at + (this.drawn.get(groups[groups.length - place.count])?.length ?? 0), hasEnd: true };
  }
}
