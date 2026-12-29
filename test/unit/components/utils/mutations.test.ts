import { describe, expect, it } from 'vitest';

import { isMutationBelongsToElement } from '../../../../src/components/utils/mutations';

const toNodeList = (nodes: Node[]): NodeList => nodes as unknown as NodeList;

const createMutation = (overrides: Partial<MutationRecord> = {}): MutationRecord => {
  const defaultTarget = document.createElement('div');

  return {
    addedNodes: toNodeList([]),
    attributeName: null,
    attributeNamespace: null,
    nextSibling: null,
    oldValue: null,
    previousSibling: null,
    removedNodes: toNodeList([]),
    target: defaultTarget,
    type: 'childList',
    ...overrides,
  };
};

describe('isMutationBelongsToElement', () => {
  it('ignores internal data-blok-empty attribute updates', () => {
    const element = document.createElement('div');
    const mutation = createMutation({
      type: 'attributes',
      attributeName: 'data-blok-empty',
      target: element,
    });

    expect(isMutationBelongsToElement(mutation, element)).toBe(false);
  });

  it('ignores the Show spotlight, which is not an edit', () => {
    const element = document.createElement('div');
    const card = document.createElement('div');

    element.appendChild(card);

    expect(isMutationBelongsToElement(createMutation({ type: 'attributes', attributeName: 'data-blok-spotlight', target: card }), element)).toBe(false);
  });

  it('ignores the focus mark that follows focus into a block, which is never saved', () => {
    const element = document.createElement('div');
    const editable = document.createElement('div');

    editable.contentEditable = 'true';
    element.appendChild(editable);

    expect(isMutationBelongsToElement(createMutation({ type: 'attributes', attributeName: 'data-blok-focus-mark', target: editable }), element)).toBe(false);
  });

  it('ignores a picture drawn late into a control, but not another picture there', () => {
    const element = document.createElement('div');
    const control = document.createElement('button');
    const late = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const other = document.createElementNS('http://www.w3.org/2000/svg', 'svg');

    late.setAttribute('data-blok-late-picture', '');
    control.append(late, other);
    element.appendChild(control);

    expect(isMutationBelongsToElement(createMutation({ target: control, addedNodes: toNodeList([late]) }), element)).toBe(false);
    expect(isMutationBelongsToElement(createMutation({ target: control, addedNodes: toNodeList([late, other]) }), element)).toBe(true);
  });

  it('ignores the toolbar in a block inside a column, and its text', () => {
    const column = document.createElement('div');
    const block = document.createElement('div');
    const toolbar = document.createElement('div');
    const text = document.createTextNode('+');

    toolbar.setAttribute('data-blok-toolbar', '');
    toolbar.appendChild(text);
    column.appendChild(block);
    block.appendChild(toolbar);

    expect(isMutationBelongsToElement(createMutation({ target: block, addedNodes: toNodeList([toolbar]) }), column)).toBe(false);
    expect(isMutationBelongsToElement(createMutation({ type: 'attributes', attributeName: 'class', target: toolbar }), column)).toBe(false);
    expect(isMutationBelongsToElement(createMutation({ type: 'characterData', target: text }), column)).toBe(false);
    expect(isMutationBelongsToElement(createMutation({ type: 'attributes', attributeName: 'class', target: block }), column)).toBe(true);
  });

  describe('a selection of table cells', () => {
    const grid = document.createElement('table');
    const paint = (name: string): HTMLElement => {
      const node = document.createElement('div');

      node.setAttribute(name, '');
      node.appendChild(document.createElement('i'));

      return node;
    };

    it.each(['data-blok-table-cell-selected', 'data-blok-gesture-owner', 'data-blok-tool-selection'])('ignores %s', (attributeName) => {
      expect(isMutationBelongsToElement(createMutation({ type: 'attributes', attributeName, target: grid }), grid)).toBe(false);
    });

    it.each(['data-blok-table-selection-overlay', 'data-blok-table-selection-pill'])('ignores %s: put in, taken out and moved', (name) => {
      const node = paint(name);

      // Detached: by the time the records arrive it is often gone again.
      expect(isMutationBelongsToElement(createMutation({ target: grid, removedNodes: toNodeList([node]) }), grid)).toBe(false);
      grid.appendChild(node);
      expect(isMutationBelongsToElement(createMutation({ target: grid, addedNodes: toNodeList([node]) }), grid)).toBe(false);
      expect(isMutationBelongsToElement(createMutation({ type: 'attributes', attributeName: 'style', target: node.children[0] }), grid)).toBe(false);
    });

    it('keeps a change that comes with something else', () => {
      const overlay = paint('data-blok-table-selection-overlay');
      const row = document.createElement('tr');

      expect(isMutationBelongsToElement(createMutation({ target: grid, addedNodes: toNodeList([overlay, row]) }), grid)).toBe(true);
      expect(isMutationBelongsToElement(createMutation({ type: 'attributes', attributeName: 'style', target: grid }), grid)).toBe(true);
    });
  });

  it('ignores the joined-fill mark on a <mark>, which is never saved', () => {
    const element = document.createElement('div');
    const mark = document.createElement('mark');

    element.appendChild(mark);

    expect(isMutationBelongsToElement(createMutation({ type: 'attributes', attributeName: 'data-blok-mark-joined', target: mark }), element)).toBe(false);
  });

  it('ignores internal data-blok-toggle-open attribute updates', () => {
    const element = document.createElement('div');
    const mutation = createMutation({
      type: 'attributes',
      attributeName: 'data-blok-toggle-open',
      target: element,
    });

    expect(isMutationBelongsToElement(mutation, element)).toBe(false);
  });

  it.each([
    'data-blok-slash-search',
    'role',
    'aria-expanded',
    'aria-autocomplete',
    'aria-haspopup',
    'aria-label',
    'aria-controls',
    'aria-activedescendant',
  ])('ignores the toolbox combobox attribute %s on editable text', (attributeName) => {
    const element = document.createElement('div');
    const pill = document.createElement('span');

    element.setAttribute('contenteditable', 'true');
    element.appendChild(pill);

    expect(isMutationBelongsToElement(createMutation({ type: 'attributes', attributeName, target: element }), element)).toBe(false);
    expect(isMutationBelongsToElement(createMutation({ type: 'attributes', attributeName, target: pill }), element)).toBe(false);
  });

  it('keeps combobox-named attribute changes outside editable text', () => {
    const element = document.createElement('div');
    const button = document.createElement('button');

    element.appendChild(button);

    const mutation = createMutation({
      type: 'attributes',
      attributeName: 'aria-expanded',
      target: button,
    });

    expect(isMutationBelongsToElement(mutation, element)).toBe(true);
  });

  it('keeps text changes in editable text', () => {
    const element = document.createElement('div');
    const text = document.createTextNode('/');

    element.setAttribute('contenteditable', 'true');
    element.appendChild(text);

    expect(isMutationBelongsToElement(createMutation({ type: 'characterData', target: text }), element)).toBe(true);
    expect(isMutationBelongsToElement(createMutation({ type: 'childList', target: element, addedNodes: toNodeList([ text ]) }), element)).toBe(true);
  });

  it('returns true when mutation affects the element or its descendants', () => {
    const element = document.createElement('div');
    const child = document.createElement('span');

    element.appendChild(child);

    const mutation = createMutation({
      type: 'attributes',
      attributeName: 'class',
      target: child,
    });

    expect(isMutationBelongsToElement(mutation, element)).toBe(true);
  });

  it('returns false for mutations outside of the element tree when not a childList change', () => {
    const element = document.createElement('div');
    const otherElement = document.createElement('div');
    const mutation = createMutation({
      type: 'attributes',
      attributeName: 'data-blok-test',
      target: otherElement,
    });

    expect(isMutationBelongsToElement(mutation, element)).toBe(false);
  });

  it('returns true when the element itself is added', () => {
    const element = document.createElement('div');
    const parent = document.createElement('div');

    const mutation = createMutation({
      type: 'childList',
      target: parent,
      addedNodes: toNodeList([ element ]),
    });

    expect(isMutationBelongsToElement(mutation, element)).toBe(true);
  });

  it('returns true when the element itself is removed', () => {
    const element = document.createElement('div');
    const parent = document.createElement('div');

    const mutation = createMutation({
      type: 'childList',
      target: parent,
      removedNodes: toNodeList([ element ]),
    });

    expect(isMutationBelongsToElement(mutation, element)).toBe(true);
  });

  it('returns false when childList mutation does not reference the element', () => {
    const element = document.createElement('div');
    const parent = document.createElement('div');
    const unrelatedChild = document.createElement('span');

    const mutation = createMutation({
      type: 'childList',
      target: parent,
      addedNodes: toNodeList([ unrelatedChild ]),
      removedNodes: toNodeList([]),
    });

    expect(isMutationBelongsToElement(mutation, element)).toBe(false);
  });
});
