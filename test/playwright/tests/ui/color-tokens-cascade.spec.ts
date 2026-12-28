import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { ensureBlokBundleBuilt, TEST_PAGE_URL } from '../helpers/ensure-build';

interface ManifestToken {
  name: string;
  light: string | null;
  dark: string | null;
  hcLight: string | null;
  hcDark: string | null;
}

type Theme = 'light' | 'dark' | null;
type Contrast = 'high' | 'normal' | null;
type Scheme = 'light' | 'dark';
type Expected = Array<[string, string | null]>;

interface Probe {
  expected: Expected;
  repointed: Array<[string, string]>;
  theme: Theme;
  contrast: Contrast;
}

interface ProbeResult {
  checked: number;
  repointedChecked: number;
  media: { dark: boolean; more: boolean };
  attributes: { theme: string | null; contrast: string | null };
  host: string[];
  popover: string[];
  repointed: string[];
}

const ROOT = path.resolve(__dirname, '../../../..');
// Only tier `blok` is in Blok's CSS; `playground` tokens live on the design-system page alone.
const MANIFEST = (JSON.parse(readFileSync(path.join(ROOT, 'scripts/design-tokens.json'), 'utf8')) as Array<ManifestToken & { tier: string }>)
  .filter((token) => token.tier === 'blok');
const MANIFEST_NAMES = new Set(MANIFEST.map((token) => token.name));

/** The value a token must have in one effective state. A missing high-contrast value falls back to the normal one. */
const expectedFor = (dark: boolean, high: boolean): Expected => [
  ...MANIFEST.map((token): [string, string | null] => {
    const normal = dark ? token.dark : token.light;
    const strong = dark ? token.hcDark : token.hcLight;

    return [token.name, high ? strong ?? normal : normal];
  }),
  ['--blok-hover-dir', dark ? '1' : '-1'],
  ['--blok-hover-mult', high ? '3' : '1'],
];

type Block = 'base' | 'media-dark' | 'attr-dark';

interface Declaration {
  token: string;
  block: Block;
  value: string;
}

/** Kind of rule, read from its selector. Only the editor-wide rules count; a rule scoped to one part is meant to differ. */
const blockOf = (selector: string, media: string): Block | null => {
  if (/prefers-color-scheme:\s*dark/.test(media) && selector.includes(':root:not([data-blok-theme="light"]) [data-blok-interface]')) {
    return 'media-dark';
  }
  if (media === '' && selector.includes('[data-blok-theme="dark"] [data-blok-interface]')) {
    return 'attr-dark';
  }
  if (media === '' && /(^|,)\s*:where\(\[data-blok-interface\]\)/.test(selector)) {
    return 'base';
  }

  return null;
};

const declarationIn = (text: string, stack: string[]): Declaration | null => {
  const match = /^(--blok-[\w-]+)\s*:\s*([\s\S]+)$/.exec(text.trim());
  const block = blockOf(stack[stack.length - 1] ?? '', stack.slice(0, -1).filter((part) => part.startsWith('@media')).join(' '));

  return match === null || block === null ? null : { token: match[1], block, value: match[2].trim() };
};

