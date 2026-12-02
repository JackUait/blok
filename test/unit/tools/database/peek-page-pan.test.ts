import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pageColumnStart } from '../../../../src/tools/database/peek-page-pan';

const at = (el: HTMLElement, left: number, width: number): void => {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(left, 0, width, 20));
};

/** A top-level block: holder → content element. */
const block = (redactor: HTMLElement, stretched: boolean): HTMLElement => {
  const holder = document.createElement('div');
  const content = document.createElement('div');

  holder.setAttribute('data-blok-element', '');
  if (stretched) {
    holder.setAttribute('data-blok-stretched', 'true');
  }
  content.setAttribute('data-blok-element-content', '');
  holder.appendChild(content);
  redactor.appendChild(holder);

  return content;
};

describe('pageColumnStart', () => {
  const host = document.createElement('div');
  const redactor = document.createElement('div');

  beforeEach(() => {
    vi.clearAllMocks();
    redactor.setAttribute('data-blok-redactor', '');
    host.appendChild(redactor);
    document.body.appendChild(host);
    at(host, 0, 1400);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    redactor.replaceChildren();
    host.remove();
  });

  it('skips a stretched block for the text column of the next block', () => {
    at(block(redactor, true), 64, 1328);
    at(block(redactor, false), 368, 720);

    expect(pageColumnStart(host, false)).toBe(368);
  });

  it('takes the database title when every block is stretched', () => {
    const database = block(redactor, true);
    const title = document.createElement('div');

    title.setAttribute('data-blok-database-title', '');
    database.appendChild(title);
    at(database, 64, 1328);
    at(title, 368, 720);

    expect(pageColumnStart(host, false)).toBe(368);
  });

  it('skips a nested block inside a stretched one', () => {
    const database = block(redactor, true);
    const nested = document.createElement('div');

    nested.setAttribute('data-blok-element-content', '');
    database.appendChild(nested);
    at(database, 64, 1328);
    at(nested, 722, 602);
    at(block(redactor, false), 368, 720);

    expect(pageColumnStart(host, false)).toBe(368);
  });
});
