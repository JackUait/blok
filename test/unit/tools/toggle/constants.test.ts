import { describe, it, expect } from 'vitest';
import { ARROW_STYLES, BODY_PLACEHOLDER_STYLES, CONTENT_STYLES, TOGGLE_CHILDREN_STYLES, TOGGLE_WRAPPER_STYLES } from '../../../../src/tools/toggle/constants';

describe('BODY_PLACEHOLDER_STYLES', () => {
  it('does not contain text-sm (placeholder should match paragraph base font size)', () => {
    expect(BODY_PLACEHOLDER_STYLES).not.toContain('text-sm');
  });

  it('contains leading-[1.5] to match Notion body text line-height', () => {
    expect(BODY_PLACEHOLDER_STYLES).toContain('leading-[1.5]');
  });

  it('takes 9px per side (5px margin + 4px padding) to match the first child, with only the padding under the hover fill', () => {
    expect(BODY_PLACEHOLDER_STYLES).toContain('my-[5px]');
    expect(BODY_PLACEHOLDER_STYLES).toContain('py-[4px]');
    expect(BODY_PLACEHOLDER_STYLES).not.toContain('pt-[8px]');
    expect(BODY_PLACEHOLDER_STYLES).not.toContain('pb-[8px]');
  });

  it('does not contain py-1 (would cause layout shift vs paragraph block)', () => {
    expect(BODY_PLACEHOLDER_STYLES).not.toContain('py-1');
  });

  it('does not contain py-[7px] (missing paragraph margin contribution)', () => {
    expect(BODY_PLACEHOLDER_STYLES).not.toContain('py-[7px]');
  });

  it('starts its text at 30px (ms-6 + px-1.5) to align with the toggle list title text start', () => {
    expect(BODY_PLACEHOLDER_STYLES).toContain('ms-6');
    expect(BODY_PLACEHOLDER_STYLES).toContain('px-1.5');
    expect(BODY_PLACEHOLDER_STYLES).not.toContain('ps-7');
  });

  it('highlights its own box on hover, not the indent under the arrow', () => {
    expect(BODY_PLACEHOLDER_STYLES).toContain('can-hover:hover:bg-fill-row-hover-overlay');
    expect(BODY_PLACEHOLDER_STYLES).toContain('rounded-(--blok-radius-control)');
  });

  it('does not use pl-[1.1em] (body should align with title, not use Notion indent)', () => {
    expect(BODY_PLACEHOLDER_STYLES).not.toContain('pl-[1.1em]');
  });
});

describe('CONTENT_STYLES (Notion alignment)', () => {
  it('uses unitless leading-[1.5] to match Notion line-height', () => {
    expect(CONTENT_STYLES).toContain('leading-[1.5]');
  });
});

describe('TOGGLE_WRAPPER_STYLES (arrow sits on first line)', () => {
  it('aligns children to the start so the arrow stays on the first line of multi-line titles', () => {
    expect(TOGGLE_WRAPPER_STYLES).toContain('items-start');
  });

  it('does NOT use items-center (would vertically center the arrow across all wrapped lines)', () => {
    expect(TOGGLE_WRAPPER_STYLES).not.toContain('items-center');
  });
});

describe('ARROW_STYLES (fixed-size pill, first-line aligned)', () => {
  it('uses a fixed 24px square (h-6 w-6), Notion\'s hover box at every level', () => {
    expect(ARROW_STYLES.split(' ')).toContain('h-6');
    expect(ARROW_STYLES.split(' ')).toContain('w-6');
  });

  it('does NOT size the box with em units (would scale the pill with font-size)', () => {
    expect(ARROW_STYLES).not.toContain('h-[1.5em]');
    expect(ARROW_STYLES).not.toContain('h-[1.3em]');
  });

  it('does NOT apply uniform p-[8px] (vertical padding is replaced by the fixed square)', () => {
    expect(ARROW_STYLES).not.toContain('p-[8px]');
  });

  it('offsets the fixed pill so its center lands on the first line (leading-1.5)', () => {
    expect(ARROW_STYLES).toContain('mt-[calc(0.75em_-_12px)]');
  });

  // Without it the 24px pill makes the row taller than its line and adds to the gap below.
  it('pulls the bottom in by the same amount, so the row is one line tall', () => {
    expect(ARROW_STYLES).toContain('mb-[calc(0.75em_-_12px)]');
  });

  it('starts on the text edge and keeps 4px after the pill, so the title text starts 30px past it', () => {
    expect(ARROW_STYLES.split(' ')).toContain('ms-0.5');
    expect(ARROW_STYLES.split(' ')).toContain('me-1');
  });
});

describe('TOGGLE_CHILDREN_STYLES (title alignment)', () => {
  // The title text starts 30px in (2px + 24px arrow + 4px margin); children start 2px past it, as in Notion.
  it('starts children 32px in and ends them 6px in', () => {
    expect(TOGGLE_CHILDREN_STYLES).toBe('ps-8 pe-1.5');
  });

  it('does not use an em-based indent', () => {
    expect(TOGGLE_CHILDREN_STYLES).not.toContain('pl-[1.1em]');
  });
});