/** Every --blok-* declaration in the editor-wide rules of one stylesheet, in source order. */
const declarationsOf = (file: string): Declaration[] => {
  const css = readFileSync(path.join(ROOT, 'src/styles', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const stack: string[] = [];
  const found: Declaration[] = [];
  let buffer = '';

  for (const char of css) {
    if (char === '{') {
      stack.push(buffer.trim().replace(/\s+/g, ' '));
      buffer = '';
    } else if (char === '}') {
      stack.pop();
      buffer = '';
    } else if (char === ';') {
      found.push(...[declarationIn(buffer, stack)].filter((declaration) => declaration !== null));
      buffer = '';
    } else {
      buffer += char;
    }
  }

  return found;
};

// The cascade order of the sheets that declare editor-wide tokens: database.css loads lazily into its marker after both.
const DECLARATIONS = [ 'colors.css', 'notion-colors.css', 'database.css' ].flatMap(declarationsOf);

/** Old Blok tokens that, in this state, end up as `var(<manifest token>)`. */
const repointedFor = (theme: Theme, scheme: Scheme): Array<[string, string]> => {
  const applies = (block: Block): boolean =>
    block === 'base' ||
    (block === 'media-dark' && theme !== 'light' && scheme === 'dark') ||
    (block === 'attr-dark' && theme === 'dark');
  const last = new Map<string, string>();

  DECLARATIONS.filter((declaration) => applies(declaration.block)).forEach((declaration) => {
    last.set(declaration.token, declaration.value);
  });

  return [...last].flatMap(([token, value]): Array<[string, string]> => {
    const target = /^var\((--blok-[\w-]+)\)$/.exec(value)?.[1];

    return target !== undefined && MANIFEST_NAMES.has(target) && !MANIFEST_NAMES.has(token) ? [[token, target]] : [];
  });
};

const DATABASE = [
  {
    id: 'db-1',
    type: 'database',
    data: {
      schema: [
        { id: 'prop-title', name: 'Title', type: 'title', position: 'a0' },
      ],
      views: [
        { id: 'view-1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['prop-title'] },
      ],
      activeViewId: 'view-1',
    },
    content: ['row-1'],
  },
  { id: 'row-1', type: 'database-row', data: { position: 'a0', properties: { 'prop-title': 'Row' } } },
  { id: 'p-1', type: 'paragraph', data: { text: 'Text' } },
];

/** Mounts an editor with a database, so the lazy database sheet is in the cascade too. */
const boot = async (page: Page): Promise<void> => {
  await page.goto(TEST_PAGE_URL);
  await page.evaluate(async (blocks) => {
    const holder = document.createElement('div');

    document.body.appendChild(holder);
    window.blokInstance = new window.Blok({ holder, data: { blocks } });
    await window.blokInstance.isReady;
  }, DATABASE);
  await page.waitForFunction(() => {
    const sheet = [...document.querySelectorAll('#blok-styles, style[data-blok-styles]')].map((tag) => tag.textContent ?? '').join('');

    return sheet !== '' && !/data-blok-sheet=["']?database["']?\]/.test(sheet);
  });
};

/** Sets the two switches, then reads every token on the editor and on a popover outside it. */
const readState = async (page: Page, probe: Probe): Promise<ProbeResult> => page.evaluate(({ expected, repointed, theme, contrast }) => {
  const root = document.documentElement;

  for (const [attribute, value] of [['data-blok-theme', theme], ['data-blok-contrast', contrast]] as const) {
    if (value === null) {
      root.removeAttribute(attribute);
    } else {
      root.setAttribute(attribute, value);
    }
  }

  const host = document.querySelector('[data-blok-interface]');

  if (host === null) {
    throw new Error('no [data-blok-interface] element');
  }

  const popover = document.createElement('div');
  const sample = document.createElement('div');

  popover.setAttribute('data-blok-popover', '');
  document.body.append(popover, sample);

  const normalized = new Map<string, string>();

  /** Runs a value through the property it is meant for, so `#fff` and `rgb(255, 255, 255)` read the same. */
  const normalize = (value: string, shape: string): string => {
    const key = `${shape}\u0000${value}`;
    const cached = normalized.get(key);

    if (cached !== undefined) {
      return cached;
    }

    const gradient = shape.includes('gradient') ? 'background-image' : 'box-shadow';
    const property = /^(#|rgb|hsl)/.test(shape) ? 'color' : gradient;

    sample.style.removeProperty(property);
    sample.style.setProperty(property, value);
    const result = sample.style.getPropertyValue(property) === ''
      ? value.replace(/\s+/g, ' ').toLowerCase()
      : getComputedStyle(sample).getPropertyValue(property);

    normalized.set(key, result);

    return result;
  };

  const NUMBER = /-?\d*\.?\d+(?:e-?\d+)?/g;

  /** Same text, and every number within one 8-bit alpha step. */
  const same = (a: string, b: string): boolean => {
    const numbersA = a.match(NUMBER) ?? [];
    const numbersB = b.match(NUMBER) ?? [];

    return a.replace(NUMBER, '#') === b.replace(NUMBER, '#') &&
      numbersA.length === numbersB.length &&
      numbersA.every((number, index) => Math.abs(Number(number) - Number(numbersB[index])) <= 1 / 255 + 1e-9);
  };

  const check = (element: Element): string[] => {
    const style = getComputedStyle(element);

    return expected.flatMap(([name, want]) => {
      const got = style.getPropertyValue(name).trim();

      if (want === null) {
        return got === '' ? [] : [`${name}: want unset, got ${got}`];
      }

      return got !== '' && same(normalize(got, want), normalize(want, want)) ? [] : [`${name}: want ${want}, got ${got === '' ? 'unset' : got}`];
    });
  };

  const hostStyle = getComputedStyle(host);
  const repointedMismatches = repointed.flatMap(([token, target]) => {
    const got = hostStyle.getPropertyValue(token).trim();
    const want = hostStyle.getPropertyValue(target).trim();

    return want !== '' && got !== '' && same(normalize(got, want), normalize(want, want)) ? [] : [`${token} -> ${target}: want ${want === '' ? 'unset' : want}, got ${got === '' ? 'unset' : got}`];
  });

  const result = {
    checked: expected.length,
    repointedChecked: repointed.length,
    media: {
      dark: matchMedia('(prefers-color-scheme: dark)').matches,
      more: matchMedia('(prefers-contrast: more)').matches,
    },
    attributes: { theme: root.getAttribute('data-blok-theme'), contrast: root.getAttribute('data-blok-contrast') },
    host: check(host),
    popover: check(popover),
    repointed: repointedMismatches,
  };

  popover.remove();
  sample.remove();

  return result;
}, probe);

const THEMES: Theme[] = ['light', 'dark', null];
const CONTRASTS: Contrast[] = ['high', 'normal', null];

test.beforeAll(ensureBlokBundleBuilt);

for (const scheme of ['light', 'dark'] as const) {
  for (const contrastMedia of ['no-preference', 'more'] as const) {
    test.describe(`color tokens, OS ${scheme} with contrast ${contrastMedia}`, () => {
      test.use({ colorScheme: scheme, contrast: contrastMedia });

      test('every token has its manifest value under each theme and contrast switch', async ({ page }) => {
        await boot(page);

        for (const theme of THEMES) {
          for (const contrast of CONTRASTS) {
            const dark = theme === 'dark' || (theme === null && scheme === 'dark');
            const high = contrast === 'high' || (contrast === null && contrastMedia === 'more');
            const state = `theme=${theme ?? 'auto'} contrast=${contrast ?? 'auto'} -> ${dark ? 'dark' : 'light'}${high ? ' high' : ''}`;
            const result = await readState(page, { expected: expectedFor(dark, high), repointed: repointedFor(theme, scheme), theme, contrast });

            expect.soft(result.attributes, state).toEqual({ theme, contrast });
            expect.soft(result.media, state).toEqual({ dark: scheme === 'dark', more: contrastMedia === 'more' });
            expect.soft(result.host, `${state}, editor`).toEqual([]);
            expect.soft(result.popover, `${state}, popover`).toEqual([]);
            expect.soft(result.repointed, `${state}, re-pointed Blok tokens`).toEqual([]);
            expect.soft(result.checked, state).toBe(MANIFEST.length + 2);
            // Old Blok tokens are removed, not aliased to a manifest token.
            expect.soft(result.repointedChecked, state).toBe(0);
          }
        }
      });
    });
  }
}
