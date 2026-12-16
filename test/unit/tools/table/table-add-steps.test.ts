import { describe, it, expect } from 'vitest';
import { columnSteps, rowSteps } from '../../../../src/tools/table/table-add-steps';

describe('table add steps (Notion)', () => {
  it('adds a row per 32px after an 8px dead zone', () => {
    expect(rowSteps(8)).toBe(0);
    expect(rowSteps(10)).toBe(1);
    expect(rowSteps(40)).toBe(1);
    expect(rowSteps(45)).toBe(2);
    expect(rowSteps(75)).toBe(3);
    expect(rowSteps(105)).toBe(4);
  });

  it('removes a row per 32px after the same dead zone', () => {
    expect(rowSteps(-8)).toBe(0);
    expect(rowSteps(-9)).toBe(-1);
    expect(rowSteps(-40)).toBe(-1);
    expect(rowSteps(-41)).toBe(-2);
  });

  it('adds a column per 120px after a 30px dead zone', () => {
    expect(columnSteps(30)).toBe(0);
    expect(columnSteps(35)).toBe(1);
    expect(columnSteps(130)).toBe(1);
    expect(columnSteps(150)).toBe(1);
    expect(columnSteps(151)).toBe(2);
  });

  it('removes a column per 120px after the same dead zone', () => {
    expect(columnSteps(-30)).toBe(0);
    expect(columnSteps(-31)).toBe(-1);
    expect(columnSteps(-150)).toBe(-1);
    expect(columnSteps(-151)).toBe(-2);
  });
});
