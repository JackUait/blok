import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GREETINGS } from './greetings';
import { loadFace } from './faces';
import { penBrush, penInk } from './pen';
import { startHello, type HelloPlayer } from './player';

vi.mock('./faces', () => ({ loadFace: vi.fn(() => Promise.resolve()) }));

const draw = vi.fn();

vi.mock('./pen', () => ({
  penInk: vi.fn(() => Promise.resolve({ W: 100, H: 50, F: 100, pad: 10, base: 40, brush: { end: 1000 } })),
  brushInk: vi.fn(() => ({ end: 1000 })),
  inkBounds: vi.fn(() => ({ x0: 10, x1: 90, y0: 5, y1: 45, mx: 50, my: 25 })),
  centerInk: vi.fn(() => ({ width: 100, height: 50, marginX: -50, shiftX: 0, shiftY: 0 })),
  penBrush: vi.fn(() => ({ canvas: document.createElement('canvas'), draw })),
}));

/** Lets the awaits inside the player run. */
const settle = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

describe('the greeting player', () => {
  let box: HTMLElement;
  let word: HTMLElement;
  let player: HelloPlayer | undefined;

  const start = (still = false): HelloPlayer => {
    player = startHello({ box, word, still });

    return player;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    box = document.createElement('div');
    word = document.createElement('span');
    box.append(word);
    document.body.append(box);
  });

  afterEach(() => {
    player?.stop();
    player = undefined;
    box.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('fetches no font and writes nothing until the card is on screen', async () => {
    start();
    await settle();

    expect(loadFace).not.toHaveBeenCalled();
    expect(penInk).not.toHaveBeenCalled();
    expect(word.querySelector('canvas')).toBeNull();
  });

  it('fetches only the first greeting\'s font when the card comes on screen', async () => {
    start().setVisible(true);
    await settle();

    expect(vi.mocked(loadFace).mock.calls).toEqual([[GREETINGS[0].face]]);
    expect(word.getAttribute('aria-label')).toBe(GREETINGS[0].word);
    expect(word.lang).toBe(GREETINGS[0].code);
    expect(word.dataset.f).toBe(GREETINGS[0].face);
    expect(word.querySelector('canvas')).not.toBeNull();
  });

  it('writes the greeting over time, holds it, fades it, then writes the next language', async () => {
    start().setVisible(true);
    await settle();
    expect(draw).toHaveBeenCalledWith(0);

    // 1000ms of writing plus the 60ms tail.
    await vi.advanceTimersByTimeAsync(1100);
    expect(draw).toHaveBeenLastCalledWith(Infinity);
    expect(word.classList.contains('out')).toBe(false);

    await vi.advanceTimersByTimeAsync(1700);
    expect(word.classList.contains('out')).toBe(true);
    expect(word.lang).toBe(GREETINGS[0].code);

    await vi.advanceTimersByTimeAsync(420);
    expect(word.lang).toBe(GREETINGS[1].code);
    expect(word.classList.contains('out')).toBe(false);
  });

  it('fetches the next greeting\'s font while the written one is held, not before', async () => {
    start().setVisible(true);
    await settle();
    expect(vi.mocked(loadFace).mock.calls).toEqual([[GREETINGS[0].face]]);

    await vi.advanceTimersByTimeAsync(1100);
    expect(vi.mocked(loadFace).mock.calls).toEqual([[GREETINGS[0].face], [GREETINGS[1].face]]);
  });

  it('shows the whole greeting at once under reduced motion, then moves on', async () => {
    const frames = vi.spyOn(window, 'requestAnimationFrame');

    start(true).setVisible(true);
    await settle();

    expect(draw.mock.calls).toEqual([[Infinity]]);
    expect(frames).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2600);
    expect(word.classList.contains('out')).toBe(true);
    await vi.advanceTimersByTimeAsync(400);
    expect(word.lang).toBe(GREETINGS[1].code);
  });

  it('pauses while the card is off screen and carries on from the same greeting', async () => {
    const hello = start();

    hello.setVisible(true);
    await settle();
    await vi.advanceTimersByTimeAsync(300);
    hello.setVisible(false);

    const drawn = draw.mock.calls.length;

    await vi.advanceTimersByTimeAsync(20_000);
    expect(draw.mock.calls.length).toBe(drawn);
    expect(word.lang).toBe(GREETINGS[0].code);

    hello.setVisible(true);
    await vi.advanceTimersByTimeAsync(1100);
    expect(draw).toHaveBeenLastCalledWith(Infinity);
    expect(word.lang).toBe(GREETINGS[0].code);
  });

  it('writes the next greeting on demand', async () => {
    const hello = start();

    hello.setVisible(true);
    await settle();
    hello.next();
    await settle();

    expect(word.lang).toBe(GREETINGS[1].code);
    expect(penBrush).toHaveBeenCalledTimes(2);
  });

  it('comes round to the first greeting after the last', async () => {
    const hello = start(true);

    hello.setVisible(true);
    await settle();
    for (let n = 0; n < GREETINGS.length; n += 1) {
      hello.next();
      await settle();
    }

    expect(word.lang).toBe(GREETINGS[0].code);
  });

  it('stops for good: no timer or frame is left running', async () => {
    const hello = start();

    hello.setVisible(true);
    await settle();
    hello.stop();

    const drawn = draw.mock.calls.length;

    await vi.advanceTimersByTimeAsync(20_000);
    expect(draw.mock.calls.length).toBe(drawn);
    expect(vi.getTimerCount()).toBe(0);
    expect(word.lang).toBe(GREETINGS[0].code);
  });

  it('keeps going when a greeting cannot be drawn', async () => {
    vi.mocked(penInk).mockRejectedValueOnce(new Error('2d canvas is not available'));

    start().setVisible(true);
    await settle();

    expect(word.querySelector('canvas')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
