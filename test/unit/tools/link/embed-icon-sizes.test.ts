/**
 * Each icon of the embed tool is the drawing made for the size it is shown at:
 * the 16 drawing at 16 px, the 20 drawing at 20 px. The sizes themselves are
 * pinned in test/unit/styles/media-icon-sizes.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Embed, type EmbedData } from '../../../../src/tools/link/embed';
import { renderEmbedOverlay } from '../../../../src/tools/link/embed/overlay';
import type { API, BlockToolConstructorOptions } from '../../../../types';
import type { BlokConfig } from '../../../../types/configs/blok-config';

const SMALL = '0 0 16 16';
const FULL = '0 0 20 20';

const canvases = (root: ParentNode, selector = 'svg'): (string | null)[] =>
  [...root.querySelectorAll(selector)].map((svg) => svg.getAttribute('viewBox'));

const mount = (
  data: Partial<EmbedData>,
  linkPaste: NonNullable<BlokConfig['linkPaste']>,
  readOnly = false
): HTMLElement => {
  const options = {
    api: {
      i18n: { t: (key: string) => key, has: () => false, getLocale: () => 'en' },
      blocks: { delete: (): void => undefined },
      config: { linkPaste },
      events: { on: (): void => undefined, off: (): void => undefined },
    } as unknown as API,
    block: { id: 'embed-block', dispatchChange: (): void => undefined } as never,
    config: {},
    readOnly,
    data,
  } as BlockToolConstructorOptions<EmbedData>;
  const root = new Embed(options).render();

  document.body.appendChild(root);

  return root;
};

const generic = (source: string): Partial<EmbedData> => ({ service: '', source, embed: source, kind: 'iframe' });

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('embed tool — the drawing fits the size', () => {
  it('draws every toolbar button from the 16 set', () => {
    const overlay = renderEmbedOverlay({
      alignment: 'center',
      captionVisible: false,
      source: 'https://youtu.be/dQw4w9WgXcQ',
      i18n: { t: (key: string): string => key },
      onAlign: () => undefined,
      onToggleCaption: () => undefined,
    });
    const found = canvases(overlay);

    expect(found.length).toBeGreaterThanOrEqual(7);
    expect(new Set(found)).toEqual(new Set([SMALL]));
  });

  it('draws the link card globe and its actions from the 16 set', () => {
    const card = mount(generic('https://example.com/page'), { allowGenericEmbed: false });

    expect(canvases(card, '.blok-embed-linkcard__glyph svg')).toEqual([SMALL]);
    expect(canvases(card, '.blok-embed-linkcard__action svg')).toEqual([SMALL, SMALL, SMALL]);
  });

  it('draws the empty field icon from the 16 set, and keeps it there while typing', () => {
    const empty = mount({}, { allowGenericEmbed: true });
    const input = empty.querySelector('input');

    expect(canvases(empty, '.blok-embed-empty__bar-icon svg')).toEqual([SMALL]);

    if (input === null) throw new Error('no input');
    input.value = 'https://no-such-provider.test/page';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(canvases(empty, '.blok-embed-empty__bar-icon svg')).toEqual([SMALL]);

    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(canvases(empty, '.blok-embed-empty__bar-icon svg')).toEqual([SMALL]);
  });

  it('draws the read-only note globe from the 16 set', () => {
    const empty = mount({}, { allowGenericEmbed: true }, true);

    expect(canvases(empty, '.blok-embed-empty__readonly-glyph svg')).toEqual([SMALL]);
  });

  it('draws the click-to-load globe from the 20 set', () => {
    const gate = mount(generic('https://third.party.test/page'), { allowGenericEmbed: true }, true);

    expect(canvases(gate, '.blok-embed-gate__glyph svg')).toEqual([FULL]);
  });
});
