/**
 * Shows what Replace All would write, in place, without editing the document.
 *
 * Each top-level block holding a match gets a read-only copy of its tool root,
 * with every match struck through and the replacement after it. The match's
 * stroke is on the replacement ("new first"). The real tool
 * root is hidden by an attribute on the holder. Both writes sit outside every
 * tool root, so no block sees a mutation: nothing is saved, synced or undone.
 */
import { DATA_ATTR } from '../../constants/data-attributes';
import type { FindOptions } from '../../../shared/text-match';
import { prefersReducedMotion } from '../../utils/reduced-motion';
import { editableHostOf } from './replace-text';
import { findRanges } from './text-index';

/** Must match the rules in find.css. */
const HOLDER = 'data-blok-find-preview';
const CLONE = 'data-blok-find-preview-clone';
const OLD = 'data-blok-find-preview-old';
const NEW = 'data-blok-find-preview-new';
/** The word that carries the match's stroke. */
const MARK = 'data-blok-find-preview-mark';
const CURRENT = 'data-blok-find-preview-current';
const ARRIVE = 'data-blok-find-preview-arrive';
const LEAVE = 'data-blok-find-preview-leave';
/** The side the solid stroke holds on to while it is drawn or pulled off. */
const ANCHOR = 'data-blok-find-preview-anchor';
const PASSING = [ARRIVE, LEAVE, ANCHOR];

/** Duplicates would break id references, anchors and e2e strict locators. */
const UNIQUE_ATTRIBUTES = ['id', 'data-blok-testid'];

const isClone = (node: Node): boolean => node instanceof Element && node.hasAttribute(CLONE);

/**
 * Whether `element` is in a block showing a preview. The copy is inert, so a
 * click there targets the block around it, not the copy.
 * @param element - any element
 */
export const isInPreviewedBlock = (element: Element): boolean => element.closest(`[${HOLDER}], [${CLONE}]`) !== null;

/**
 * Whether a DOM change is only the preview being built or removed.
 * @param record - a change under the redactor
 */
export const isPreviewMutation = (record: MutationRecord): boolean => {
  const target = record.target instanceof Element ? record.target : record.target.parentElement;
  const changed = [...record.addedNodes, ...record.removedNodes];

  return target?.closest(`[${CLONE}]`) != null || (changed.length > 0 && changed.every(isClone));
};

interface Marked {
  /** Around the old and the new text. */
  shown: Range;
  /** The word that carries the stroke. */
  mark: HTMLElement;
}

interface Copy {
  clone: HTMLElement;
  /** What it was built from: the question asked and the block's markup. */
  source: string;
  marked: Marked[];
}

const toolRootOf = (holder: HTMLElement): HTMLElement | null => {
  const root = holder.querySelector<HTMLElement>(`:scope > [${DATA_ATTR.elementContent}]`)?.firstElementChild;

  return root instanceof HTMLElement ? root : null;
};

/**
 * Put the old text and the replacement where the match was. Like
 * replaceRangeText, the replacement goes where the match starts, so it takes
 * the same marks.
 * @param range - a match inside the copy
 * @param replacement - the new text
 * @returns a range around the old and the new text, and the word that carries the stroke
 */
const markReplacement = (range: Range, replacement: string): Marked => {
  const start = range.startContainer;
  const offset = range.startOffset;
  const old = document.createElement('span');
  const next = document.createElement('span');
  // Nothing replaces the match: an empty new word would be a stroke with no text in it.
  const added = replacement === '' ? [old] : [old, next];
  const mark = replacement === '' ? old : next;

  old.setAttribute(OLD, '');
  next.setAttribute(NEW, '');
  mark.setAttribute(MARK, '');
  mark.addEventListener('animationend', () => PASSING.forEach((name) => mark.removeAttribute(name)));
  next.textContent = replacement;
  old.append(range.extractContents());

  if (start instanceof Text) {
    if (offset < start.length) {
      start.splitText(offset);
    }
    start.after(...added);
  } else {
    [...added].reverse().forEach((node) => range.insertNode(node));
  }

  const shown = document.createRange();

  shown.setStartBefore(old);
  shown.setEndAfter(mark);

  return { shown, mark };
};

export class ReplacePreview {
  private readonly redactor: HTMLElement;
  /** Each previewed block's copy, by its holder. */
  private copies = new Map<HTMLElement, Copy>();
  /** Real match → where the preview shows it. */
  private shown = new Map<Range, Range>();
  /** Real match → the word in the preview that carries its stroke. */
  private marks = new Map<Range, HTMLElement>();

  constructor(redactor: HTMLElement) {
    this.redactor = redactor;
  }

  /**
   * Where `range` is on screen: its preview while one is shown, else itself.
   * @param range - a real match
   */
  public rangeFor(range: Range): Range {
    return this.shown.get(range) ?? range;
  }

  /**
   * Whether the preview stands in for `range`. Its stroke is then the preview's to draw.
   * @param range - a real match
   */
  public shows(range: Range): boolean {
    return this.marks.has(range);
  }

