import { describe, expect, it } from 'vitest';

import { setAttributeIfChanged, setStyleIfChanged } from '../../../../src/components/utils/write-if-changed';

/**
 * How many changes the browser reports for `work`.
 * @param target - the element to watch
 * @param work - the writes
 */
const changesOf = (target: Element, work: () => void): number => {
  const observer = new MutationObserver(() => undefined);

  observer.observe(target, { attributes: true });
  work();

  const { length } = observer.takeRecords();

  observer.disconnect();

  return length;
};

describe('write-if-changed', () => {
  it('writes an attribute once, and again only for another value', () => {
    const element = document.createElement('div');

    expect(changesOf(element, () => {
      setAttributeIfChanged(element, 'data-a', '1');
      setAttributeIfChanged(element, 'data-a', '1');
      setAttributeIfChanged(element, 'data-a', '2');
    })).toBe(2);
    expect(element.getAttribute('data-a')).toBe('2');
  });

  it('writes an empty value on an element without the attribute', () => {
    const element = document.createElement('div');

    setAttributeIfChanged(element, 'data-a', '');

    expect(element.hasAttribute('data-a')).toBe(true);
  });

  it('writes a style once, and again only for another value', () => {
    const element = document.createElement('div');

    expect(changesOf(element, () => {
      setStyleIfChanged(element, '--depth', '1');
      setStyleIfChanged(element, '--depth', '1');
      setStyleIfChanged(element, '--depth', '2');
    })).toBe(2);
    expect(element.style.getPropertyValue('--depth')).toBe('2');
  });
});
