// test/unit/tools/callout/dom-builder.test.ts

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TOGGLE_ATTR } from '../../../../src/tools/toggle/constants';

describe('buildCalloutDOM', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('returns wrapper, emojiButton, and childContainer', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');
    const result = buildCalloutDOM({ emoji: '💡', readOnly: false, addEmojiLabel: 'Add emoji' });

    expect(result.wrapper).toBeInstanceOf(HTMLElement);
    expect(result.emojiButton).toBeInstanceOf(HTMLButtonElement);
    expect(result.childContainer).toBeInstanceOf(HTMLElement);
    expect(result).not.toHaveProperty('textElement');
    expect(result).not.toHaveProperty('dragZone');
  });

  it('is no stop for Tab while it has no icon, so has no width', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');

    expect(buildCalloutDOM({ emoji: '', readOnly: false, addEmojiLabel: 'Add emoji' }).emojiButton.tabIndex).toBe(-1);
    expect(buildCalloutDOM({ emoji: '💡', readOnly: false, addEmojiLabel: 'Add emoji' }).emojiButton.tabIndex).toBe(0);
  });

  it('drags the callout from a press on its card padding, as Notion', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');
    const { wrapper } = buildCalloutDOM({ emoji: '💡', readOnly: false, addEmojiLabel: 'Add emoji' });

    expect(wrapper).toHaveAttribute('data-blok-drag-surface');
  });

  it('shows a text cursor over its card padding while editing, as Notion; none in read-only', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');

    expect(buildCalloutDOM({ emoji: '💡', readOnly: false, addEmojiLabel: 'Add emoji' }).wrapper).toHaveClass('cursor-text');
    expect(buildCalloutDOM({ emoji: '💡', readOnly: true, addEmojiLabel: 'Add emoji' }).wrapper).not.toHaveClass('cursor-text');
  });

  it('keeps the text cursor off its child blocks, so they keep their own', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');

    expect(buildCalloutDOM({ emoji: '💡', readOnly: false, addEmojiLabel: 'Add emoji' }).childContainer).toHaveClass('cursor-auto');
    // Read-only has no text cursor to undo, and the static view renders no such class.
    expect(buildCalloutDOM({ emoji: '💡', readOnly: true, addEmojiLabel: 'Add emoji' }).childContainer).not.toHaveClass('cursor-auto');
  });

  it('wrapper is a flex row with emoji and childContainer as direct children', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');
    const { wrapper, emojiButton, childContainer } = buildCalloutDOM({ emoji: '💡', readOnly: false, addEmojiLabel: 'Add emoji' });

    expect(wrapper.children).toHaveLength(2);
    expect(wrapper.children[0]).toBe(emojiButton);
    expect(wrapper.children[1]).toBe(childContainer);
  });

  it('wrapper does not include a legacy [data-callout-drag-zone] element', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');
    const { wrapper } = buildCalloutDOM({ emoji: '💡', readOnly: false, addEmojiLabel: 'Add emoji' });

    expect(wrapper.querySelector('[data-callout-drag-zone]')).toBeNull();
  });

  it('child container has data-blok-toggle-children attribute', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');
    const { childContainer } = buildCalloutDOM({ emoji: '💡', readOnly: false, addEmojiLabel: 'Add emoji' });

    expect(childContainer.hasAttribute(TOGGLE_ATTR.toggleChildren)).toBe(true);
  });

  it('child container has data-blok-mutation-free attribute', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');
    const { childContainer } = buildCalloutDOM({ emoji: '💡', readOnly: false, addEmojiLabel: 'Add emoji' });

    expect(childContainer.getAttribute('data-blok-mutation-free')).toBe('true');
  });

  it('emoji button is disabled in readOnly mode', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');
    const { emojiButton } = buildCalloutDOM({ emoji: '💡', readOnly: true, addEmojiLabel: 'Add emoji' });

    expect(emojiButton.disabled).toBe(true);
  });

  it('emoji button aria-label = addEmojiLabel when emoji is empty', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');
    const { emojiButton } = buildCalloutDOM({ emoji: '', readOnly: false, addEmojiLabel: 'Add emoji' });

    expect(emojiButton.getAttribute('aria-label')).toBe('Add emoji');
  });

  it('emoji button aria-label names the action, with the emoji as trailing detail', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');
    const { emojiButton } = buildCalloutDOM({
      emoji: '💡',
      readOnly: false,
      addEmojiLabel: 'Add emoji',
      editEmojiLabel: 'Edit icon',
    });

    // Naming it "💡" announced the button as "light bulb" — the glyph, never the
    // action. Screen reader and voice-control users got no way to know it opens
    // the icon picker.
    expect(emojiButton.getAttribute('aria-label')).toBe('Edit icon 💡');
  });

  it('emoji button falls back to the add label when no edit label is supplied', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');
    const { emojiButton } = buildCalloutDOM({ emoji: '💡', readOnly: false, addEmojiLabel: 'Add emoji' });

    expect(emojiButton.getAttribute('aria-label')).toBe('Add emoji 💡');
  });

  it('emoji sizes relative to the callout text: Notion\'s 16.8px at a 16px callout', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');
    const { emojiFace } = buildCalloutDOM({ emoji: '💡', readOnly: false, addEmojiLabel: 'Add emoji' });

    // em, not rem: as `rem` the emoji ignored `style.fontSize.callout`.
    expect(emojiFace.className).toContain('text-[1.05em]');
  });

  it('emoji button aligns to start of first line', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');
    const { emojiButton } = buildCalloutDOM({ emoji: '💡', readOnly: false, addEmojiLabel: 'Add emoji' });

    /**
     * The emoji's centre sits at `padding-top + 0.75em`; the body text's first
     * line centre sits at `--blok-block-padding-top + 0.75em` (its `blok-block`
     * padding and its `leading-[1.5]` line box). The em halves cancel, so the
     * button must take the SAME block-rhythm padding as the paragraph — a value
     * that deliberately does not scale with the font. Scaling it instead put the
     * emoji 3px off centre at 0.8x.
     */
    expect(emojiButton.className).toContain('pt-[var(--blok-block-padding-top,7px)]');
    expect(emojiButton.className).toContain('pb-[var(--blok-block-padding-bottom,7px)]');
    expect(emojiButton.className).toContain('flex-shrink-0');
  });

  it('sizes the emoji button as one text line plus that padding, so nothing is pinned to one font size', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');
    const { emojiButton } = buildCalloutDOM({ emoji: '💡', readOnly: false, addEmojiLabel: 'Add emoji' });

    // The button keeps the text's font, so 1.5em is the text's line box: 38px at 16px.
    expect(emojiButton.className).toContain(
      'h-[calc(1.5em+var(--blok-block-padding-top,7px)+var(--blok-block-padding-bottom,7px))]'
    );
  });

  it('childContainer fills remaining space', async () => {
    const { buildCalloutDOM } = await import('../../../../src/tools/callout/dom-builder');
    const { childContainer } = buildCalloutDOM({ emoji: '💡', readOnly: false, addEmojiLabel: 'Add emoji' });

    expect(childContainer.className).toContain('flex-1');
    expect(childContainer.className).toContain('min-w-0');
  });
});
