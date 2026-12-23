import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Embed, type EmbedData } from '../../../../src/tools/link/embed';
import { embedPreviewSvg } from '../../../../src/components/utils/media-preview-art';
import type { API, BlockToolConstructorOptions, PatternPasteEvent } from '../../../../types';

const createMockAPI = (
  blocksDelete?: (id: string) => void,
  allowGenericEmbed = false,
  allowedEmbedOrigins?: string[]
): API =>
  ({
    i18n: { t: (key: string) => key, has: () => false, getLocale: () => 'en' },
    blocks: { delete: blocksDelete ?? ((): void => undefined) },
    toolbar: { close: vi.fn() },
    // These tests are about which URLs frame; the click-to-load gate has its own tests.
    config: { linkPaste: { allowGenericEmbed, allowedEmbedOrigins, genericEmbedClickToLoad: false } },
  }) as unknown as API;

const createOptions = (
  data: Partial<EmbedData> = {},
  overrides: {
    readOnly?: boolean;
    dispatchChange?: () => void;
    blocksDelete?: (id: string) => void;
    blockId?: string;
    allowGenericEmbed?: boolean;
    allowedEmbedOrigins?: string[];
  } = {}
): BlockToolConstructorOptions<EmbedData> =>
  ({
    api: createMockAPI(overrides.blocksDelete, overrides.allowGenericEmbed ?? false, overrides.allowedEmbedOrigins),
    block: {
      id: overrides.blockId ?? 'embed-block',
      dispatchChange: overrides.dispatchChange ?? ((): void => undefined),
    } as never,
    config: {},
    readOnly: overrides.readOnly ?? false,
    data: data as EmbedData,
  }) as BlockToolConstructorOptions<EmbedData>;

const iframeData = (overrides: Partial<EmbedData> = {}): Partial<EmbedData> => ({
  service: 'youtube',
  source: 'https://youtu.be/dQw4w9WgXcQ',
  embed: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
  width: 580,
  height: 320,
  ...overrides,
});

function makeRect(width: number, left = 0): DOMRect {
  return {
    left,
    right: left + width,
    width,
    top: 0,
    bottom: 100,
    height: 100,
    x: left,
    y: 0,
    toJSON: () => ({}),
  };
}

const patternEvent = (key: string, url: string): PatternPasteEvent =>
  ({ type: 'pattern', detail: { key, data: url } }) as PatternPasteEvent;

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Embed tool', () => {
  it('registers per-service paste patterns including Russian providers', () => {
    const config = Embed.pasteConfig;

    expect(config).not.toBe(false);
    const patterns = config === false ? undefined : config.patterns;

    expect(patterns?.youtube).toBeInstanceOf(RegExp);
    expect(patterns?.vimeo).toBeInstanceOf(RegExp);
    expect(patterns?.rutube).toBeInstanceOf(RegExp);
    expect(patterns?.vkvideo).toBeInstanceOf(RegExp);
  });

  it('resolves a pasted YouTube URL into embed data', () => {
    const tool = new Embed(createOptions());

    tool.onPaste(patternEvent('youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'));

    expect(tool.save()).toMatchObject({
      service: 'youtube',
      source: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      embed: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
    });
  });

  it('resolves a pasted VKVideo URL into embed data', () => {
    const tool = new Embed(createOptions());

    tool.onPaste(patternEvent('vkvideo', 'https://vk.com/video-12345_67890'));

    expect(tool.save()).toMatchObject({
      service: 'vkvideo',
      embed: 'https://vk.com/video_ext.php?oid=-12345&id=67890',
    });
  });

  it('renders a sandboxed iframe pointing at the resolved embed URL', () => {
    const tool = new Embed(
      createOptions({
        service: 'youtube',
        source: 'https://youtu.be/dQw4w9WgXcQ',
        embed: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
      })
    );

    const root = tool.render();
    const iframe = root.querySelector('iframe');

    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute('src')).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ');
    expect(iframe?.getAttribute('sandbox')).toContain('allow-scripts');
  });

  /**
   * A popup opened from a sandboxed frame inherits the frame's sandbox flags
   * unless `allow-popups-to-escape-sandbox` is granted, and providers refuse to
   * serve their own pages into a sandboxed top-level document
   * (YouTube's watch page answers ERR_BLOCKED_BY_RESPONSE). Without the flag,
   * the player's "Watch on YouTube" button opens a browser error page.
   */
  it('lets provider popups escape the sandbox so "Watch on YouTube" opens the real page', () => {
    const tool = new Embed(
      createOptions({
        service: 'youtube',
        source: 'https://youtu.be/dQw4w9WgXcQ',
        embed: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
      })
    );

    const iframe = tool.render().querySelector('iframe');

    expect(iframe?.getAttribute('sandbox')).toContain('allow-popups-to-escape-sandbox');
  });

  it('resolves a pasted Twitter/X URL as a script embed', () => {
    const tool = new Embed(createOptions());

    tool.onPaste(patternEvent('twitter', 'https://x.com/user/status/1234567890'));

    expect(tool.save()).toMatchObject({ service: 'twitter', kind: 'script' });
  });

  it('renders a widget script (not an iframe) for a script-kind embed like Telegram', () => {
    const tool = new Embed(
      createOptions({
        service: 'telegram',
        source: 'https://t.me/durov/123',
        embed: 'https://t.me/durov/123',
        kind: 'script',
      })
    );

    const root = tool.render();

    expect(root.querySelector('iframe')).toBeNull();
    const script = root.querySelector('script');

    expect(script).not.toBeNull();
    expect(script?.getAttribute('src')).toContain('telegram');
    expect(script?.getAttribute('data-telegram-post')).toBe('durov/123');
  });

  it('renders a blockquote + widgets.js script for a Twitter/X embed', () => {
    const tool = new Embed(
      createOptions({
        service: 'twitter',
        source: 'https://x.com/user/status/1234567890',
        embed: 'https://twitter.com/i/status/1234567890',
        kind: 'script',
      })
    );

    const root = tool.render();
    const script = root.querySelector('script');

    expect(root.querySelector('iframe')).toBeNull();
    expect(root.querySelector('blockquote')).not.toBeNull();
    expect(root.querySelector('blockquote a')?.getAttribute('aria-label')).toBe('https://x.com/user/status/1234567890');
    expect(script?.getAttribute('src')).toContain('twitter.com');
  });

  it('resolves a pasted Threads URL as a script embed', () => {
    const tool = new Embed(createOptions());

    tool.onPaste(patternEvent('threads', 'https://www.threads.com/@zuck/post/C8z2Qq0Rk1x'));

    expect(tool.save()).toMatchObject({
      service: 'threads',
      kind: 'script',
      embed: 'https://www.threads.com/@zuck/post/C8z2Qq0Rk1x',
    });
  });

  it('renders the official text-post blockquote + embed.js script for a Threads embed', () => {
    const tool = new Embed(
      createOptions({
        service: 'threads',
        source: 'https://www.threads.net/@zuck/post/C8z2Qq0Rk1x',
        embed: 'https://www.threads.com/@zuck/post/C8z2Qq0Rk1x',
        kind: 'script',
      })
    );

    const root = tool.render();
    const blockquote = root.querySelector('blockquote');
    const script = root.querySelector('script');

    expect(root.querySelector('iframe')).toBeNull();
    expect(blockquote?.className).toBe('text-post-media');
    expect(blockquote?.getAttribute('data-text-post-permalink')).toBe('https://www.threads.com/@zuck/post/C8z2Qq0Rk1x');
    expect(blockquote?.getAttribute('data-text-post-version')).toBe('0');
    expect(blockquote?.querySelector('a')?.getAttribute('href')).toBe('https://www.threads.com/@zuck/post/C8z2Qq0Rk1x');
    expect(blockquote?.querySelector('a')?.getAttribute('aria-label')).toBe('https://www.threads.com/@zuck/post/C8z2Qq0Rk1x');
    expect(script?.getAttribute('src')).toBe('https://www.threads.com/embed.js');
  });

  it('keeps the embed-script testid container for a Threads embed', () => {
    const tool = new Embed(
      createOptions({
        service: 'threads',
        source: 'https://www.threads.com/@zuck/post/C8z2Qq0Rk1x',
        embed: 'https://www.threads.com/@zuck/post/C8z2Qq0Rk1x',
        kind: 'script',
      })
    );

    const root = tool.render();

    expect(root.querySelector('[data-blok-testid="embed-script"]')).not.toBeNull();
    expect(root.querySelector('blockquote.twitter-tweet')).toBeNull();
  });

  it('validates only when source is present and embed is a safe https URL', () => {
    const tool = new Embed(createOptions());

    expect(
      tool.validate({
        service: 'youtube',
        source: 'https://youtu.be/dQw4w9WgXcQ',
        embed: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
      })
    ).toBe(true);
    expect(tool.validate({ service: 'youtube', source: '', embed: '' })).toBe(false);
  });
});

describe('Embed tool — generic embed', () => {
  it('frames an unmatched http URL when generic embeds are allowed', () => {
    const tool = new Embed(createOptions({}, { allowGenericEmbed: true }));

    tool.onPaste(patternEvent('embed', 'https://example.com/page'));

    expect(tool.save()).toMatchObject({
      service: '',
      source: 'https://example.com/page',
      embed: 'https://example.com/page',
      kind: 'iframe',
    });
  });

  it('does not frame an unmatched URL when generic embeds are disabled', () => {
    const tool = new Embed(createOptions({}, { allowGenericEmbed: false }));

    tool.onPaste(patternEvent('embed', 'https://example.com/page'));

    expect(tool.save().embed).toBe('');
  });

  it('rejects a non-http URL even when generic embeds are allowed', () => {
    const tool = new Embed(createOptions({}, { allowGenericEmbed: true }));

    tool.onPaste(patternEvent('embed', 'javascript:alert(1)'));

    expect(tool.save().embed).toBe('');
  });

  it('renders the generic iframe with the sandbox attribute', () => {
    const tool = new Embed(createOptions({}, { allowGenericEmbed: true }));
    const el = tool.render();

    document.body.appendChild(el);
    tool.onPaste(patternEvent('embed', 'https://example.com/page'));

    const frame = el.querySelector<HTMLIFrameElement>('[data-blok-testid="embed-frame"]');

    expect(frame).not.toBeNull();
    expect(frame?.getAttribute('sandbox')).toBeTruthy();
  });

  it('still resolves a known provider regardless of the flag', () => {
    const tool = new Embed(createOptions({}, { allowGenericEmbed: false }));

    tool.onPaste(patternEvent('youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'));

    expect(tool.save().service).toBe('youtube');
  });
});

