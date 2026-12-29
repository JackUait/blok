import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Embed, type EmbedData } from '../../../../src/tools/link/embed';
import type { API, BlockToolConstructorOptions } from '../../../../types';
import { FakeObserver } from '../../helpers/fake-intersection-observer';

const SOURCES = {
  twitter: 'https://x.com/jack/status/20',
  telegram: 'https://t.me/durov/123',
  threads: 'https://www.threads.com/@zuck/post/C2QBoRaRmR1',
};

const mount = (service: keyof typeof SOURCES): { tool: Embed; root: HTMLElement } => {
  const tool = new Embed({
    api: {
      i18n: { t: (key: string) => key, has: () => false, getLocale: () => 'en' },
      blocks: { delete: (): void => undefined },
      config: {},
    } as unknown as API,
    block: { id: 'embed-block', dispatchChange: (): void => undefined } as never,
    config: {},
    readOnly: true,
    data: { service, source: SOURCES[service], embed: SOURCES[service], kind: 'script' },
  } as BlockToolConstructorOptions<EmbedData>);

  return { tool, root: tool.render() };
};

const showAll = (): void => FakeObserver.live().forEach((observer) => observer.show(1, observer.targets.length));

describe('Embed: a script post off the screen', () => {
  const tools: Embed[] = [];
  const open = (service: keyof typeof SOURCES): ReturnType<typeof mount> => {
    const mounted = mount(service);

    tools.push(mounted.tool);

    return mounted;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    FakeObserver.all = [];
    vi.stubGlobal('IntersectionObserver', FakeObserver);
  });

  afterEach(() => {
    tools.splice(0).forEach((tool) => tool.destroy());
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(['twitter', 'telegram', 'threads'] as const)('%s adds its script only near the screen', (service) => {
    const { root } = open(service);

    expect(root.querySelector('[data-blok-testid="embed-script"]')).not.toBeNull();
    expect(root.querySelector('script')).toBeNull();

    showAll();

    expect(root.querySelectorAll('script')).toHaveLength(1);
  });

  // The provider's script turns every marked quote on the page into a frame, not only its own.
  it.each([['twitter', 'twitter-tweet'], ['threads', 'text-post-media']] as const)('%s hides its quote from a script another block started', (service, mark) => {
    const { root } = open(service);
    const quote = root.querySelector('blockquote');

    expect(quote).not.toBeNull();
    expect(quote?.classList.contains(mark)).toBe(false);

    showAll();

    expect(quote?.classList.contains(mark)).toBe(true);
  });

  it('starts once for one block, also after a rebuild', () => {
    const { tool, root } = open('twitter');

    tool.setReadOnly(false);

    expect(FakeObserver.live().flatMap((observer) => observer.targets)).toHaveLength(1);
    showAll();
    expect(root.querySelectorAll('script')).toHaveLength(1);
  });

  // On its second run the Threads script draws nothing by itself.
  it('asks the Threads script to draw a post that comes near the screen later', () => {
    const process = vi.fn();

    vi.stubGlobal('instgrm', { Embeds: { process } });
    const { root } = open('threads');

    showAll();
    expect(process).not.toHaveBeenCalled();
    root.querySelector('script')?.dispatchEvent(new Event('load'));

    expect(process).toHaveBeenCalledTimes(1);
  });

  it('adds the script when the page is printed', () => {
    const { root } = open('telegram');

    window.dispatchEvent(new Event('beforeprint'));

    expect(root.querySelector('script')).not.toBeNull();
  });

  it('never starts a deleted block', () => {
    const { tool, root } = open('telegram');
    const [observer] = FakeObserver.live();
    const [target] = observer.targets;

    tool.destroy();
    observer.report([{ target, isIntersecting: true }]);

    expect(root.querySelector('script')).toBeNull();
  });

  // The script arrives while the reader scrolls; that must not count as an edit and save the page.
  it('keeps the post out of the change tracking', () => {
    expect(open('twitter').root.querySelector('[data-blok-testid="embed-script"]')?.getAttribute('data-blok-mutation-free')).toBe('true');
  });
});

describe('Embed: a framed page', () => {
  it('marks the frame lazy before it gives the address', () => {
    const seen: Array<string | null> = [];

    vi.spyOn(HTMLIFrameElement.prototype, 'src', 'set').mockImplementation(function setSource(this: HTMLIFrameElement, src: string) {
      seen.push(this.getAttribute('loading'));
      this.setAttribute('src', src);
    });
    const tool = new Embed({
      api: { i18n: { t: (key: string) => key, has: () => false, getLocale: () => 'en' }, config: {} } as unknown as API,
      block: { id: 'embed-block', dispatchChange: (): void => undefined } as never,
      config: {},
      readOnly: true,
      data: { service: 'youtube', source: 'https://youtu.be/dQw4w9WgXcQ', embed: 'https://www.youtube.com/embed/dQw4w9WgXcQ' },
    } as BlockToolConstructorOptions<EmbedData>);

    tool.render();
    vi.restoreAllMocks();

    expect(seen).toEqual(['lazy']);
  });
});
