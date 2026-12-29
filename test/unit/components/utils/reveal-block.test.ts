import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jumpToTop, restoreScroll, restoreScrollBeforePaint, revealBlock, SCROLL_SETTLE_MS, scrollPlace, showCaret, showNearest, SPOTLIGHT_MS } from '../../../../src/components/utils/reveal-block';
import * as motion from '../../../../src/components/utils/reduced-motion';
import { stubFrames } from '../../helpers/stub-frames';

const rect = (top: number, height: number): DOMRect => new DOMRect(0, top, 300, height);

const makeBlock = (): { holder: HTMLElement; content: HTMLElement; card: HTMLElement; retry: HTMLButtonElement } => {
  const holder = document.createElement('div');
  const content = document.createElement('div');
  const card = document.createElement('div');
  const retry = document.createElement('button');

  card.setAttribute('data-blok-spotlight-target', '');
  retry.setAttribute('data-blok-spotlight-focus', '');
  card.appendChild(retry);
  content.appendChild(card);
  holder.appendChild(content);
  document.body.appendChild(holder);

  return { holder, content, card, retry };
};

const lit = (el: Element): boolean => el.hasAttribute('data-blok-spotlight');

describe('revealBlock', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('centres an off-screen target with a smooth scroll', () => {
    const { holder, content, card } = makeBlock();

    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(rect(2000, 80));
    revealBlock(holder, content);

    expect(card.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' });
  });

  it('jumps instead of gliding under reduced motion', () => {
    const { holder, content, card } = makeBlock();

    vi.spyOn(motion, 'prefersReducedMotion').mockReturnValue(true);
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(rect(2000, 80));
    revealBlock(holder, content);

    expect(card.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'instant' });
  });

  it('lights the target only once the scroll has ended', () => {
    const { holder, content, card } = makeBlock();

    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(rect(2000, 80));
    revealBlock(holder, content);

    expect(lit(card)).toBe(false);
    window.dispatchEvent(new Event('scrollend'));
    expect(lit(card)).toBe(true);
  });

  it('lights the target after a fallback when the browser never reports the scroll end', () => {
    const { holder, content, card } = makeBlock();

    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(rect(2000, 80));
    revealBlock(holder, content);
    vi.advanceTimersByTime(SCROLL_SETTLE_MS - 1);
    expect(lit(card)).toBe(false);
    vi.advanceTimersByTime(1);

    expect(lit(card)).toBe(true);
  });

  it('does not scroll a target that is already in view and lights it at once', () => {
    const { holder, content, card } = makeBlock();

    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(rect(100, 80));
    revealBlock(holder, content);

    expect(card.scrollIntoView).not.toHaveBeenCalled();
    expect(lit(card)).toBe(true);
  });

  it('falls back to the block content when the tool marks no target', () => {
    const { holder, content, card } = makeBlock();

    card.removeAttribute('data-blok-spotlight-target');
    revealBlock(holder, content);

    expect(lit(content)).toBe(true);
    expect(lit(card)).toBe(false);
  });

  it('moves focus to the marked control without scrolling', () => {
    const { holder, content, retry } = makeBlock();
    const focus = vi.spyOn(retry, 'focus');

    revealBlock(holder, content);

    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(retry).toHaveFocus();
  });

  it('turns the light off after the spotlight', () => {
    const { holder, content, card } = makeBlock();

    revealBlock(holder, content);
    vi.advanceTimersByTime(SPOTLIGHT_MS);

    expect(lit(card)).toBe(false);
  });

  it('does not light a target twice from one late scroll end', () => {
    const { holder, content, card } = makeBlock();

    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(rect(2000, 80));
    revealBlock(holder, content);
    vi.advanceTimersByTime(SCROLL_SETTLE_MS);
    vi.advanceTimersByTime(SPOTLIGHT_MS);
    window.dispatchEvent(new Event('scrollend'));

    expect(lit(card)).toBe(false);
  });

  it('keeps the light on exactly as long as the pulse runs', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/spotlight.css'), 'utf8');

    expect(SPOTLIGHT_MS).toBe(1200);
    expect(css).toMatch(new RegExp(`blok-spotlight-flash ${SPOTLIGHT_MS}ms`));
  });
});