describe('Embed tool — link-card context menu', () => {
  it('marks only the generic link card as a block-menu surface', () => {
    const linkCard = new Embed(createOptions({
      service: '',
      source: 'https://example.com/page',
      embed: 'https://example.com/page',
    })).render();
    const provider = new Embed(createOptions(iframeData())).render();

    expect(linkCard.querySelector('[data-role="embed-link-card-anchor"]')?.hasAttribute('data-blok-block-context-menu')).toBe(true);
    expect(provider.querySelector('[data-blok-block-context-menu]')).toBeNull();
  });

  it('opens the original generic link in a new tab alongside copy URL', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const tool = new Embed(createOptions({
      service: '',
      source: 'https://example.com/page',
      embed: 'https://example.com/page',
    }));
    const settings = tool.renderSettings() as Array<{ name?: string; title?: string; onActivate?: () => void }>;
    const action = settings.find((item) => item.name === 'embed-open-original');

    expect(action?.title).toBe('tools.embed.openOriginal');
    expect(settings.map((item) => item.name)).toContain('embed-copy-url');
    action?.onActivate?.();
    expect(open).toHaveBeenCalledWith('https://example.com/page', '_blank', 'noopener,noreferrer');
  });

  it('does not add open original to a provider iframe or unsafe stored URL', () => {
    const provider = new Embed(createOptions(iframeData()));
    const unsafe = new Embed(createOptions({
      service: '',
      source: 'javascript:alert(1)',
      embed: '',
    }));
    const names = (tool: Embed): Array<string | undefined> =>
      (tool.renderSettings() as Array<{ name?: string }>).map((item) => item.name);

    expect(names(provider)).not.toContain('embed-open-original');
    expect(names(unsafe)).not.toContain('embed-open-original');
  });
});

describe('Embed tool — replace source', () => {
  const mount = (tool: Embed): HTMLElement => {
    const el = tool.render();

    document.body.appendChild(el);

    return el;
  };

  // Replace now lives in the shared block-tunes popover (renderSettings), so the
  // tool no longer ships its own menu item — drive it through renderSettings().
  const openReplace = (tool: Embed): void => {
    const settings = tool.renderSettings();
    const items = (Array.isArray(settings) ? settings : [settings]) as Array<{
      name?: string;
      onActivate?: (...args: unknown[]) => void;
    }>;
    const replace = items.find((item) => item.name === 'embed-replace');

    replace?.onActivate?.(replace, new MouseEvent('click'));
  };

  it('clears the embed and shows a URL input when replace is invoked', () => {
    const tool = new Embed(createOptions(iframeData()));
    const root = mount(tool);

    openReplace(tool);

    expect(root.querySelector('[data-blok-testid="embed-frame"]')).toBeNull();
    expect(root.querySelector<HTMLInputElement>('[data-role="embed-url-input"]')).not.toBeNull();
    expect(tool.save().embed).toBe('');
  });

  it('re-resolves a provider URL submitted in the empty input', () => {
    const tool = new Embed(createOptions(iframeData()));
    const root = mount(tool);

    openReplace(tool);
    const input = root.querySelector<HTMLInputElement>('[data-role="embed-url-input"]');

    if (input) {
      input.value = 'https://vimeo.com/123';
    }
    root.querySelector<HTMLFormElement>('[data-role="embed-url-form"]')
      ?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));

    expect(tool.save()).toMatchObject({ service: 'vimeo' });
  });

  it('keeps the input and shows a message for an unsupported URL', () => {
    const tool = new Embed(createOptions(iframeData(), { allowGenericEmbed: false }));
    const root = mount(tool);

    openReplace(tool);
    const input = root.querySelector<HTMLInputElement>('[data-role="embed-url-input"]');

    if (input) {
      input.value = 'https://example.com/page';
    }
    root.querySelector<HTMLFormElement>('[data-role="embed-url-form"]')
      ?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));

    expect(tool.save().embed).toBe('');
    expect(root.querySelector('[data-role="embed-url-error"]')).not.toBeNull();
  });

  it('gives the URL input an accessible name and announces errors', () => {
    const tool = new Embed(createOptions(iframeData(), { allowGenericEmbed: false }));
    const root = mount(tool);

    openReplace(tool);
    const input = root.querySelector<HTMLInputElement>('[data-role="embed-url-input"]');

    expect(input?.getAttribute('aria-label')).toBeTruthy();

    if (input) {
      input.value = 'https://example.com/page';
    }
    root.querySelector<HTMLFormElement>('[data-role="embed-url-form"]')
      ?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));

    expect(root.querySelector('[data-role="embed-url-error"]')?.getAttribute('role')).toBe('alert');
  });

  it('marks the URL input aria-invalid and links the error on a rejected submit', () => {
    const tool = new Embed(createOptions(iframeData(), { allowGenericEmbed: false }));
    const root = mount(tool);

    openReplace(tool);
    const input = root.querySelector<HTMLInputElement>('[data-role="embed-url-input"]');

    if (input) {
      input.value = 'https://example.com/page';
    }
    root.querySelector<HTMLFormElement>('[data-role="embed-url-form"]')
      ?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));

    const error = root.querySelector<HTMLElement>('[data-role="embed-url-error"]');

    expect(error?.id).toBeTruthy();
    expect(input?.getAttribute('aria-invalid')).toBe('true');
    expect(input?.getAttribute('aria-describedby')).toContain(error?.id ?? '');
  });

  it('clears the aria-invalid state once the user edits the URL', () => {
    const tool = new Embed(createOptions(iframeData(), { allowGenericEmbed: false }));
    const root = mount(tool);

    openReplace(tool);
    const input = root.querySelector<HTMLInputElement>('[data-role="embed-url-input"]');

    if (input) {
      input.value = 'https://example.com/page';
    }
    root.querySelector<HTMLFormElement>('[data-role="embed-url-form"]')
      ?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    expect(input?.getAttribute('aria-invalid')).toBe('true');

    if (input) {
      input.value = 'https://vimeo.com/123';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    expect(input?.hasAttribute('aria-invalid')).toBe(false);
  });

  it('removes the visible error message once the user edits the URL', () => {
    const tool = new Embed(createOptions(iframeData(), { allowGenericEmbed: false }));
    const root = mount(tool);

    openReplace(tool);
    const input = root.querySelector<HTMLInputElement>('[data-role="embed-url-input"]');

    if (input) {
      input.value = 'https://example.com/page';
    }
    root.querySelector<HTMLFormElement>('[data-role="embed-url-form"]')
      ?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    expect(root.querySelector('[data-role="embed-url-error"]')).not.toBeNull();
    expect(input?.getAttribute('aria-invalid')).toBe('true');

    if (input) {
      input.value = 'https://vimeo.com/123';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    // The a11y state and the visible alert must clear together — otherwise the
    // accessibility tree says "valid" while the on-screen error text persists.
    expect(input?.hasAttribute('aria-invalid')).toBe(false);
    expect(root.querySelector('[data-role="embed-url-error"]')).toBeNull();
  });
});

