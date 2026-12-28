import { describe, expect, it, vi } from 'vitest';

import { asChangeBatch, atGoEnd, inOneGo } from '../../../../src/components/events/ChangeBatch';

describe('changes made in one go', () => {
  it('run what waits once, after the last change', () => {
    const steps: string[] = [];
    const save = (): void => {
      steps.push('save');
    };

    inOneGo(() => {
      steps.push('first');
      expect(atGoEnd(save)).toBe(true);
      inOneGo(() => {
        steps.push('second');
        expect(atGoEnd(save)).toBe(true);
      });
      steps.push('third');
    });

    expect(steps).toEqual(['first', 'second', 'third', 'save']);
    expect(atGoEnd(save)).toBe(false);
  });

  it('run what waits also when a change fails', () => {
    const save = vi.fn();

    expect(() => inOneGo(() => {
      atGoEnd(save);
      throw new Error('failed');
    })).toThrow('failed');

    expect(save).toHaveBeenCalledTimes(1);
    expect(atGoEnd(save)).toBe(false);
  });

  it('do not include a batch with pauses: another editor may write in one', async () => {
    const save = vi.fn();

    await asChangeBatch({ emit: vi.fn() }, async () => {
      await Promise.resolve();
      expect(atGoEnd(save)).toBe(false);
    });

    expect(save).not.toHaveBeenCalled();
  });
});