  /**
   * Put the solid stroke on the current match's word.
   * @param range - the current match, if any
   * @param pass - set when the reader stepped here: the match they left, and which way they went
   */
  public setCurrent(range: Range | null, pass?: { from?: Range; step: 1 | -1 }): void {
    const current = range === null ? undefined : this.marks.get(range);
    const left = pass?.from === undefined || pass.from === range ? undefined : this.marks.get(pass.from);
    const arrives = current !== undefined && !current.hasAttribute(CURRENT);
    const isSame = !arrives && [...this.marks.values()].every((mark) => mark === current || !mark.hasAttribute(CURRENT));

    // Drawn again with nothing moved: a move still playing goes on.
    if (pass === undefined && isSame) {
      return;
    }

    this.marks.forEach((mark) => {
      [...PASSING, ...(mark === current ? [] : [CURRENT])].forEach((name) => mark.removeAttribute(name));
    });
    current?.setAttribute(CURRENT, '');

    if (pass === undefined || prefersReducedMotion()) {
      return;
    }

    // Forward, the stroke is drawn from the word's start and pulled off toward its end. Back, the other way round.
    const side = (mark: HTMLElement, fromStart: boolean): string =>
      (getComputedStyle(mark).direction === 'rtl') === fromStart ? 'right' : 'left';

    if (current !== undefined && arrives) {
      current.setAttribute(ANCHOR, side(current, pass.step === 1));
      current.setAttribute(ARRIVE, '');
    }
    if (left !== undefined) {
      left.setAttribute(ANCHOR, side(left, pass.step !== 1));
      left.setAttribute(LEAVE, '');
    }
  }

  /**
   * Preview replacing every editable match. Matches Replace All skips (read-only
   * content) are left as they are.
   * @param ranges - every match, in document order
   * @param query - the find query
   * @param options - case and whole-word switches
   * @param replacement - the new text
   */
  public show(ranges: Range[], query: string, options: FindOptions, replacement: string): void {
    const byHolder = new Map<HTMLElement, Range[]>();

    ranges.filter((range) => this.redactor.contains(range.commonAncestorContainer) && editableHostOf(range) !== null).forEach((range) => {
      const holder = this.topHolderOf(range.startContainer);

      if (holder !== null) {
        byHolder.set(holder, [...byHolder.get(holder) ?? [], range]);
      }
    });

    const asked = `${query}\u0000${options.matchCase}\u0000${options.wholeWord}\u0000${replacement}`;
    const kept = new Map<HTMLElement, Copy>();

    // A copy of a block that did not change stays, with any move playing on it. A search hands back new ranges, so it is keyed again.
    this.copies.forEach((copy, holder) => {
      const real = byHolder.get(holder);

      if (real !== undefined && real.length === copy.marked.length && copy.source === `${asked}\u0000${toolRootOf(holder)?.outerHTML}`) {
        kept.set(holder, copy);
      } else {
        this.drop(holder, copy);
      }
    });
    this.copies = kept;
    this.shown.clear();
    this.marks.clear();

    byHolder.forEach((real, holder) => {
      const copy = kept.get(holder) ?? this.showIn(holder, real, query, options, replacement, asked);

      copy?.marked.forEach((entry, index) => {
        this.shown.set(real[index], entry.shown);
        this.marks.set(real[index], entry.mark);
      });
    });
  }

  public clear(): void {
    this.copies.forEach((copy, holder) => this.drop(holder, copy));
    this.copies.clear();
    this.shown.clear();
    this.marks.clear();
  }

  private drop(holder: HTMLElement, copy: Copy): void {
    holder.removeAttribute(HOLDER);
    copy.clone.remove();
  }

  private showIn(holder: HTMLElement, real: Range[], query: string, options: FindOptions, replacement: string, asked: string): Copy | null {
    const toolRoot = toolRootOf(holder);
    const content = toolRoot?.parentElement;

    if (toolRoot === null || content == null) {
      return null;
    }

    const source = `${asked}\u0000${toolRoot.outerHTML}`;
    const clone = toolRoot.cloneNode(true) as HTMLElement;
    const matches = findRanges(clone, query, options).filter((range) => editableHostOf(range) !== null);

    // A copy that disagrees with the real matches would preview the wrong text.
    if (matches.length !== real.length) {
      return null;
    }

    const marked = matches.reverse().map((range) => markReplacement(range, replacement)).reverse();

    [clone, ...clone.querySelectorAll('*')].forEach((element) => {
      UNIQUE_ATTRIBUTES.forEach((name) => element.removeAttribute(name));
    });
    clone.setAttribute(CLONE, '');
    clone.setAttribute(DATA_ATTR.chrome, '');
    clone.setAttribute('aria-hidden', 'true');
    clone.setAttribute('inert', '');

    // After the tool root: the block finds its tool root as the first child.
    content.appendChild(clone);
    holder.setAttribute(HOLDER, '');

    const copy = { clone, source, marked };

    this.copies.set(holder, copy);

    return copy;
  }

  private topHolderOf(node: Node): HTMLElement | null {
    const parent = node.parentElement;

    if (parent === null || parent === this.redactor) {
      return null;
    }

    const outer = this.topHolderOf(parent);

    return outer ?? (parent.hasAttribute(DATA_ATTR.element) ? parent : null);
  }
}