describe('Embed tool — empty state', () => {
  const mount = (tool: Embed): HTMLElement => {
    const el = tool.render();

    document.body.appendChild(el);

    return el;
  };

  it('flags the URL bar valid once the field holds a link', () => {
    const tool = new Embed(createOptions({}));
    const root = mount(tool);
    const bar = root.querySelector<HTMLElement>('[data-role="embed-url-bar"]');
    const input = root.querySelector<HTMLInputElement>('[data-role="embed-url-input"]');

    expect(bar?.getAttribute('data-valid')).toBe('false');

    if (input) {
      input.value = 'https://vimeo.com/123';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    expect(bar?.getAttribute('data-valid')).toBe('true');

    if (input) {
      input.value = '   ';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    expect(bar?.getAttribute('data-valid')).toBe('false');
  });

  const type = (root: HTMLElement, value: string, inputType = 'insertText'): void => {
    const input = root.querySelector<HTMLInputElement>('[data-role="embed-url-input"]');

    if (!input) {
      throw new Error('no URL input');
    }
    input.value = value;
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType }));
  };

  const windowOf = (root: HTMLElement): HTMLElement | null =>
    root.querySelector<HTMLElement>('[data-role="embed-window"]');

  const readbackOf = (root: HTMLElement): HTMLElement | null =>
    root.querySelector<HTMLElement>('[data-role="embed-readback"]');

  const nameOf = (root: HTMLElement): string | null | undefined =>
    root.querySelector('[data-role="embed-readback-name"]')?.textContent;

  it('shows an idle window and no read-back before anything is typed', () => {
    const root = mount(new Embed(createOptions({})));

    expect(windowOf(root)?.getAttribute('data-kind')).toBe('idle');
    expect(windowOf(root)?.getAttribute('aria-hidden')).toBe('true');
    expect(readbackOf(root)?.hidden).toBe(true);
  });

  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'video', 'YouTube'],
    ['youtube.com/watch?v=dQw4w9WgXcQ', 'video', 'YouTube'],
    ['https://docs.google.com/spreadsheets/d/abc123/edit', 'table', 'Google Sheets'],
    ['https://www.figma.com/design/abc123/Board', 'design', 'Figma'],
  ])('morphs the window to the provider type for %s', (url, kind, title) => {
    const root = mount(new Embed(createOptions({})));

    type(root, url);

    expect(windowOf(root)?.getAttribute('data-kind')).toBe(kind);
    expect(readbackOf(root)?.hidden).toBe(false);
    expect(nameOf(root)).toBe(title);
  });

  it('swaps the bar icon away from the link glyph for a known provider', () => {
    const root = mount(new Embed(createOptions({})));
    const icon = root.querySelector<HTMLElement>('.blok-embed-empty__bar-icon');
    const idle = icon?.innerHTML;

    type(root, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    expect(icon?.innerHTML).not.toBe(idle);

    type(root, '');

    expect(icon?.innerHTML).toBe(idle);
  });

  it('keeps the window idle for an unknown link when generic embeds are off', () => {
    const root = mount(new Embed(createOptions({})));

    type(root, 'https://example.com/page');

    expect(windowOf(root)?.getAttribute('data-kind')).toBe('idle');
    expect(readbackOf(root)?.hidden).toBe(true);
  });

  it('shows a generic window with the host for an unknown https link when generic embeds are on', () => {
    const root = mount(new Embed(createOptions({}, { allowGenericEmbed: true })));

    type(root, 'https://dashboards.example.com/page?x=1');

    expect(windowOf(root)?.getAttribute('data-kind')).toBe('generic');
    expect(nameOf(root)).toBe('dashboards.example.com');
  });

  it('keeps the window idle for an http link that submit would reject', () => {
    const root = mount(new Embed(createOptions({}, { allowGenericEmbed: true })));

    type(root, 'http://example.com/page');

    expect(windowOf(root)?.getAttribute('data-kind')).toBe('idle');
  });

  it('returns to idle once the field is cleared', () => {
    const root = mount(new Embed(createOptions({})));

    type(root, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    type(root, '');

    expect(windowOf(root)?.getAttribute('data-kind')).toBe('idle');
    expect(readbackOf(root)?.hidden).toBe(true);
  });

  it('plays the catch animation when a known link is pasted', () => {
    const root = mount(new Embed(createOptions({})));

    type(root, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'insertFromPaste');

    expect(windowOf(root)?.getAttribute('data-anim')).toBe('caught');
  });

  it('does not play the catch animation when pasted text is not embeddable', () => {
    const root = mount(new Embed(createOptions({})));

    type(root, 'hello world', 'insertFromPaste');

    expect(windowOf(root)?.hasAttribute('data-anim')).toBe(false);
  });

  it('shakes the window when a submit is rejected', () => {
    const root = mount(new Embed(createOptions({})));
    const form = root.querySelector<HTMLFormElement>('[data-role="embed-url-form"]');

    type(root, 'https://example.com/page');
    form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(windowOf(root)?.getAttribute('data-anim')).toBe('rejected');
  });

  it('clears the animation only when the window itself finishes animating', () => {
    const root = mount(new Embed(createOptions({})));
    const win = windowOf(root);

    type(root, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'insertFromPaste');
    win?.firstElementChild?.dispatchEvent(new Event('animationend', { bubbles: true }));

    expect(win?.getAttribute('data-anim')).toBe('caught');

    win?.dispatchEvent(new Event('animationend', { bubbles: true }));

    expect(win?.hasAttribute('data-anim')).toBe(false);
  });

  it('keeps the read-back out of live regions so typing is not announced', () => {
    const root = mount(new Embed(createOptions({})));

    expect(readbackOf(root)?.closest('[aria-live]')).toBeNull();
  });

  it('draws no window in read-only mode', () => {
    const root = mount(new Embed(createOptions({}, { readOnly: true })));

    expect(windowOf(root)).toBeNull();
  });

  const stagesOf = (root: HTMLElement): HTMLElement[] =>
    Array.from(windowOf(root)?.querySelectorAll<HTMLElement>('.blok-media-preview') ?? []);

  const brandOf = (root: HTMLElement): HTMLElement | null =>
    windowOf(root)?.querySelector<HTMLElement>('[data-role="embed-brand"]') ?? null;

  const deckOf = (root: HTMLElement): HTMLElement | null =>
    windowOf(root)?.querySelector<HTMLElement>('[data-role="embed-deck"]') ?? null;

  it('draws the idle window as a deck of five embed drawings', () => {
    const root = mount(new Embed(createOptions({})));
    const cards = Array.from(deckOf(root)?.children ?? []);

    expect(cards.map((card) => card.getAttribute('data-kind'))).toEqual(['video', 'social', 'design', 'audio', 'table']);
    for (const card of cards) {
      expect(card.querySelector('.blok-media-preview svg')).not.toBeNull();
    }
  });

  it('takes the deck away when a provider is typed, and deals it again once the field is cleared', () => {
    const root = mount(new Embed(createOptions({})));

    type(root, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    expect(deckOf(root)).toBeNull();
    expect(stagesOf(root)).toHaveLength(1);

    type(root, '');

    expect(deckOf(root)?.children).toHaveLength(5);
    expect(stagesOf(root)).toHaveLength(5);
  });

  it('replaces the drawing with the scene of the typed provider', () => {
    const root = mount(new Embed(createOptions({})));

    type(root, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    expect(stagesOf(root)).toHaveLength(1);
    expect(stagesOf(root)[0]?.querySelector('.blok-media-preview__knob')).not.toBeNull();
  });

  it('lands the provider logo on the window, outside the drawing', () => {
    const root = mount(new Embed(createOptions({})));

    type(root, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    expect(brandOf(root)).not.toBeNull();
    expect(brandOf(root)?.getAttribute('aria-hidden')).toBe('true');
    expect(brandOf(root)?.closest('.blok-media-preview')).toBeNull();
  });

  it('keeps the badge on the drawing when the provider changes, and swaps only its logo', () => {
    const root = mount(new Embed(createOptions({})));

    type(root, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    const badge = brandOf(root);
    const youtubeLogo = badge?.innerHTML;

    type(root, 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC');

    expect(brandOf(root)).toBe(badge);
    expect(brandOf(root)?.querySelectorAll('[data-role="embed-brand-mark"]')).toHaveLength(1);
    expect(brandOf(root)?.querySelector('[data-role="embed-brand-mark"]')?.innerHTML).not.toBe(youtubeLogo);
  });

  it('takes the logo away when the link stops naming a branded service', () => {
    const root = mount(new Embed(createOptions({}, { allowGenericEmbed: true })));

    type(root, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    type(root, 'https://dashboards.example.com/page');

    expect(brandOf(root)).toBeNull();

    type(root, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    type(root, '');

    expect(brandOf(root)).toBeNull();
  });

  it('colours the typed link like an address bar', () => {
    const root = mount(new Embed(createOptions({})));

    type(root, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    const bar = root.querySelector('[data-role="embed-url-bar"]');

    expect(bar?.querySelector('.blok-media-empty__url-host')?.textContent).toBe('youtube.com');
    expect(root.querySelector('[data-role="embed-url-input"]')?.classList.contains('blok-media-empty__embed-input--mirrored')).toBe(true);
  });

  describe('scene morph', () => {
    const animate = vi.fn(() => ({ cancel: vi.fn(), finished: Promise.resolve() }));
    const identity = {
      a: 1, b: 0, c: 0, d: 1, e: 0, f: 0,
      inverse: () => identity,
      multiply: () => identity,
    };
    // Tag names of every element in the window's drawing(s), in order.
    const shapesIn = (root: Element | null | undefined): string[] =>
      Array.from(root?.querySelectorAll('svg *') ?? []).map((el) => el.tagName);
    const freshScene = (kind: 'video'): string[] => {
      const holder = document.createElement('div');

      holder.innerHTML = embedPreviewSvg(kind);

      return shapesIn(holder);
    };
    const settle = async (): Promise<void> => {
      await Promise.resolve();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };

    beforeEach(() => {
      Object.defineProperty(SVGElement.prototype, 'getBBox', {
        configurable: true,
        value: () => ({ x: 0, y: 0, width: 10, height: 10 }),
      });
      Object.defineProperty(Element.prototype, 'animate', { configurable: true, value: animate });
      Object.defineProperty(SVGElement.prototype, 'getScreenCTM', { configurable: true, value: () => identity });
    });

    afterEach(() => {
      Reflect.deleteProperty(SVGElement.prototype, 'getBBox');
      Reflect.deleteProperty(SVGElement.prototype, 'getScreenCTM');
      Reflect.deleteProperty(Element.prototype, 'animate');
      Reflect.deleteProperty(window, 'matchMedia');
    });

    const prefersReducedMotion = (reduce: boolean): void => {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: (query: string) => ({ matches: reduce && query.includes('reduce'), media: query }),
      });
    };

    it('flies the new scene in from the old one', () => {
      prefersReducedMotion(false);
      const root = mount(new Embed(createOptions({})));

      type(root, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

      expect(animate).toHaveBeenCalled();
    });

    it('leaves only the new scene once the morph lands', async () => {
      prefersReducedMotion(false);
      const root = mount(new Embed(createOptions({})));

      type(root, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
      await settle();

      expect(stagesOf(root)).toHaveLength(1);
      expect(shapesIn(stagesOf(root)[0])).toEqual(freshScene('video'));
    });

    it('cleans up a morph cut short by the next link', () => {
      prefersReducedMotion(false);
      animate.mockImplementation(() => ({ cancel: vi.fn(), finished: new Promise(() => undefined) }));
      const root = mount(new Embed(createOptions({})));

      type(root, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
      type(root, 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC');

      const [, current] = stagesOf(root);

      expect(windowOf(root)?.getAttribute('data-kind')).toBe('audio');
      // Only the scene being left (video) and the scene arriving (audio): no trace of idle.
      expect(stagesOf(root)).toHaveLength(2);
      expect(current?.querySelectorAll('[class*="chip-float"]')).toHaveLength(0);
      animate.mockImplementation(() => ({ cancel: vi.fn(), finished: Promise.resolve() }));
    });

    it('swaps the scene without motion when the user prefers reduced motion', () => {
      prefersReducedMotion(true);
      const root = mount(new Embed(createOptions({})));

      type(root, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

      expect(animate).not.toHaveBeenCalled();
      expect(stagesOf(root)).toHaveLength(1);
    });
  });
});

describe('Embed sizing & resize', () => {
  const figureOf = (root: HTMLElement): HTMLElement | null =>
    root.querySelector('[data-role="embed-figure"]');

  it('stretches an iframe embed to full container width by default', () => {
    const tool = new Embed(createOptions(iframeData()));

    const figure = figureOf(tool.render());

    expect(figure).not.toBeNull();
    expect(figure?.style.width).toBe('100%');
  });

  it('renders the saved widthPercent on the figure', () => {
    const tool = new Embed(createOptions(iframeData({ widthPercent: 50 })));

    expect(figureOf(tool.render())?.style.width).toBe('50%');
  });

  it('caps the figure at the provider natural width for fixed-content services (tiktok)', () => {
    const tool = new Embed(
      createOptions({
        service: 'tiktok',
        source: 'https://www.tiktok.com/@user/video/7469789434322455863',
        embed: 'https://www.tiktok.com/embed/v2/7469789434322455863',
        width: 325,
        height: 580,
      })
    );

    const figure = figureOf(tool.render());

    expect(figure?.style.maxWidth).toBe('325px');
  });

  it('keeps fluid max-width for services whose content scales with the iframe', () => {
    const tool = new Embed(createOptions(iframeData()));

    expect(figureOf(tool.render())?.style.maxWidth).toBe('100%');
  });

  it('keeps the provider aspect ratio on the iframe box', () => {
    const tool = new Embed(createOptions(iframeData({ width: 580, height: 320 })));

    const box = tool.render().querySelector<HTMLElement>('[data-role="embed-aspect"]');

    expect(box?.style.aspectRatio).toBe('580 / 320');
  });

  it('adds left and right resize handles for an iframe embed', () => {
    const tool = new Embed(createOptions(iframeData()));
    const root = tool.render();

    const handles = root.querySelectorAll('[data-role="resize-handle"]');

    expect(handles.length).toBe(2);
    expect(root.querySelector('[data-role="resize-handle"][data-edge="left"]')).not.toBeNull();
    expect(root.querySelector('[data-role="resize-handle"][data-edge="right"]')).not.toBeNull();
  });

  it('omits resize handles in read-only mode', () => {
    const tool = new Embed(createOptions(iframeData(), { readOnly: true }));

    expect(tool.render().querySelectorAll('[data-role="resize-handle"]').length).toBe(0);
  });

  it('does not add resize handles to a script embed', () => {
    const tool = new Embed(
      createOptions({
        service: 'telegram',
        source: 'https://t.me/durov/123',
        embed: 'https://t.me/durov/123',
        kind: 'script',
      })
    );

    expect(tool.render().querySelectorAll('[data-role="resize-handle"]').length).toBe(0);
  });

  it('persists a new width and notifies the block when a handle is dragged', () => {
    const dispatchChange = vi.fn();
    const tool = new Embed(createOptions(iframeData(), { dispatchChange }));
    const root = tool.render();
    const figure = figureOf(root);

    if (!figure) {
      throw new Error('figure missing');
    }

    Object.defineProperty(root, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });

    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');

    if (!handle) {
      throw new Error('handle missing');
    }
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    // Center-anchored right handle: a -200px pointer move shrinks width by 2×, then snaps to 608px.
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 800, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 800, bubbles: true }));

    expect(figure.style.width).toBe('60.8%');
    expect(dispatchChange).toHaveBeenCalled();
    expect(tool.save().widthPercent).toBe(60.8);
  });

  /** The figure width after a centred right-handle drag of `travel` px in a 704px column. */
  const widthAfter = (data: Partial<EmbedData>, travel: number, allowGenericEmbed = false): string => {
    const tool = new Embed(createOptions(data, { allowGenericEmbed }));
    const root = tool.render();
    const figure = figureOf(root);
    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');

    if (!figure || !handle) {
      throw new Error('figure or handle missing');
    }

    Object.defineProperty(root, 'getBoundingClientRect', { value: () => makeRect(704, 0) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => makeRect(704, 0) });
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 1000 - travel, bubbles: true }));

    const width = figure.style.width;

    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 1000 - travel, bubbles: true }));

    return width;
  };

  it('leaves full width after 16px of travel on a generic embed, as Notion\'s', () => {
    const generic = { service: '', source: 'https://example.com/', embed: 'https://example.com/', kind: 'iframe' as const, width: 580, height: 320 };

    expect(widthAfter(generic, 15, true)).toBe('100%');
    // 656 of 704.
    expect(widthAfter(generic, 16, true)).toBe('93.18%');
  });

  it('leaves full width after 16px of travel on a YouTube embed too, as Notion\'s', () => {
    expect(widthAfter(iframeData(), 15)).toBe('100%');
    expect(widthAfter(iframeData(), 16)).toBe('93.18%');
  });

  it('snaps the width while the handle is still held, as Notion and image and video do', () => {
    const tool = new Embed(createOptions(iframeData()));
    const root = tool.render();
    const figure = figureOf(root);

    if (!figure) {
      throw new Error('figure missing');
    }

    Object.defineProperty(root, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });

    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');

    if (!handle) {
      throw new Error('handle missing');
    }
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    // -200px doubles to 600 free; Notion's 48px step makes it 608 before the release.
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 800, bubbles: true }));

    expect(figure.style.width).toBe('60.8%');
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 800, bubbles: true }));
  });

  it('stops a video embed at Notion\'s video floor, an 80px player', () => {
    const dispatchChange = vi.fn();
    const tool = new Embed(createOptions(iframeData(), { dispatchChange }));
    const root = tool.render();
    const figure = figureOf(root);

    if (!figure) {
      throw new Error('figure missing');
    }

    Object.defineProperty(root, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });

    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');

    if (!handle) {
      throw new Error('handle missing');
    }
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 0, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 0, bubbles: true }));

    expect(tool.save().widthPercent).toBe(8);
  });

  it('flags the figure as resize-blocked while pinned at the per-service minimum, clears on commit', () => {
    const tool = new Embed(createOptions(iframeData()));
    const root = tool.render();
    const figure = figureOf(root);

    if (!figure) {
      throw new Error('figure missing');
    }

    Object.defineProperty(root, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });

    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');

    if (!handle) {
      throw new Error('handle missing');
    }
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    // Yank past the wall: pinned at the floor.
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 0, bubbles: true }));
    expect(figure.getAttribute('data-resize-blocked')).toBe('true');
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 0, bubbles: true }));
    expect(figure.getAttribute('data-resize-blocked')).not.toBe('true');
  });
});

