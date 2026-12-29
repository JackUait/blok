import { describe, expect, it, vi } from 'vitest';

import { asChangeBatch, atGoEnd, inOneGo } from '../../../../src/components/events/ChangeBatch';

describe('changes made in one go', () => {
  it('do the work at the first change and once after the last', () => {
    const steps: string[] = [];
    const save = (): void => {
      steps.push('save');
    };
    const change = (name: string): void => {
      steps.push(name);
      if (!atGoEnd(save)) {
        save();
      }
    };
    const run = (): void => inOneGo(() => {
      change('first');
      inOneGo(() => change('second'));
      change('third');
    });

    run();
    expect(steps).toEqual(['first', 'save', 'second', 'third', 'save']);
    run();
    expect(steps.slice(5)).toEqual(['first', 'save', 'second', 'third', 'save']);
    expect(atGoEnd(save)).toBe(false);
  });

  it('do the work once for a single change', () => {
    const save = vi.fn();

    inOneGo(() => {
      if (!atGoEnd(save)) {
        save();
      }
    });

    expect(save).toHaveBeenCalledTimes(1);
  });

  it('run what waits also when a change fails', () => {
    const save = vi.fn();

    expect(() => inOneGo(() => {
      atGoEnd(save);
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
