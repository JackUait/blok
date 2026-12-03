import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, within } from '@testing-library/dom';

import { AskAiInlineTool } from '../../../../src/components/inline-tools/inline-tool-ask-ai';
import { LOOPS } from '../../../../src/components/modules/assistant/character/drawing';
import { PopoverItemType } from '../../../../src/components/utils/popover';
import type { API } from '../../../../types';

const t = (key: string): string => ({
  'assistant.label': 'Ask AI',
  'assistant.actions': 'Suggestions',
}[key] ?? key);

const render = (): HTMLElement => {
  const api = {
    agent: { openAssistant: vi.fn() },
    inlineToolbar: { close: vi.fn() },
    i18n: { t },
  } as unknown as API;
  const item = new AskAiInlineTool({ api }).render();

  if (Array.isArray(item) || !('type' in item) || item.type !== PopoverItemType.Html) {
    throw new Error('expected one html item');
  }

  return item.element;
};

/** Mounts the tool the way the inline popover does: a rule, then the tool's html item. */
const mountAfterRule = (element: HTMLElement): HTMLElement => {
  const rule = document.createElement('div');
  const line = document.createElement('div');
  const item = document.createElement('div');

  rule.setAttribute('data-blok-popover-item-separator', '');
  line.setAttribute('data-blok-popover-item-separator-line', '');
  item.setAttribute('data-blok-popover-item-html', '');
  rule.append(line);
  item.append(element);
  document.body.append(rule, item);

  return line;
};

const skills = (root: HTMLElement): HTMLElement[] => {
  fireEvent.click(within(root).getByRole('menuitem', { name: 'Suggestions' }));

  return [...root.querySelectorAll<HTMLElement>('[data-blok-ask-ai-skill]')];
};

describe('AskAiInlineTool — motion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('marks Ask AI with Blok at 24px, filling the row\'s icon box, with no rose and no light', () => {
    const glyph = render().querySelector('[data-blok-ask-ai-open] [data-blok-ask-ai-glyph]');

    expect(glyph?.querySelectorAll('svg')).toHaveLength(1);
    expect(glyph?.querySelector('svg')?.getAttribute('data-blok-character')).toBe('rest');
    expect(glyph?.querySelector('svg')?.getAttribute('width')).toBe('24');
    // The shared icon box would shrink any svg in it to 20px.
    expect(glyph?.className).not.toContain('w-icon');
    expect(glyph?.querySelector('[data-blok-character-part="doodle"]')?.getAttribute('d')).toBe(LOOPS);
    expect(glyph?.querySelector('[data-blok-assistant-light]')).toBeNull();
    expect(glyph?.querySelector('linearGradient')).toBeNull();
  });

  it('gives each built-in skill its place in the cascade', () => {
    const rows = skills(render());

    expect(rows.map((row) => row.style.getPropertyValue('--blok-ask-ai-index'))).toEqual(['0', '1', '2', '3', '4', '5']);
  });

  it('dresses each skill icon so it acts out its skill on hover, as the bar\'s chips do', () => {
    const rows = skills(render());

    expect(rows.map((row) => row.querySelector('[data-blok-ask-ai-glyph] > svg[data-blok-ask-ai-ink] + svg[data-blok-ask-ai-hue]')?.getAttribute('data-blok-ask-ai-act')))
      .toEqual(['improve', 'proofread', 'shorter', 'longer', 'simplify', 'explain']);
  });

  it('leaves the rule above it unlit', async () => {
    const root = render();
    const line = mountAfterRule(root);

    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(line.hasAttribute('data-blok-ask-ai-seam')).toBe(false);
  });
});
