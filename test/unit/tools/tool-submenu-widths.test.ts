/**
 * Block menu submenus that tools build take their width from the menu width table,
 * in the editor's locale.
 */
import { describe, expect, it } from 'vitest';

import { AudioTool } from '../../../src/tools/audio';
import { CodeTool } from '../../../src/tools/code';
import { ImageTool } from '../../../src/tools/image';
import { Quote as QuoteTool } from '../../../src/tools/quote';
import { VideoTool } from '../../../src/tools/video';
import { menuWidthPx, type MenuWidthId } from '../../../src/components/utils/popover/menu-width';
import type { API, BlockAPI, MenuConfig } from '../../../types';

const api = (locale: string): API => ({
  styles: { block: 'blok-block', input: 'blok-input' },
  media: { reportFailure: (): void => undefined, clearFailure: (): void => undefined, confirmLeave: (): void => undefined },
  uploader: { isConfigured: (): boolean => true },
  i18n: {
    t: (key: string): string => key,
    has: (): boolean => false,
    getLocale: (): string => locale,
  },
} as unknown as API);

const block = (name: string): BlockAPI => ({
  id: 'b1',
  name,
  holder: document.createElement('div'),
  dispatchChange: (): void => undefined,
} as unknown as BlockAPI);

type Item = { name?: string; children?: { width?: string } };

const widthOf = (settings: MenuConfig, name: string): string | undefined =>
  (settings as Item[]).find((item) => item.name === name)?.children?.width;

type Tool = { render(): unknown; renderSettings(): MenuConfig };

const CASES: Array<{ id: MenuWidthId; item: string; locale: string; make: (locale: string) => Tool }> = [
  {
    id: 'image-alignment',
    item: 'image-alignment',
    locale: 'ru',
    make: (locale) => new ImageTool({ data: { url: 'https://x/y.png' }, config: {}, api: api(locale), block: block('image'), readOnly: false }),
  },
  {
    id: 'audio-alignment',
    item: 'audio-alignment',
    locale: 'de',
    make: (locale) => new AudioTool({ data: { url: 'https://x/y.mp3' }, config: {}, api: api(locale), block: block('audio'), readOnly: false }),
  },
  {
    id: 'video-alignment',
    item: 'video-alignment',
    locale: 'de',
    make: (locale) => new VideoTool({ data: { url: 'https://x/y.mp4' }, config: {}, api: api(locale), block: block('video'), readOnly: false }),
  },
  {
    id: 'quote-size',
    item: 'quote-size',
    locale: 'ru',
    make: (locale) => new QuoteTool({ data: { text: 'q', size: 'default' }, config: {}, api: api(locale), block: block('quote'), readOnly: false } as never),
  },
  {
    id: 'code-block-language',
    item: 'code-language',
    locale: 'ru',
    make: (locale) => new CodeTool({ data: { code: 'a', language: 'javascript' }, config: {}, api: api(locale), block: block('code'), readOnly: false } as never),
  },
];

describe('tool submenu widths', () => {
  for (const { id, item, locale, make } of CASES) {
    it(`${id} is ${menuWidthPx(id, 'en')} in en and ${menuWidthPx(id, locale)} in ${locale}`, () => {
      for (const code of ['en', locale]) {
        const tool = make(code);

        tool.render();

        expect(widthOf(tool.renderSettings(), item)).toBe(menuWidthPx(id, code));
      }
    });
  }
});
