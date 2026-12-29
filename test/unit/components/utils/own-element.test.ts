import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DATA_ATTR } from '../../../../src/components/constants/data-attributes';
import { findAllOwn, findOwn, findOwnOutsideChildren, isTextBlankWithoutChrome, ownClone, textWithoutChrome } from '../../../../src/components/utils/own-element';

const makeHolder = (): HTMLElement => {
  const holder = document.createElement('div');

  holder.setAttribute('data-blok-element', '');

  return holder;
};

/** Toggle shape: marker on the tool root, child holders inside its slot. */
const makeToggle = (open: boolean, children: HTMLElement[] = []): HTMLElement => {
  const holder = makeHolder();
  const root = document.createElement('div');
  const slot = document.createElement('div');

  root.setAttribute('data-blok-toggle-open', String(open));
  slot.setAttribute('data-blok-toggle-children', '');
  slot.append(...children);
  root.appendChild(slot);
  holder.appendChild(root);

  return holder;
};

/** Callout shape: no marker of its own, child holders inside its slot. */
const makeCallout = (children: HTMLElement[]): HTMLElement => {
  const holder = makeHolder();
  const slot = document.createElement('div');

  slot.setAttribute('data-blok-toggle-children', '');
  slot.append(...children);
  holder.appendChild(slot);

  return holder;
};

describe('findOwn', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('skips a nested block\'s marker that matches a value selector the block itself does not', () => {
    const holder = makeToggle(true, [makeToggle(false)]);

    expect(findOwn(holder, '[data-blok-toggle-open="false"]')).toBeNull();
  });

  it('returns null for a container whose only marker belongs to a child', () => {
    const holder = makeCallout([makeToggle(true)]);

    expect(findOwn(holder, '[data-blok-toggle-open]')).toBeNull();
  });

  it('returns the block\'s own marker when it has one', () => {
    const holder = makeToggle(false, [makeToggle(true)]);
    const own = holder.firstElementChild;

    expect(findOwn(holder, '[data-blok-toggle-open]')).toBe(own);
  });

  it('finds an own element that comes after a nested block in document order', () => {
    const holder = makeCallout([makeToggle(true)]);
    const ownAfter = document.createElement('span');

    ownAfter.setAttribute('data-blok-toggle-open', 'false');
    holder.appendChild(ownAfter);

    expect(findOwn(holder, '[data-blok-toggle-open]')).toBe(ownAfter);
  });

  it('treats a selector that matches a nested holder as the child\'s', () => {
    const holder = makeCallout([makeHolder()]);

    expect(findOwn(holder, '[data-blok-element]')).toBeNull();
  });

  it('owns everything no nested holder claims when the holder lacks the holder attribute', () => {
    const holder = document.createElement('div');
    const marker = document.createElement('div');

    marker.setAttribute('data-blok-toggle-open', 'true');
    holder.appendChild(marker);

    expect(findOwn(holder, '[data-blok-toggle-open]')).toBe(marker);
  });
});

describe('findAllOwn', () => {
  it('returns every match the block owns, in order, and none from a nested holder', () => {
    const child = makeHolder();
    const childInput = document.createElement('div');

    childInput.setAttribute('contenteditable', 'true');
    child.appendChild(childInput);
    const callout = makeCallout([child]);
    const first = document.createElement('div');
    const second = document.createElement('div');

    first.setAttribute('contenteditable', 'true');
    second.setAttribute('contenteditable', 'true');
    callout.prepend(first);
    callout.append(second);

    expect(findAllOwn(callout, '[contenteditable="true"]')).toEqual([first, second]);
  });
});

describe('ownClone', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('leaves out the block toolbar that sits in the hovered holder', () => {
    const holder = makeHolder();
    const content = document.createElement('div');
    const toolbar = document.createElement('div');

    content.innerHTML = '<div contenteditable="true">See <b>it</b> </div>';
    toolbar.setAttribute('data-blok-toolbar', '');
    toolbar.innerHTML = '<div role="button" aria-label="Insert block"></div>';
    holder.append(content, toolbar);

    expect(ownClone(holder).innerHTML).toBe('<div><div contenteditable="true">See <b>it</b> </div></div>');
  });
});

describe('text without tool chrome', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const root = (html: string): HTMLElement => {
    const element = document.createElement('div');

    element.innerHTML = html;

    return element;
  };

  it('reads nested text in document order and leaves chrome out', () => {
    const element = root(`a<b>b<i>c</i></b><!-- no --><span ${DATA_ATTR.chrome}>arrow</span>d`);

    expect(textWithoutChrome(element)).toBe('abcd');
    expect(isTextBlankWithoutChrome(element)).toBe(false);
  });

  it('is blank for whitespace, chrome only, or nothing', () => {
    expect(isTextBlankWithoutChrome(root(''))).toBe(true);
    expect(isTextBlankWithoutChrome(root('<p> \n</p><p></p>'))).toBe(true);
    expect(isTextBlankWithoutChrome(root(`<span ${DATA_ATTR.chrome}>arrow</span>`))).toBe(true);
  });
});

describe('findOwnOutsideChildren', () => {
  const CLOSED = '[data-blok-toggle-open="false"]';
  const AREAS = '[data-blok-toggle-children], [data-blok-nested-blocks]';

  it('finds what findOwn finds for each shape of a parent', () => {
    const beside = makeCallout([makeToggle(false)]);
    const markedArea = makeCallout([makeToggle(true)]);
    const noArea = makeHolder();
    const own = document.createElement('div');

    own.append(makeToggle(false), document.createElement('p'));
    noArea.append(own);
    beside.append(document.createElement('p'));
    markedArea.firstElementChild?.setAttribute('data-blok-toggle-open', 'false');
    const shapes = [
      makeToggle(true, [makeToggle(false)]), makeToggle(false, [makeToggle(true)]), makeCallout([makeToggle(false)]), beside, markedArea, noArea, makeHolder(),
    ];

    expect(shapes.map(holder => findOwnOutsideChildren(holder, CLOSED, AREAS))).toEqual(shapes.map(holder => findOwn(holder, CLOSED)));

    // A tool may set the marker after its child area, or have no area at all.
    beside.lastElementChild?.setAttribute('data-blok-toggle-open', 'false');
    own.lastElementChild?.setAttribute('data-blok-toggle-open', 'false');
    expect(findOwnOutsideChildren(beside, CLOSED, AREAS)).toBe(beside.lastElementChild);
    expect(findOwnOutsideChildren(noArea, CLOSED, AREAS)).toBe(own.lastElementChild);
  });
});
