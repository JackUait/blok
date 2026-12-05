import { describe, it, expect } from 'vitest';
import { applyTypography } from './typography';

const NBSP = '\u00A0';

describe('applyTypography', () => {
  it('returns plain text unchanged when no rules apply', () => {
    expect(applyTypography('hello world example')).toBe('hello world example');
  });

  it('leaves an empty string untouched', () => {
    expect(applyTypography('')).toBe('');
  });

  it('binds a number to the unit/word that follows it', () => {
    expect(applyTypography('install in 5 minutes')).toBe(`install in${NBSP}5${NBSP}minutes`);
  });

  it('puts a non-breaking space before an em dash', () => {
    expect(applyTypography('Blok — block editor')).toBe(`Blok${NBSP}— block editor`);
  });

  it('does not collapse existing non-breaking spaces', () => {
    expect(applyTypography(`a${NBSP}b`)).toBe(`a${NBSP}b`);
  });

  it('binds short words (the, a, an, to, of, in, on) to the following word', () => {
    expect(applyTypography('the editor is a tool to use')).toBe(
      `the${NBSP}editor is${NBSP}a${NBSP}tool to${NBSP}use`,
    );
  });

  it('binds the article at the start of a string', () => {
    expect(applyTypography('A block editor')).toBe(`A${NBSP}block editor`);
  });

  it('is case-insensitive when matching short words', () => {
    expect(applyTypography('Of course')).toBe(`Of${NBSP}course`);
  });

  it('does not bind longer words that merely start with a short word', () => {
    expect(applyTypography('theme inert')).toBe('theme inert');
  });
});