describe('Embed vertical resize (generic site embeds)', () => {
  const genericData = (): Partial<EmbedData> => ({
    service: '',
    source: 'https://example.com/',
    embed: 'https://example.com/',
    kind: 'iframe',
    width: 580,
    height: 320,
  });

  const render = (dispatchChange = vi.fn()): { tool: Embed; root: HTMLElement; aspect: HTMLElement; handle: HTMLElement } => {
    const tool = new Embed(createOptions(genericData(), { allowGenericEmbed: true, dispatchChange }));
    const root = tool.render();
    const aspect = root.querySelector<HTMLElement>('[data-role="embed-aspect"]');
    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="bottom"]');

    if (!aspect || !handle) {
      throw new Error('aspect box or bottom handle missing');
    }

    return { tool, root, aspect, handle };
  };

  it('gives a generic embed a bottom handle and two corner handles', () => {
    const { root } = render();

    expect(root.querySelectorAll('[data-role="resize-handle"]')).toHaveLength(5);
    expect(root.querySelector('[data-edge="corner"][data-corner="left"]')).not.toBeNull();
    expect(root.querySelector('[data-edge="corner"][data-corner="right"]')).not.toBeNull();
  });

  it('stops a generic embed at Notion\'s 246px block box, shown as 224px', () => {
    const { tool, root } = render();
    const figure = root.querySelector<HTMLElement>('[data-role="embed-figure"]');
    const side = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    if (!figure || !side) throw new Error('figure or side handle missing');
    Object.defineProperty(root, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });
    side.setPointerCapture = (): void => undefined;
    side.releasePointerCapture = (): void => undefined;

    side.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    side.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 0, bubbles: true }));
    side.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 0, bubbles: true }));

    expect(tool.save().widthPercent).toBe(22.4);
  });

  it('keeps the shown height while a side handle changes the width, as Notion', () => {
    const { tool, root, aspect } = render();
    const figure = root.querySelector<HTMLElement>('[data-role="embed-figure"]');
    const side = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    if (!figure || !side) throw new Error('figure or side handle missing');
    Object.defineProperty(root, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });
    // Shown 1000 x 100 at full width; the shown width follows the figure's percent.
    Object.defineProperty(aspect, 'getBoundingClientRect', {
      value: () => makeRect((parseFloat(figure.style.width) || 100) * 10),
    });
    side.setPointerCapture = (): void => undefined;
    side.releasePointerCapture = (): void => undefined;

    side.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    side.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 800, bubbles: true }));

    expect(aspect.style.height).toBe('100px');
    expect(aspect.style.aspectRatio).toBe('');

    side.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 800, bubbles: true }));

    // 100 px shown at 608 px wide is 95.39 at the saved 580 width.
    expect(tool.save().widthPercent).toBe(60.8);
    expect(tool.save().height).toBe(95.39);
    expect(tool.save().width).toBe(580);
    expect(aspect.style.height).toBe('');
    expect(aspect.style.aspectRatio).toBe('580 / 95.39');
  });

  it('puts the width and the shape back on Escape mid-drag, and saves nothing on release', () => {
    const { tool, root, aspect } = render();
    const figure = root.querySelector<HTMLElement>('[data-role="embed-figure"]');
    const side = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    if (!figure || !side) throw new Error('figure or side handle missing');
    Object.defineProperty(root, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });
    Object.defineProperty(aspect, 'getBoundingClientRect', {
      value: () => makeRect((parseFloat(figure.style.width) || 100) * 10),
    });
    side.setPointerCapture = (): void => undefined;
    side.releasePointerCapture = (): void => undefined;
    const width = figure.style.width;

    side.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    side.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 800, bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(figure.style.width).toBe(width);
    expect(aspect.style.height).toBe('');
    expect(aspect.style.aspectRatio).toBe('580 / 320');

    side.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 900, bubbles: true }));
    expect(tool.save().widthPercent).toBeUndefined();
    expect(tool.save().height).toBe(320);
  });

  it('puts the height back on Escape mid-drag of the bottom handle', () => {
    const dispatchChange = vi.fn();
    const { tool, aspect, handle } = render(dispatchChange);
    Object.defineProperty(aspect, 'getBoundingClientRect', { value: () => makeRect(580) });
    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientY: 500, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 600, bubbles: true }));
    expect(aspect.style.aspectRatio).not.toBe('580 / 320');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(aspect.style.aspectRatio).toBe('580 / 320');
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 650, bubbles: true }));
    expect(tool.save().height).toBe(320);
    expect(dispatchChange).not.toHaveBeenCalled();
  });

  it('leaves the shape alone when a side handle is pressed without a move', () => {
    const { tool, root, aspect } = render();
    const side = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    if (!side) throw new Error('side handle missing');
    side.setPointerCapture = (): void => undefined;
    side.releasePointerCapture = (): void => undefined;

    side.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 1000, bubbles: true }));
    side.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 1000, bubbles: true }));

    expect(tool.save().height).toBe(320);
    expect(aspect.style.height).toBe('');
    expect(aspect.style.aspectRatio).toBe('580 / 320');
  });

  it('resizes width and height together from a corner, as in Notion', () => {
    const { tool, root, aspect } = render();
    const figure = root.querySelector<HTMLElement>('[data-role="embed-figure"]');
    const corner = root.querySelector<HTMLElement>('[data-edge="corner"][data-corner="right"]');
    if (!figure || !corner) throw new Error('figure or corner missing');
    Object.defineProperty(root, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => makeRect(464, 268) });
    Object.defineProperty(aspect, 'getBoundingClientRect', { value: () => ({ ...makeRect(580), height: 320, bottom: 320 }) });
    corner.setPointerCapture = (): void => undefined;
    corner.releasePointerCapture = (): void => undefined;

    corner.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 732, clientY: 320, bubbles: true }));
    corner.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 780, clientY: 370, bubbles: true }));
    corner.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 780, clientY: 370, bubbles: true }));

    expect(tool.save().widthPercent).toBe(56);
    expect(tool.save().height).toBe(370);
  });

  it('closes the block toolbar when a handle is pressed, as Notion hides the gutter', () => {
    const options = createOptions(genericData(), { allowGenericEmbed: true });
    const root = new Embed(options).render();
    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="bottom"]');
    if (!handle) throw new Error('bottom handle missing');
    handle.setPointerCapture = (): void => undefined;

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientY: 0, bubbles: true }));

    expect(options.api.toolbar.close).toHaveBeenCalled();
  });

  it('keeps the shape tied to width while the bottom handle sets the height', () => {
    const dispatchChange = vi.fn();
    const { tool, aspect, handle } = render(dispatchChange);

    // Shown at twice its saved width: 1160 x 640.
    Object.defineProperty(aspect, 'getBoundingClientRect', {
      value: () => ({ ...makeRect(1160), height: 640, bottom: 640 }),
    });
    Object.assign(handle, {
      setPointerCapture: (): void => undefined,
      releasePointerCapture: (): void => undefined,
    });
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientY: 300, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 400, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 400, bubbles: true }));

    // 740 px shown at 1160 px wide is 370 at the saved 580 width.
    expect(tool.save().height).toBe(370);
    expect(aspect.style.aspectRatio).toBe('580 / 370');
    expect(aspect.style.height).toBe('');
    expect(dispatchChange).toHaveBeenCalled();
  });
});

