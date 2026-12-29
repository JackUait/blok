import { act, render, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveBlok } from './LiveBlok';

interface Config {
  readOnly: unknown;
  theme: string;
  tools: Record<string, { class: unknown }>;
  data: { blocks: { type: string }[] };
  i18n?: { direction: string };
}

const made = vi.hoisted(() => ({ configs: [] as unknown[], destroy: vi.fn(), setTheme: vi.fn() }));

vi.mock('/dist/blok.mjs', () => ({
  Blok: class {
    isReady = Promise.resolve();
    destroy = made.destroy;
    theme = { set: made.setTheme };

    constructor(config: unknown) {
      made.configs.push(config);
    }
  },
}));
// Any export a tool list asks for is a class.
vi.mock('/dist/tools.mjs', async () => {
  const { TOOL_EXPORTS } = await import('./tool-sets');

  return Object.fromEntries(TOOL_EXPORTS.map((name) => [name, class {}]));
});

const watchers: ((near: boolean) => void)[] = [];
const watched: Element[] = [];

class Watcher {
  constructor(callback: IntersectionObserverCallback) {
    watchers.push((isIntersecting) => callback([{ isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver));
  }

  observe(el: Element): void {
    watched.push(el);
  }
  unobserve(): void {}
  disconnect(): void {}
}

const comeNear = async (): Promise<void> => {
  act(() => watchers.forEach((notify) => notify(true)));
  await waitFor(() => expect(document.querySelector('.f-live.is-ready')).not.toBeNull());
};

const config = (): Config => made.configs[0] as Config;

describe('LiveBlok', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    made.configs.length = 0;
    watchers.length = 0;
    watched.length = 0;
    vi.stubGlobal('IntersectionObserver', Watcher);
    window.localStorage.setItem('blok-docs-theme', 'dark');
  });

  afterEach(() => {
    window.localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('prerenders an empty box', () => {
    expect(renderToStaticMarkup(<LiveBlok demo="quote" />)).toContain('data-demo="quote"');
  });

  it('starts no editor while the box is far away', () => {
    render(<LiveBlok demo="quote" />);

    expect(made.configs).toHaveLength(0);
  });

  it('mounts a read-only editor in the site theme when the box comes near', async () => {
    const { container } = render(<LiveBlok demo="quote" />);

    await comeNear();

    expect(config().readOnly).toEqual({ hideControls: true });
    expect(config().theme).toBe('dark');
    expect(config().data.blocks[0].type).toBe('quote');
    expect(container.firstElementChild).toHaveAttribute('inert');
  });

  it('gives the try-it editor the tools of allTools and lets people type', async () => {
    const { container } = render(<LiveBlok demo="try" still={false} />);

    await comeNear();

    expect(config().readOnly).toBe(false);
    expect(Object.keys(config().tools)).toEqual(['paragraph', 'header', 'list', 'quote', 'callout', 'code', 'toggle', 'bold', 'italic', 'underline', 'strikethrough', 'inlineCode', 'equation', 'supSub', 'link', 'marker', 'clearFormat']);
    expect(container.firstElementChild).not.toHaveAttribute('inert');
  });

  it('watches the whole sideways row, which hides its far cards from the observer', () => {
    const { container } = render(<div data-film-rail><LiveBlok demo="quote" /></div>);

    expect(watched).toEqual([container.firstElementChild]);
  });

  it('reads the Arabic table from right to left', async () => {
    render(<LiveBlok demo="rtl" />);

    await comeNear();

    expect(config().i18n).toEqual({ direction: 'rtl' });
  });

  it('destroys its editor when it leaves the page', async () => {
    const { unmount } = render(<LiveBlok demo="quote" />);

    await comeNear();
    unmount();

    expect(made.destroy).toHaveBeenCalledTimes(1);
  });
});
