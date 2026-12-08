import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, settle, reflectContentEditable, type Booted } from './roundtrip-harness';

reflectContentEditable();

beforeAll(() => {
  if (typeof (Element.prototype as { getAnimations?: unknown }).getAnimations !== 'function') {
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [] });
  }
});

const doc = (): OutputData => ({
  blocks: [
    {
      id: 't',
      type: 'table',
      data: {
        withHeadings: false,
        withHeadingColumn: false,
        content: [[{ blocks: ['a'] }, { blocks: ['b'] }], [{ blocks: ['c'] }, { blocks: ['d'] }]],
      },
      content: ['a', 'b', 'c', 'd'],
    },
    ...['a', 'b', 'c', 'd'].map(id => ({ id, type: 'paragraph', parent: 't', data: { text: 'x' } })),
  ] as OutputBlockData[],
});

const get = <T extends HTMLElement = HTMLElement>(sel: string): T => {
  const el = document.querySelector<T>(sel);

  if (el === null) {
    throw new Error(`no ${sel}`);
  }

  return el;
};

const sizeButton = (): HTMLButtonElement => get<HTMLButtonElement>('[data-blok-table-fullscreen-size]');
const sizeEditor = (): HTMLElement => get('[data-blok-table-fullscreen-size-editor]');

describe('table full screen across a read-only switch', () => {
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted?.editor.destroy();
    booted?.holder.remove();
    booted = null;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('opened while read-only, then made editable: the size button opens the size editor', async () => {
    booted = await boot(doc(), { readOnly: true });
    get('[data-blok-table-fullscreen-toggle]').click();
    await booted.editor.readOnly.toggle(false);
    await settle();

    expect(sizeButton().disabled).toBe(false);
    sizeButton().click();

    expect(sizeEditor().hidden).toBe(false);
  });

  it('opened while editable, then made read-only: the size button is disabled', async () => {
    booted = await boot(doc());
    get('[data-blok-table-fullscreen-toggle]').click();
    await booted.editor.readOnly.toggle(true);
    await settle();

    expect(sizeButton().disabled).toBe(true);
  });

  it('size editor open, then made read-only: the size editor closes', async () => {
    booted = await boot(doc());
    get('[data-blok-table-fullscreen-toggle]').click();
    sizeButton().click();
    expect(sizeEditor().hidden).toBe(false);

    await booted.editor.readOnly.toggle(true);
    await settle();

    expect(sizeEditor().hidden).toBe(true);
    expect(sizeButton().getAttribute('aria-expanded')).toBe('false');
  });
});