describe('Embed vertical resize (Google document embeds)', () => {
  const googleData = (overrides: Partial<EmbedData> = {}): Partial<EmbedData> => ({
    service: 'googledocs',
    source: 'https://docs.google.com/document/d/1A2b3C4d5E6f7G8h9I0jKLMNOPqrstuv/edit',
    embed: 'https://docs.google.com/document/d/1A2b3C4d5E6f7G8h9I0jKLMNOPqrstuv/preview',
    width: 580,
    height: 480,
    ...overrides,
  });

  const aspectOf = (root: HTMLElement): HTMLElement | null =>
    root.querySelector('[data-role="embed-aspect"]');

  const bottomHandleOf = (root: HTMLElement): HTMLElement | null =>
    root.querySelector('[data-role="resize-handle"][data-edge="bottom"]');

  const dragVertically = (handle: HTMLElement, fromY: number, toY: number): void => {
    Object.assign(handle, {
      setPointerCapture: (): void => undefined,
      releasePointerCapture: (): void => undefined,
    });
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientY: fromY, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: toY, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: toY, bubbles: true }));
  };

  it('renders a fixed pixel height instead of an aspect-ratio box', () => {
    const tool = new Embed(createOptions(googleData()));

    const aspect = aspectOf(tool.render());

    expect(aspect?.style.height).toBe('480px');
    expect(aspect?.style.aspectRatio).toBe('');
  });

  it('renders the saved custom height', () => {
    const tool = new Embed(createOptions(googleData({ height: 720 })));

    expect(aspectOf(tool.render())?.style.height).toBe('720px');
  });

  it('adds a bottom handle and two corners alongside the side handles', () => {
    const tool = new Embed(createOptions(googleData()));
    const root = tool.render();

    expect(root.querySelectorAll('[data-role="resize-handle"]').length).toBe(5);
    expect(bottomHandleOf(root)).not.toBeNull();
  });

  it('keeps aspect-locked providers (youtube) without a bottom handle', () => {
    const tool = new Embed(createOptions(iframeData()));
    const root = tool.render();

    expect(bottomHandleOf(root)).toBeNull();
    expect(aspectOf(root)?.style.aspectRatio).toBe('580 / 320');
  });

  it('persists a new height and notifies the block when the bottom handle is dragged', () => {
    const dispatchChange = vi.fn();
    const tool = new Embed(createOptions(googleData(), { dispatchChange }));
    const root = tool.render();
    const handle = bottomHandleOf(root);

    if (!handle) {
      throw new Error('bottom handle missing');
    }

    dragVertically(handle, 300, 500);

    expect(aspectOf(root)?.style.height).toBe('680px');
    expect(dispatchChange).toHaveBeenCalled();
    expect(tool.save().height).toBe(680);
  });

  it('hides the handles during a side drag but keeps them during a corner drag, as Notion', () => {
    const tool = new Embed(createOptions(googleData()));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('[data-role="embed-figure"]');
    const side = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="right"]');
    const corner = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="corner"]');

    if (!figure || !side || !corner) {
      throw new Error('figure or handles missing');
    }

    for (const handle of [side, corner]) {
      handle.setPointerCapture = (): void => undefined;
      handle.releasePointerCapture = (): void => undefined;
    }

    side.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 500, bubbles: true }));
    side.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 400, bubbles: true }));
    expect(figure.hasAttribute('data-resize-fade')).toBe(true);
    // r9-notion item 6: a side drag eases each width step over 0.2s, from its first move.
    expect(figure.hasAttribute('data-resize-ease')).toBe(true);
    side.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 400, bubbles: true }));

    corner.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 2, clientX: 500, clientY: 500, bubbles: true }));
    corner.dispatchEvent(new PointerEvent('pointermove', { pointerId: 2, clientX: 400, clientY: 450, bubbles: true }));
    expect(figure.hasAttribute('data-resize-fade')).toBe(false);
    expect(figure.hasAttribute('data-resize-ease')).toBe(false);
    corner.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, clientX: 400, clientY: 450, bubbles: true }));
  });

  it('clamps a vertical drag at the floor and flags resize-blocked while pinned', () => {
    const tool = new Embed(createOptions(googleData()));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('[data-role="embed-figure"]');
    const handle = bottomHandleOf(root);

    if (!handle || !figure) {
      throw new Error('bottom handle or figure missing');
    }

    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientY: 1000, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 0, bubbles: true }));
    expect(figure.getAttribute('data-resize-blocked')).toBe('true');
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 0, bubbles: true }));

    expect(figure.getAttribute('data-resize-blocked')).not.toBe('true');
    expect(tool.save().height).toBe(96);
  });

  it('omits the bottom handle in read-only mode', () => {
    const tool = new Embed(createOptions(googleData(), { readOnly: true }));

    expect(bottomHandleOf(tool.render())).toBeNull();
  });

  it('restores the bottom handle when exiting read-only via setReadOnly', () => {
    const tool = new Embed(createOptions(googleData(), { readOnly: true }));
    const root = tool.render();

    tool.setReadOnly(false);

    expect(bottomHandleOf(root)).not.toBeNull();
    tool.setReadOnly(true);
    expect(bottomHandleOf(root)).toBeNull();
  });

  it('keeps exactly five handles after an alignment change', () => {
    const tool = new Embed(createOptions(googleData()));
    const root = tool.render();

    root.querySelector('[data-action="align-trigger"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    root.querySelector('[data-action="align-left"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(root.querySelectorAll('[data-role="resize-handle"]').length).toBe(5);
  });
});

