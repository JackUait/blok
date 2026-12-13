import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { I18nProvider } from '../../../../contexts/I18nContext';
import { LanguagesCard } from './LanguagesCard';
import { GREETINGS } from './hello/greetings';
import { loadFace } from './hello/faces';

vi.mock('./hello/faces', () => ({ loadFace: vi.fn(() => Promise.resolve()) }));

const draw = vi.fn();

vi.mock('./hello/pen', () => ({
  penInk: vi.fn(() => Promise.resolve({ W: 100, H: 50, F: 100, pad: 10, base: 40 })),
  brushInk: vi.fn(() => ({ end: 1000 })),
  inkBounds: vi.fn(() => ({ x0: 10, x1: 90, y0: 5, y1: 45, mx: 50, my: 25 })),
  centerInk: vi.fn(() => ({ width: 100, height: 50, marginX: -50, shiftX: 0, shiftY: 0 })),
  penBrush: vi.fn(() => ({ canvas: document.createElement('canvas'), draw })),
}));

const shippedLocales = readdirSync(resolve(process.cwd(), '..', 'src', 'components', 'i18n', 'locales')).filter((file) => file.endsWith('.json')).length;

/** Stands in for the browser's observer, so a test can say when the card is on screen. */
class Watcher {
  static all: Watcher[] = [];
  watched: Element[] = [];
  disconnected = false;
  constructor(private readonly callback: IntersectionObserverCallback) { Watcher.all.push(this); }
  observe(el: Element): void { this.watched.push(el); }
  unobserve(): void {}
  disconnect(): void { this.disconnected = true; }
  report(ratio: number): void {
    this.callback([{ isIntersecting: ratio > 0, intersectionRatio: ratio } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
}

const card = <I18nProvider><LanguagesCard /></I18nProvider>;

const show = async (ratio: number): Promise<void> => {
  await act(async () => {
    Watcher.all.at(-1)?.report(ratio);
    await vi.advanceTimersByTimeAsync(0);
  });
};

describe('LanguagesCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    Watcher.all = [];
    vi.stubGlobal('IntersectionObserver', Watcher);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    // The setup file's matchMedia is a plain mock, so restoreAllMocks leaves a test's answer in place.
    vi.mocked(window.matchMedia).mockImplementation((query) => ({ matches: false, media: query } as MediaQueryList));
  });

  it('counts the languages from the greetings, which match the locales the editor ships', () => {
    render(card);

    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(`${shippedLocales} languages included`);
  });

  it('is a blue slide with the greeting centered across it', () => {
    const { container } = render(card);
    const tile = container.firstElementChild;

    expect(tile).toHaveClass('tile', 'nc', 'slide', 'hc', 'hc-big');
    expect(tile).toHaveAttribute('data-toy', 'blue');
    expect(container.querySelector('.hello-box')).toHaveAttribute('data-at', 'center');
    expect(screen.getByRole('button', { name: 'Hello' })).toHaveAttribute('lang', 'en');
    expect(screen.getByRole('button', { name: 'Hello' })).toHaveAttribute('data-f', 'lat');
  });

  it('renders on the server exactly what the browser renders first', () => {
    const served = renderToString(card);
    const { container } = render(card);

    expect(container.innerHTML).toBe(served);
    expect(served).not.toContain('<canvas');
  });

  it('fetches no font until the card is on screen, then only the first greeting\'s', async () => {
    render(card);
    await show(0);
    expect(loadFace).not.toHaveBeenCalled();

    await show(1);
    expect(vi.mocked(loadFace).mock.calls).toEqual([[GREETINGS[0].face]]);
    expect(screen.getByRole('button', { name: 'Hello' }).querySelector('canvas')).not.toBeNull();
  });

  it('stops writing when the card leaves the screen', async () => {
    render(card);
    await show(1);
    await show(0);

    const drawn = draw.mock.calls.length;

    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(draw.mock.calls.length).toBe(drawn);
    expect(screen.getByRole('button', { name: 'Hello' })).toBeInTheDocument();
  });

  it('writes the next greeting on a click, on Enter and on Space', async () => {
    render(card);
    await show(1);

    fireEvent.click(screen.getByRole('button', { name: GREETINGS[0].word }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    fireEvent.keyDown(screen.getByRole('button', { name: GREETINGS[1].word }), { key: 'Enter' });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    fireEvent.keyDown(screen.getByRole('button', { name: GREETINGS[2].word }), { key: ' ' });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    expect(screen.getByRole('button', { name: GREETINGS[3].word })).toHaveAttribute('lang', GREETINGS[3].code);
  });

  it('shows each greeting whole under reduced motion', async () => {
    vi.mocked(window.matchMedia).mockImplementation((query) => ({ matches: query.includes('reduce'), media: query } as MediaQueryList));
    render(card);
    await show(1);

    expect(draw.mock.calls).toEqual([[Infinity]]);
  });

  it('stops the pen and the observer when it unmounts', async () => {
    const { unmount } = render(card);

    await show(1);
    unmount();

    expect(Watcher.all.at(-1)?.disconnected).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
