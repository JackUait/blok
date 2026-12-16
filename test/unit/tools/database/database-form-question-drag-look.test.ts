import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DatabaseFormQuestionDrag } from '../../../../src/tools/database/database-form-question-drag';

/** research/verify/db2.json, db-form-question-reorder: Notion rings no card under the pointer while a question drags. */

const card = (id: string, top: number): HTMLElement => {
  const el = document.createElement('div');

  el.setAttribute('data-blok-database-form-question', id);
  Object.defineProperty(el, 'getBoundingClientRect', {
    value: () => ({ left: 0, top, right: 600, bottom: top + 100, width: 600, height: 100, x: 0, y: top, toJSON: () => ({}) }),
    configurable: true,
  });

  return el;
};

const pointer = (type: string, y: number): void => {
  document.dispatchEvent(new PointerEvent(type, { clientX: 10, clientY: y, button: 0, bubbles: true }));
};

describe('form question drag look', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('marks the form while a question drags, and clears it on the drop', () => {
    const form = document.createElement('div');
    const first = card('a', 0);

    form.append(first, card('b', 120));
    document.body.appendChild(form);
    const drag = new DatabaseFormQuestionDrag(form, vi.fn());

    drag.begin(first, new PointerEvent('pointerdown', { clientX: 10, clientY: 10 }));
    pointer('pointermove', 60);
    expect(form.hasAttribute('data-blok-database-form-dragging')).toBe(true);
    pointer('pointerup', 60);
    expect(form.hasAttribute('data-blok-database-form-dragging')).toBe(false);
  });
});