describe('Embed block toolbar anchoring', () => {
  it('getToolbarAnchorElement() returns the embed figure so the block toolbar centers at the embed top, not on the caption', () => {
    const tool = new Embed(createOptions(iframeData({ captionVisible: true })));
    const root = tool.render();
    const figure = root.querySelector('[data-role="embed-figure"]');

    expect(figure).not.toBeNull();
    expect(tool.getToolbarAnchorElement()).toBe(figure);
  });

  it('getToolbarAnchorElement() returns undefined when there is no figure (empty / script states)', () => {
    const empty = new Embed(createOptions());

    empty.render();
    expect(empty.getToolbarAnchorElement()).toBeUndefined();

    const script = new Embed(
      createOptions({ service: 'telegram', source: 'https://t.me/d/1', embed: 'https://t.me/d/1', kind: 'script' })
    );

    script.render();
    expect(script.getToolbarAnchorElement()).toBeUndefined();
  });

  it('getContentOffset() returns the horizontal offset of the figure relative to the tool root so + / ⋮⋮ align with the embed left edge', () => {
    const tool = new Embed(createOptions(iframeData()));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('[data-role="embed-figure"]');

    if (!figure) {
      throw new Error('figure missing');
    }
    Object.defineProperty(root, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => makeRect(325, 120) });

    expect(tool.getContentOffset(figure)).toStrictEqual({ left: 120, right: 555 });
  });

  it('getContentOffset() reports a right-flush figure as a left inset only', () => {
    const tool = new Embed(createOptions(iframeData()));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('[data-role="embed-figure"]');

    if (!figure) {
      throw new Error('figure missing');
    }
    Object.defineProperty(root, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => makeRect(400, 600) });

    expect(tool.getContentOffset(figure)).toStrictEqual({ left: 600, right: 0 });
  });

  it('getContentOffset() returns undefined when the figure fills the content area', () => {
    const tool = new Embed(createOptions(iframeData()));
    const root = tool.render();
    const figure = root.querySelector<HTMLElement>('[data-role="embed-figure"]');

    if (!figure) {
      throw new Error('figure missing');
    }
    Object.defineProperty(root, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });
    Object.defineProperty(figure, 'getBoundingClientRect', { value: () => makeRect(1000, 0) });

    expect(tool.getContentOffset(figure)).toBeUndefined();
  });

  it('getContentOffset() returns undefined when there is no figure (empty state)', () => {
    const tool = new Embed(createOptions());

    tool.render();
    expect(tool.getContentOffset(document.createElement('div'))).toBeUndefined();
  });
});

describe('Embed toolbar integration', () => {
  const click = (el: Element | null): void => {
    el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  };

  it('renders the hover toolbar for an editable iframe embed', () => {
    const tool = new Embed(createOptions(iframeData()));

    expect(tool.render().querySelector('[data-role="embed-overlay"]')).not.toBeNull();
  });

  it('omits the toolbar in read-only mode', () => {
    const tool = new Embed(createOptions(iframeData(), { readOnly: true }));

    expect(tool.render().querySelector('[data-role="embed-overlay"]')).toBeNull();
  });

  it('omits the toolbar for a script embed', () => {
    const tool = new Embed(
      createOptions({ service: 'telegram', source: 'https://t.me/d/1', embed: 'https://t.me/d/1', kind: 'script' })
    );

    expect(tool.render().querySelector('[data-role="embed-overlay"]')).toBeNull();
  });

  it('toggles a caption field and persists captionVisible', () => {
    const dispatchChange = vi.fn();
    const tool = new Embed(createOptions(iframeData(), { dispatchChange }));
    const root = tool.render();

    expect(root.querySelector('[data-role="embed-caption"]')).toBeNull();

    click(root.querySelector('[data-action="caption-toggle"]'));

    expect(root.querySelector('[data-role="embed-caption"]')).not.toBeNull();
    expect(dispatchChange).toHaveBeenCalled();
    expect(tool.save().captionVisible).toBe(true);
  });

  it('hides the caption when toggled off even though it still has text', () => {
    const tool = new Embed(createOptions(iframeData({ caption: 'My clip', captionVisible: true })));
    const root = tool.render();

    expect(root.querySelector('[data-role="embed-caption"]')).not.toBeNull();

    click(root.querySelector('[data-action="caption-toggle"]'));

    // Toggling off must hide the caption; the text is kept in data for re-toggling.
    expect(root.querySelector('[data-role="embed-caption"]')).toBeNull();
    expect(tool.save().captionVisible).toBe(false);
    expect(tool.save().caption).toBe('My clip');
  });

  it('preserves the live iframe element across a caption toggle (no reload blink)', () => {
    const tool = new Embed(createOptions(iframeData()));
    const root = tool.render();
    const before = root.querySelector('iframe');

    click(root.querySelector('[data-action="caption-toggle"]'));
    const afterOn = root.querySelector('iframe');

    click(root.querySelector('[data-action="caption-toggle"]'));
    const afterOff = root.querySelector('iframe');

    expect(before).not.toBeNull();
    // Same node instance ⇒ the frame was never detached/recreated, so it never reloads.
    expect(afterOn).toBe(before);
    expect(afterOff).toBe(before);
  });

  it('keeps exactly two resize handles after a caption toggle', () => {
    const tool = new Embed(createOptions(iframeData()));
    const root = tool.render();

    click(root.querySelector('[data-action="caption-toggle"]'));
    click(root.querySelector('[data-action="caption-toggle"]'));

    expect(root.querySelectorAll('[data-role="resize-handle"]').length).toBe(2);
  });

  it('shows a caption with text when captionVisible is unset (legacy data)', () => {
    const tool = new Embed(createOptions(iframeData({ caption: 'Legacy' })));
    const root = tool.render();

    expect(root.querySelector('[data-role="embed-caption"]')?.textContent).toBe('Legacy');
  });

  it('saves edited caption text', () => {
    const tool = new Embed(createOptions(iframeData({ captionVisible: true })));
    const root = tool.render();
    const caption = root.querySelector<HTMLElement>('[data-role="embed-caption"]');

    if (!caption) {
      throw new Error('caption missing');
    }
    caption.textContent = 'My clip';
    caption.dispatchEvent(new FocusEvent('blur'));

    expect(tool.save().caption).toBe('My clip');
  });

  it('applies a chosen alignment to the figure and persists it', () => {
    const dispatchChange = vi.fn();
    const tool = new Embed(createOptions(iframeData(), { dispatchChange }));
    const root = tool.render();

    click(root.querySelector('[data-action="align-trigger"]'));
    click(root.querySelector('[data-action="align-right"]'));

    const figure = root.querySelector<HTMLElement>('[data-role="embed-figure"]');

    expect(figure?.style.marginLeft).toBe('auto');
    expect(figure?.style.marginRight).toBe('0px');
    expect(dispatchChange).toHaveBeenCalled();
    expect(tool.save().alignment).toBe('right');
  });

  it('preserves the live iframe element across an alignment change (no reload blink)', () => {
    const tool = new Embed(createOptions(iframeData()));
    const root = tool.render();
    const before = root.querySelector('iframe');

    click(root.querySelector('[data-action="align-trigger"]'));
    click(root.querySelector('[data-action="align-right"]'));

    const after = root.querySelector('iframe');

    expect(before).not.toBeNull();
    // Same node instance ⇒ the frame was never detached/recreated, so it never reloads.
    expect(after).toBe(before);
  });

  it('keeps exactly two resize handles after an alignment change', () => {
    const tool = new Embed(createOptions(iframeData()));
    const root = tool.render();

    click(root.querySelector('[data-action="align-trigger"]'));
    click(root.querySelector('[data-action="align-left"]'));

    expect(root.querySelectorAll('[data-role="resize-handle"]').length).toBe(2);
  });

  it('updates the overlay active alignment in place after a change', () => {
    const tool = new Embed(createOptions(iframeData()));
    const root = tool.render();

    click(root.querySelector('[data-action="align-trigger"]'));
    click(root.querySelector('[data-action="align-right"]'));

    expect(root.querySelector('[data-action="align-trigger"]')?.getAttribute('data-current')).toBe('right');
  });

  describe('setReadOnly (in-place read-only toggle)', () => {
    it('removes resize handles and overlay when entering read-only', () => {
      const tool = new Embed(createOptions(iframeData()));
      const root = tool.render();

      expect(root.querySelectorAll('[data-role="resize-handle"]').length).toBe(2);
      expect(root.querySelector('[data-role="embed-overlay"]')).not.toBeNull();

      tool.setReadOnly(true);

      expect(root.querySelectorAll('[data-role="resize-handle"]').length).toBe(0);
      expect(root.querySelector('[data-role="embed-overlay"]')).toBeNull();
    });

    it('restores resize handles and overlay when exiting read-only', () => {
      const tool = new Embed(createOptions(iframeData(), { readOnly: true }));
      const root = tool.render();

      tool.setReadOnly(false);

      expect(root.querySelectorAll('[data-role="resize-handle"]').length).toBe(2);
      expect(root.querySelector('[data-role="embed-overlay"]')).not.toBeNull();
    });

    it('preserves the live iframe element across a read-only toggle (no reload blink)', () => {
      const tool = new Embed(createOptions(iframeData()));
      const root = tool.render();
      const before = root.querySelector('iframe');

      tool.setReadOnly(true);
      tool.setReadOnly(false);

      const after = root.querySelector('iframe');

      expect(before).not.toBeNull();
      // Same node instance ⇒ the frame was never detached/recreated, so it never reloads.
      expect(after).toBe(before);
    });

    it('toggles caption contenteditable and preserves uncommitted caption edits', () => {
      const tool = new Embed(createOptions(iframeData({ captionVisible: true })));
      const root = tool.render();
      const caption = root.querySelector<HTMLElement>('[data-role="embed-caption"]');

      if (!caption) {
        throw new Error('caption missing');
      }

      // Live edit that has NOT been committed via blur yet
      caption.textContent = 'Edited live';

      tool.setReadOnly(true);

      const readOnlyCaption = root.querySelector<HTMLElement>('[data-role="embed-caption"]');

      expect(readOnlyCaption?.getAttribute('contenteditable')).toBe('false');
      expect(readOnlyCaption?.textContent).toBe('Edited live');

      tool.setReadOnly(false);

      const editableCaption = root.querySelector<HTMLElement>('[data-role="embed-caption"]');

      expect(editableCaption?.getAttribute('contenteditable')).toBe('true');
      expect(tool.save().caption).toBe('Edited live');
    });
  });
});

