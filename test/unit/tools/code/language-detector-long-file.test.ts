import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DETECTION_CANDIDATE_LANGUAGES, detectLanguage } from '../../../../src/tools/code/language-detector';
import { tokenizePrism } from '../../../../src/tools/code/prism-loader';

vi.mock('../../../../src/tools/code/prism-loader', () => ({ tokenizePrism: vi.fn() }));

const LONG = 'const value = 1;\n'.repeat(1000);

/** Tells, for each language, how many timers ran before the detector reached it. */
const timersBeforeEachLanguage = async (code: string): Promise<number[]> => {
  const timers = { ran: 0, on: true };
  const seen: number[] = [];
  const tick = (): void => {
    timers.ran++;
    if (timers.on) {
      setTimeout(tick, 0);
    }
  };

  vi.mocked(tokenizePrism).mockImplementation((_code, lang) => {
    seen.push(timers.ran);

    return Promise.resolve(lang === 'python' ? '<span class="token a">x</span><span class="token b">y</span>' : '');
  });
  setTimeout(tick, 0);
  expect(await detectLanguage(code)).toBe('python');
  timers.on = false;

  return seen;
};

describe('detecting the language of a long file', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lets the page work between languages', async () => {
    const seen = await timersBeforeEachLanguage(LONG);

    expect(seen).toHaveLength(DETECTION_CANDIDATE_LANGUAGES.length);
    expect(new Set(seen).size).toBeGreaterThan(5);
  });

  it('does a short file in one go', async () => {
    expect(new Set(await timersBeforeEachLanguage(LONG.slice(0, 200))).size).toBe(1);
  });

  it('stops when the text has changed since', async () => {
    const state = { asked: 0 };

    vi.mocked(tokenizePrism).mockImplementation(() => {
      state.asked++;

      return Promise.resolve('<span class="token a">x</span><span class="token b">y</span>');
    });

    expect(await detectLanguage(LONG, () => state.asked >= 3)).toBeNull();
    expect(state.asked).toBe(3);
  });
});
