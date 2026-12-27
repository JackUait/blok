import { describe, expect, it } from 'vitest';

import { renderColumnsPreview } from '../../../../src/tools/column-list/preview';
import { renderToggleHeadingPreview } from '../../../../src/tools/header/preview';
import { renderBulletedListPreview, renderNumberedListPreview } from '../../../../src/tools/list/preview';

/** The place each element carries, next to the place it has. */
const places = (elements: Iterable<HTMLElement>): Array<[string, string]> =>
  Array.from(elements, element => [
    element.style.getPropertyValue('--i').trim(),
    String(Array.from(element.parentElement?.children ?? []).indexOf(element)),
  ]);

describe('places in the toolbox drawings', () => {
  it.each([ ['bulleted', renderBulletedListPreview], ['numbered', renderNumberedListPreview] ])('numbers every row of the %s list', (_name, render) => {
    const found = places(render().querySelectorAll<HTMLElement>('[data-row]'));

    expect(found).toHaveLength(5);
    found.forEach(([ carried, real ]) => expect(carried).toBe(real));
  });

  it.each([1, 2, 3, 4, 5, 6])('numbers every line under toggle heading %i', (level) => {
    const found = places(renderToggleHeadingPreview(level).querySelectorAll<HTMLElement>('[data-part="children"] > *'));

    expect(found.length).toBeGreaterThan(1);
    found.forEach(([ carried, real ]) => expect(carried).toBe(real));
  });

  it.each([2, 3, 4, 5])('names the dot of each of %i columns', (count) => {
    const dots = Array.from(renderColumnsPreview(count).querySelectorAll('[data-column] [data-dot]'), dot => dot.getAttribute('data-dot'));

    expect(dots).toEqual(['orange', 'green', 'purple', 'pink', 'teal'].slice(0, count));
  });
});