describe('Embed stored-data URL safety (stored XSS guard)', () => {
  // Saved documents are attacker-controllable in host apps: the embed target
  // must be re-derived and re-validated at RENDER time, not only when a URL is
  // pasted. Every embed derives from `source`; the stored `embed` is never framed.
  it.each([
    ['javascript:alert(1)'],
    ['data:text/html,<script>alert(1)</script>'],
    ['//evil.example/frame'],
  ])('refuses to render an iframe for unsafe stored embed URL %s', (embed) => {
    const tool = new Embed(
      createOptions(
        { service: '', source: embed, embed, kind: 'iframe' },
        { allowGenericEmbed: true }
      )
    );

    const root = tool.render();

    expect(root.querySelector('iframe')).toBeNull();
    expect(root.querySelector('[data-blok-testid="embed-empty"]')).not.toBeNull();
  });

  it('refuses to FRAME a stored http embed but keeps the URL as a link card', () => {
    // Framing requires https; a plain http hyperlink is as safe as any other
    // link, so the URL degrades to the card instead of vanishing.
    const tool = new Embed(
      createOptions(
        { service: '', source: 'http://evil.example/frame', embed: 'http://evil.example/frame', kind: 'iframe' },
        { allowGenericEmbed: true }
      )
    );

    const root = tool.render();

    expect(root.querySelector('iframe')).toBeNull();
    expect(root.querySelector('[data-blok-testid="embed-link-card"]')).not.toBeNull();
  });

  it('refuses the script path entirely when the stored source is unsafe', () => {
    const tool = new Embed(
      createOptions({
        service: 'threads',
        source: 'javascript:alert(1)',
        embed: 'https://www.threads.com/@zuck/post/C8z2Qq0Rk1x',
        kind: 'script',
      })
    );

    const root = tool.render();

    expect(root.querySelector('script')).toBeNull();
    expect(root.querySelector('blockquote')).toBeNull();
    expect(root.querySelector('[data-blok-testid="embed-empty"]')).not.toBeNull();
  });

  it('never lets an unsafe stored source reach the twitter blockquote anchor', () => {
    const tool = new Embed(
      createOptions({
        service: 'twitter',
        source: 'javascript:alert(1)',
        embed: 'https://twitter.com/i/status/1234567890',
        kind: 'script',
      })
    );

    const root = tool.render();

    expect(root.querySelector('blockquote a')).toBeNull();
  });

  it('still renders a valid https registry embed (guard must not break real embeds)', () => {
    const tool = new Embed(createOptions(iframeData()));

    const root = tool.render();

    expect(root.querySelector('iframe')?.getAttribute('src')).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ');
  });

  // The "only registry-matched URLs are ever embedded" invariant must hold at
  // RENDER time too: stored JSON never proves the URL once passed the paste UI.
  it('refuses to frame a stored generic embed when the host never opted in', () => {
    const tool = new Embed(
      createOptions(
        {
          service: '',
          source: 'https://evil.example',
          embed: 'https://evil.example/fake-sso',
          kind: 'iframe',
        },
        { allowGenericEmbed: false }
      )
    );

    const root = tool.render();

    expect(root.querySelector('iframe')).toBeNull();
    // Not framed — but the stored link stays visible as a safe link card
    // instead of the inert empty state.
    expect(root.querySelector('[data-blok-testid="embed-link-card"]')).not.toBeNull();
  });

  it('frames a stored generic embed when the host did opt in', () => {
    const tool = new Embed(
      createOptions(
        {
          service: '',
          source: 'https://example.com/page',
          embed: 'https://example.com/page',
          kind: 'iframe',
        },
        { allowGenericEmbed: true }
      )
    );

    expect(tool.render().querySelector('iframe')?.getAttribute('src')).toBe('https://example.com/page');
  });

  it('refuses to frame a stored registry service whose source is not a registry URL', () => {
    const tool = new Embed(
      createOptions({
        service: 'youtube',
        source: 'https://evil.example',
        embed: 'https://evil.example/fake-sso',
        kind: 'iframe',
      })
    );

    const root = tool.render();

    expect(root.querySelector('iframe')).toBeNull();
    expect(root.querySelector('[data-blok-testid="embed-empty"]')).not.toBeNull();
  });

  it('re-derives the iframe src from the registry, ignoring a tampered stored embed URL', () => {
    const tool = new Embed(createOptions(iframeData({ embed: 'https://evil.example/fake-sso' })));

    expect(tool.render().querySelector('iframe')?.getAttribute('src')).toBe(
      'https://www.youtube.com/embed/dQw4w9WgXcQ'
    );
  });

  it('re-derives the threads permalink from the registry, ignoring a tampered stored embed URL', () => {
    const tool = new Embed(
      createOptions({
        service: 'threads',
        source: 'https://www.threads.net/@zuck/post/C8z2Qq0Rk1x',
        embed: 'https://evil.example/fake-sso',
        kind: 'script',
      })
    );

    const permalink = tool
      .render()
      .querySelector('blockquote')
      ?.getAttribute('data-text-post-permalink');

    expect(permalink).toBe('https://www.threads.com/@zuck/post/C8z2Qq0Rk1x');
  });

  it('rejects unsafe embed URLs in validate() so they are dropped on save', () => {
    const tool = new Embed(createOptions(iframeData()));

    expect(
      tool.validate({
        service: 'youtube',
        source: 'https://youtu.be/dQw4w9WgXcQ',
        embed: 'javascript:alert(1)',
      })
    ).toBe(false);
  });
});

describe('Embed tool — link-card fallback and origin allowlist', () => {
  const genericData = (overrides: Partial<EmbedData> = {}): Partial<EmbedData> => ({
    service: '',
    source: 'https://dashboard.example.com/widget/42',
    embed: 'https://dashboard.example.com/widget/42',
    kind: 'iframe',
    ...overrides,
  });

  it('renders a safe link card for a non-allowed generic embed', () => {
    const tool = new Embed(createOptions(genericData(), { readOnly: true }));
    const root = tool.render();

    expect(root.querySelector('iframe')).toBeNull();
    expect(root.querySelector('[data-blok-testid="embed-empty"]')).toBeNull();

    const anchor = root.querySelector<HTMLAnchorElement>('[data-role="embed-link-card-anchor"]');

    expect(anchor?.getAttribute('href')).toBe('https://dashboard.example.com/widget/42');
    expect(anchor?.getAttribute('target')).toBe('_blank');
    expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(root.textContent).toContain('dashboard.example.com');
  });

  it('hides card actions in read-only mode and shows them in edit mode', () => {
    const readOnly = new Embed(createOptions(genericData(), { readOnly: true })).render();

    expect(readOnly.querySelector('[data-role="embed-link-card-actions"]')).toBeNull();

    const editable = new Embed(createOptions(genericData(), { readOnly: false })).render();

    expect(editable.querySelector('[data-role="embed-link-card-actions"]')).not.toBeNull();
  });

  it('stops a generic embed at Notion\'s 100px height floor', () => {
    const tool = new Embed(
      createOptions(genericData(), { allowedEmbedOrigins: ['dashboard.example.com'] })
    );
    const root = tool.render();
    const handle = root.querySelector<HTMLElement>('[data-role="resize-handle"][data-edge="bottom"]');

    if (!handle) {
      throw new Error('bottom handle missing');
    }

    handle.setPointerCapture = (): void => undefined;
    handle.releasePointerCapture = (): void => undefined;
    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientY: 1000, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 0, bubbles: true }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 0, bubbles: true }));

    expect(tool.save().height).toBe(100);
  });

  it('frames a generic embed whose origin is allowlisted', () => {
    const tool = new Embed(
      createOptions(genericData(), { allowedEmbedOrigins: ['dashboard.example.com'] })
    );
    const root = tool.render();

    expect(root.querySelector('iframe')?.getAttribute('src')).toBe('https://dashboard.example.com/widget/42');
    expect(root.querySelector('[data-blok-testid="embed-link-card"]')).toBeNull();
  });

  it('does not let a lookalike origin satisfy a wildcard allowlist entry', () => {
    const tool = new Embed(
      createOptions(
        genericData({ source: 'https://evilfoo.com/x', embed: 'https://evilfoo.com/x' }),
        { allowedEmbedOrigins: ['*.foo.com'] }
      )
    );
    const root = tool.render();

    expect(root.querySelector('iframe')).toBeNull();
    expect(root.querySelector('[data-blok-testid="embed-link-card"]')).not.toBeNull();
  });

  it('renders the empty state (no card, no anchor) for a non-http(s) stored source', () => {
    const tool = new Embed(
      createOptions(genericData({ source: 'javascript:alert(1)', embed: 'javascript:alert(1)' }))
    );
    const root = tool.render();

    expect(root.querySelector('[data-blok-testid="embed-link-card"]')).toBeNull();
    expect(root.querySelector('a')).toBeNull();
    expect(root.querySelector('[data-blok-testid="embed-empty"]')).not.toBeNull();
  });

  it('keeps tampered registry data inert — no link card for a claimed trusted service', () => {
    const tool = new Embed(
      createOptions({
        service: 'youtube',
        source: 'https://evil.example',
        embed: 'https://evil.example/fake-sso',
        kind: 'iframe',
      })
    );
    const root = tool.render();

    expect(root.querySelector('[data-blok-testid="embed-link-card"]')).toBeNull();
    expect(root.querySelector('[data-blok-testid="embed-empty"]')).not.toBeNull();
  });

  it('save() returns the stored data unchanged after rendering as a link card', () => {
    const data = genericData({ width: 580, height: 320 });
    const tool = new Embed(createOptions(data));

    tool.render();

    expect(tool.save()).toEqual({
      service: '',
      source: 'https://dashboard.example.com/widget/42',
      embed: 'https://dashboard.example.com/widget/42',
      kind: 'iframe',
      width: 580,
      height: 320,
    });
  });

  it('replace action swaps the card for the URL input form', () => {
    const tool = new Embed(createOptions(genericData()));
    const root = tool.render();

    root.querySelector<HTMLButtonElement>('[data-role="embed-link-card-replace"]')?.click();

    expect(root.querySelector('[data-role="embed-url-form"]')).not.toBeNull();
    expect(root.querySelector('[data-blok-testid="embed-link-card"]')).toBeNull();
  });

  it('delete action removes the block through the API (id re-resolved to index)', () => {
    const blocksDelete = vi.fn();
    const getBlockIndex = vi.fn(() => 4);
    const options = createOptions(genericData(), { blocksDelete, blockId: 'card-block' });

    (options.api.blocks as unknown as { getBlockIndex: typeof getBlockIndex }).getBlockIndex = getBlockIndex;
    const tool = new Embed(options);

    tool.render().querySelector<HTMLButtonElement>('[data-role="embed-link-card-delete"]')?.click();

    expect(getBlockIndex).toHaveBeenCalledWith('card-block');
    expect(blocksDelete).toHaveBeenCalledWith(4);
  });

  it('copy action writes the source URL to the clipboard', async () => {
    const writeText = vi.fn(() => Promise.resolve());

    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });

    try {
      const tool = new Embed(createOptions(genericData()));

      tool.render().querySelector<HTMLButtonElement>('[data-role="embed-link-card-copy"]')?.click();
      await Promise.resolve();

      expect(writeText).toHaveBeenCalledWith('https://dashboard.example.com/widget/42');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Embed — the render kind comes from the registry, never from saved data', () => {
  it('frames a youtube block saved with a forged script kind, without any script', () => {
    const root = new Embed(createOptions(iframeData({ kind: 'script' }))).render();

    expect(root.querySelector('script')).toBeNull();
    expect(root.querySelector('blockquote')).toBeNull();
    expect(root.querySelector('iframe')?.getAttribute('src')).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ');
  });

  it('never runs a widget script for a generic block saved with a script kind', () => {
    const root = new Embed(createOptions(
      { service: '', source: 'https://evil.example/x', embed: 'https://evil.example/x', kind: 'script' },
      { allowGenericEmbed: true }
    )).render();

    expect(root.querySelector('script')).toBeNull();
    expect(root.querySelector('blockquote')).toBeNull();
  });

  it('renders the X widget for a twitter block even when its saved kind says iframe', () => {
    const root = new Embed(createOptions({
      service: 'twitter',
      source: 'https://x.com/user/status/1234567890',
      embed: 'https://twitter.com/i/status/1234567890',
      kind: 'iframe',
    })).render();

    expect(root.querySelector('iframe')).toBeNull();
    expect(root.querySelector('blockquote.twitter-tweet a')?.getAttribute('href')).toBe('https://x.com/user/status/1234567890');
  });

  it('does not persist a forged kind', () => {
    const youtube = new Embed(createOptions(iframeData({ kind: 'script' })));
    const generic = new Embed(createOptions(
      { service: '', source: 'https://evil.example/x', embed: 'https://evil.example/x', kind: 'script' },
      { allowGenericEmbed: true }
    ));

    youtube.render();
    generic.render();

    expect(youtube.save().kind).toBe('iframe');
    expect(generic.save().kind).toBe('iframe');
  });
});

