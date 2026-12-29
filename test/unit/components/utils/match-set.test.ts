import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MatchSet } from '../../../../src/components/utils/match-set';

describe('MatchSet', () => {
  let root: HTMLElement;
  let set: MatchSet;
  let observer: MutationObserver;

  /** Hands the set what changed since the last call, as an observer's callback does. */
  const deliver = (): void => set.note(observer.takeRecords());

  const names = (): string[] => set.elements.map((element) => element.id).sort();

  beforeEach(() => {
    vi.clearAllMocks();
    root = document.createElement('div');
    root.innerHTML = '<p><i id="a" data-mark></i></p><section></section>';
    document.body.append(root);
    set = new MatchSet(root, '[data-mark]');
    observer = new MutationObserver(() => undefined);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-mark'] });
  });

  afterEach(() => {
    observer.disconnect();
    root.remove();
    vi.restoreAllMocks();
  });

  it('starts with the matches already there', () => {
    expect(names()).toEqual(['a']);
  });

  it('takes in an added match and one inside an added subtree', () => {
    root.querySelector('section')?.insertAdjacentHTML('beforeend', '<i id="b" data-mark></i><div><i id="c" data-mark></i></div>');
    deliver();

    expect(names()).toEqual(['a', 'b', 'c']);
  });

  it('drops a match removed alone or with its parent', () => {
    root.querySelector('p')?.remove();
    deliver();

    expect(set.size).toBe(0);
  });

  it('keeps a match that only moved', () => {
    const moved = root.querySelector('p');

    moved?.remove();
    root.querySelector('section')?.append(moved ?? '');
    deliver();

    expect(names()).toEqual(['a']);
  });

  it('drops a match added and removed in one batch', () => {
    const added = document.createElement('i');

    added.setAttribute('data-mark', '');
    root.append(added);
    added.remove();
    deliver();

    expect(names()).toEqual(['a']);
  });

  it('follows the attribute', () => {
    root.querySelector('section')?.setAttribute('data-mark', '');
    root.querySelector('i')?.removeAttribute('data-mark');
    deliver();

    expect(set.elements).toEqual([root.querySelector('section')]);
  });

  it('looks only at what changed', () => {
    const scan = vi.spyOn(root, 'querySelectorAll');

    root.querySelector('section')?.append(document.createElement('b'));
    deliver();

    expect(scan).not.toHaveBeenCalled();
  });
});