describe('scrolling to a place in the document', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(500);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('jumps to a block with the host\'s room above it, gliding unless motion is reduced', () => {
    const { holder } = makeBlock();

    vi.spyOn(holder, 'getBoundingClientRect').mockReturnValue(rect(2000, 80));
    jumpToTop(holder, 60);
    jumpToTop(holder);
    vi.spyOn(motion, 'prefersReducedMotion').mockReturnValue(true);
    jumpToTop(holder);

    expect(vi.mocked(window.scrollTo).mock.calls).toEqual([
      [{ top: 2440, behavior: 'smooth' }],
      [{ top: 2500, behavior: 'smooth' }],
      [{ top: 2500, behavior: 'instant' }],
    ]);
  });

  it('shows a block with the smallest scroll, and jumps for a held key', () => {
    const { holder } = makeBlock();

    showNearest(holder);
    showNearest(holder, { glide: false });

    expect(vi.mocked(holder.scrollIntoView).mock.calls).toEqual([[{ block: 'nearest', behavior: 'smooth' }], [{ block: 'nearest' }]]);
  });

  it('shows a caret past either edge with 30px of room, and leaves a visible one alone', () => {
    showCaret({ top: 0, bottom: 800 });
    expect(window.scrollBy).not.toHaveBeenCalled();

    showCaret({ top: -5, bottom: 15 });
    showCaret({ top: 790, bottom: 810 });

    expect(vi.mocked(window.scrollBy).mock.calls).toEqual([[0, -35], [0, 40]]);
  });

  it('puts the window back only after a move bigger than the slack', () => {
    restoreScroll(500);
    restoreScroll(900, 400);
    expect(window.scrollTo).not.toHaveBeenCalled();

    restoreScroll(499);
    restoreScroll(901, 400);

    expect(vi.mocked(window.scrollTo).mock.calls).toEqual([[0, 499], [0, 901]]);
  });
});

describe('restoreScrollBeforePaint', () => {
  const place = { y: 500 };

  beforeEach(() => {
    vi.clearAllMocks();
    place.y = 500;
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => place.y);
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    restoreScroll(0);
    vi.restoreAllMocks();
  });

  it('reads and sets the place only with the next frame', () => {
    const frames = stubFrames();
    const read = vi.spyOn(window, 'scrollY', 'get');

    read.mockClear();
    restoreScrollBeforePaint(400);
    expect(read).not.toHaveBeenCalled();
    expect(window.scrollTo).not.toHaveBeenCalled();

    frames.next();
    expect(vi.mocked(window.scrollTo).mock.calls).toEqual([[0, 400]]);
  });

  it('keeps the first place when more work follows in the same frame', () => {
    const frames = stubFrames();

    restoreScrollBeforePaint(scrollPlace());
    place.y = 0;
    expect(scrollPlace()).toBe(500);
    restoreScrollBeforePaint(scrollPlace());

    frames.next();
    expect(vi.mocked(window.scrollTo).mock.calls).toEqual([[0, 500]]);
    expect(scrollPlace()).toBe(0);
  });

  it('comes before a later scroll to a block, and never after it', () => {
    const frames = stubFrames();

    restoreScrollBeforePaint(400);
    showNearest(document.body);

    expect(vi.mocked(window.scrollTo).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(Element.prototype.scrollIntoView).mock.invocationCallOrder[0]);
    frames.next();
    expect(window.scrollTo).toHaveBeenCalledTimes(1);
  });

  it('is dropped by a restore that does not wait', () => {
    const frames = stubFrames();

    restoreScrollBeforePaint(400);
    restoreScroll(500);
    frames.next();

    expect(window.scrollTo).not.toHaveBeenCalled();
  });
});