describe('Embed — a generic embed frames, checks and labels one URL', () => {
  // Saved data can split the two fields: frame one host, label another.
  const split = (): Partial<EmbedData> => ({
    service: '',
    source: 'https://trusted.bank.example/',
    embed: 'https://dash.internal.example/',
    kind: 'iframe',
  });

  it('checks the allowlist against the source, so a split block is not framed', () => {
    const root = new Embed(createOptions(split(), { allowedEmbedOrigins: ['dash.internal.example'] })).render();

    expect(root.querySelector('iframe')).toBeNull();
    expect(root.innerHTML).not.toContain('dash.internal.example');
    expect(root.querySelector('[data-role="embed-link-card-anchor"]')?.getAttribute('href')).toBe('https://trusted.bank.example/');
  });

  it('frames the same host its title names', () => {
    const root = new Embed(createOptions(split(), { allowGenericEmbed: true })).render();
    const frame = root.querySelector('iframe');

    expect(frame?.getAttribute('src')).toBe('https://trusted.bank.example/');
    expect(frame?.getAttribute('title')).toBe('toolNames.embed: trusted.bank.example');
    expect(root.innerHTML).not.toContain('dash.internal.example');
  });
});

describe('Embed — the URL input follows the same generic-embed rules as render', () => {
  it('accepts a URL on an allowlisted origin without the generic flag', () => {
    const tool = new Embed(createOptions({}, { allowedEmbedOrigins: ['dashboard.example.com'] }));
    const root = tool.render();

    tool.onPaste(patternEvent('embed', 'https://dashboard.example.com/widget/42'));

    expect(tool.save()).toMatchObject({ service: '', source: 'https://dashboard.example.com/widget/42' });
    expect(root.querySelector('iframe')?.getAttribute('src')).toBe('https://dashboard.example.com/widget/42');
  });

  // The paste menu offers "Embed" for an allowlisted origin; submit must keep the URL.
  it('saves a pasted URL on an allowlisted origin in both fields', () => {
    const tool = new Embed(createOptions({}, { allowedEmbedOrigins: ['dash.example.org'] }));
    const root = tool.render();

    tool.onPaste(patternEvent('embed', 'https://dash.example.org/x'));

    expect(tool.save()).toMatchObject({ service: '', source: 'https://dash.example.org/x', embed: 'https://dash.example.org/x' });
    expect(root.querySelector('iframe')?.getAttribute('src')).toBe('https://dash.example.org/x');
  });

  it.each([
    ['an origin missing from the allowlist', 'https://other.example.com/x'],
    ['an http URL on an allowlisted origin', 'http://dashboard.example.com/widget/42'],
  ])('refuses %s', (_name, url) => {
    const tool = new Embed(createOptions({}, { allowedEmbedOrigins: ['dashboard.example.com'] }));

    tool.onPaste(patternEvent('embed', url));

    expect(tool.save().source).toBe('');
  });

  it('refuses the page\'s own site even with the generic flag', () => {
    const tool = new Embed(createOptions({}, { allowGenericEmbed: true }));

    tool.onPaste(patternEvent('embed', `https://${window.location.hostname}/settings`));

    expect(tool.save().source).toBe('');
  });
});

describe('Embed — two frame profiles, picked by the registry', () => {
  const REGISTRY_SANDBOX = 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation';
  const GENERIC_SANDBOX = 'allow-scripts allow-forms allow-popups';
  const FORBIDDEN = [
    'allow-same-origin',
    'allow-top-navigation',
    'allow-top-navigation-by-user-activation',
    'allow-downloads',
    'allow-modals',
    'allow-popups-to-escape-sandbox',
  ];

  const genericFrame = (data: Partial<EmbedData>, overrides: { allowGenericEmbed?: boolean; allowedEmbedOrigins?: string[] }): HTMLIFrameElement | null =>
    new Embed(createOptions(data, overrides)).render().querySelector('iframe');

  it('keeps popups of a code provider inside the sandbox', () => {
    const frame = new Embed(createOptions({
      service: 'codepen',
      source: 'https://codepen.io/team/pen/AbCdEf',
      embed: 'https://codepen.io/team/embed/AbCdEf?default-tab=result',
    })).render().querySelector('iframe');

    expect(frame?.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-popups allow-presentation');
  });

  it('keeps the provider profile for a registry embed', () => {
    const frame = new Embed(createOptions(iframeData())).render().querySelector('iframe');

    expect(frame?.getAttribute('sandbox')).toBe(REGISTRY_SANDBOX);
    expect(frame?.getAttribute('allow')).toBe('encrypted-media; fullscreen; picture-in-picture');
    expect(frame?.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
    expect(frame?.hasAttribute('credentialless')).toBe(false);
  });

  it.each([
    ['the generic flag', { allowGenericEmbed: true }],
    ['the allowlist', { allowedEmbedOrigins: ['dash.example.org'] }],
  ])('gives a generic embed allowed by %s the strict profile', (_name, overrides) => {
    const frame = genericFrame(
      { service: '', source: 'https://dash.example.org/x', embed: 'https://dash.example.org/x', kind: 'iframe' },
      overrides
    );
    const tokens = (frame?.getAttribute('sandbox') ?? '').split(/\s+/);

    expect(frame?.getAttribute('sandbox')).toBe(GENERIC_SANDBOX);
    FORBIDDEN.forEach(token => expect(tokens).not.toContain(token));
    expect(frame?.hasAttribute('allow')).toBe(false);
    expect(frame?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(frame?.getAttribute('loading')).toBe('lazy');
    expect(frame?.hasAttribute('credentialless')).toBe(true);
  });

  it('gives a pasted allowlisted URL the strict profile', () => {
    const tool = new Embed(createOptions({}, { allowedEmbedOrigins: ['dash.example.org'] }));
    const root = tool.render();

    tool.onPaste(patternEvent('embed', 'https://dash.example.org/x'));

    expect(root.querySelector('iframe')?.getAttribute('sandbox')).toBe(GENERIC_SANDBOX);
  });

  it('never gives a saved non-registry service the provider profile', () => {
    const frame = genericFrame(
      { service: 'not-a-provider', source: 'https://dash.example.org/x', embed: 'https://dash.example.org/x', kind: 'iframe' },
      { allowGenericEmbed: true }
    );

    expect(frame?.getAttribute('sandbox')).toBe(GENERIC_SANDBOX);
  });
});

describe('Embed — save() keeps a generic embed on one URL', () => {
  it('writes the https source into embed, so a block with only source survives validate', () => {
    const tool = new Embed(createOptions(
      { service: '', source: 'https://dash.example.org/x', embed: '' },
      { allowGenericEmbed: true }
    ));

    tool.render();
    const saved = tool.save();

    expect(saved.embed).toBe('https://dash.example.org/x');
    expect(tool.validate(saved)).toBe(true);
  });

  it('heals a split block on save', () => {
    const tool = new Embed(createOptions({
      service: '',
      source: 'https://trusted.bank.example/',
      embed: 'https://dash.internal.example/',
      kind: 'iframe',
    }));

    tool.render();

    expect(tool.save().embed).toBe('https://trusted.bank.example/');
  });
});
