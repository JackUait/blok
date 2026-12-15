import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import type { Mock } from 'vitest';

import { DATA_ATTR } from '../../../../src/components/constants';
import { IconDisclosure20, IconDisclosure16 } from '../../../../src/components/icons';
import {
  TOGGLE_ATTR,
  TOOL_NAME,
} from '../../../../src/tools/toggle/constants';
import { buildToggleItem, buildArrow } from '../../../../src/tools/toggle/dom-builder';
import type { ArrowTooltip, ToggleDOMBuilderContext } from '../../../../src/tools/toggle/dom-builder';
import { updateArrowState } from '../../../../src/tools/toggle/toggle-lifecycle';

const createDefaultContext = (overrides: Partial<ToggleDOMBuilderContext> = {}): ToggleDOMBuilderContext => ({
  data: { text: 'Hello toggle' },
  readOnly: false,
  isOpen: false,
  keydownHandler: null,
  onArrowClick: vi.fn(),
  onBodyPlaceholderClick: null,
  bodyPlaceholderText: 'Empty toggle. Click or drop blocks inside.',
  ariaLabels: { collapse: 'Collapse', expand: 'Expand' },
  ...overrides,
});

describe('Toggle DOM Builder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('buildToggleItem', () => {
    it('returns wrapper, arrowElement, and contentElement', () => {
      const context = createDefaultContext();
      const result = buildToggleItem(context);

      expect(result.wrapper).toBeInstanceOf(HTMLElement);
      expect(result.arrowElement).toBeInstanceOf(HTMLElement);
      expect(result.contentElement).toBeInstanceOf(HTMLElement);
    });

    it('sets data-blok-tool attribute to toggle on wrapper', () => {
      const context = createDefaultContext();
      const result = buildToggleItem(context);

      expect(result.wrapper.getAttribute(DATA_ATTR.tool)).toBe(TOOL_NAME);
    });

    it('applies BASE_STYLES to wrapper (flex layout is on header row)', () => {
      const context = createDefaultContext();
      const result = buildToggleItem(context);

      const wrapperClasses = result.wrapper.className;
      expect(wrapperClasses).toContain('outline-hidden');
    });

    describe('toggle open state', () => {
      it('sets data-blok-toggle-open="false" when closed', () => {
        const context = createDefaultContext({ isOpen: false });
        const result = buildToggleItem(context);

        expect(result.wrapper.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('false');
      });

      it('sets data-blok-toggle-open="true" when open', () => {
        const context = createDefaultContext({ isOpen: true });
        const result = buildToggleItem(context);

        expect(result.wrapper.getAttribute(TOGGLE_ATTR.toggleOpen)).toBe('true');
      });
    });

    describe('arrow element', () => {
      it('has data-blok-toggle-arrow attribute', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        expect(result.arrowElement.hasAttribute(TOGGLE_ATTR.toggleArrow)).toBe(true);
      });

      it('has role="button" and tabindex="0" for keyboard accessibility', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        expect(result.arrowElement.getAttribute('role')).toBe('button');
        expect(result.arrowElement.getAttribute('tabindex')).toBe('0');
      });

      it('has aria-label "Expand" when closed', () => {
        const context = createDefaultContext({ isOpen: false });
        const result = buildToggleItem(context);

        expect(result.arrowElement.getAttribute('aria-label')).toBe('Expand');
      });

      it('has aria-label "Collapse" when open', () => {
        const context = createDefaultContext({ isOpen: true });
        const result = buildToggleItem(context);

        expect(result.arrowElement.getAttribute('aria-label')).toBe('Collapse');
      });

      it('has aria-expanded="false" when closed', () => {
        const context = createDefaultContext({ isOpen: false });
        const result = buildToggleItem(context);

        expect(result.arrowElement.getAttribute('aria-expanded')).toBe('false');
      });

      it('has aria-expanded="true" when open', () => {
        const context = createDefaultContext({ isOpen: true });
        const result = buildToggleItem(context);

        expect(result.arrowElement.getAttribute('aria-expanded')).toBe('true');
      });

      it('calls onArrowClick on Enter keydown', () => {
        const onArrowClick = vi.fn();
        const context = createDefaultContext({ onArrowClick });
        const result = buildToggleItem(context);

        const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
        result.arrowElement.dispatchEvent(event);

        expect(onArrowClick).toHaveBeenCalledOnce();
      });

      it('calls onArrowClick on Space keydown', () => {
        const onArrowClick = vi.fn();
        const context = createDefaultContext({ onArrowClick });
        const result = buildToggleItem(context);

        const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true });
        result.arrowElement.dispatchEvent(event);

        expect(onArrowClick).toHaveBeenCalledOnce();
      });

      it('prevents default and stops propagation on Enter/Space keydown', () => {
        const onArrowClick = vi.fn();
        const context = createDefaultContext({ onArrowClick });
        const result = buildToggleItem(context);

        const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
        const preventDefault = vi.spyOn(event, 'preventDefault');
        const stopPropagation = vi.spyOn(event, 'stopPropagation');

        result.arrowElement.dispatchEvent(event);

        expect(preventDefault).toHaveBeenCalledOnce();
        expect(stopPropagation).toHaveBeenCalledOnce();
      });

      it('does not call onArrowClick on other key presses', () => {
        const onArrowClick = vi.fn();
        const context = createDefaultContext({ onArrowClick });
        const result = buildToggleItem(context);

        const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true });
        result.arrowElement.dispatchEvent(event);

        expect(onArrowClick).not.toHaveBeenCalled();
      });

      it('has focus-visible styles for keyboard focus indicator', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        expect(result.arrowElement.className).toContain('focus-visible:ring-2');
        expect(result.arrowElement.className).toContain('focus-visible:outline-none');
      });

      it('has aria-hidden="true" on the SVG icon', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        const svg = result.arrowElement.querySelector('svg');
        expect(svg).not.toBeNull();
        expect(svg?.getAttribute('aria-hidden')).toBe('true');
      });

      it('contains the arrow SVG icon', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        expect(result.arrowElement.querySelector('svg')).not.toBeNull();
      });

      // buildArrow stamps an inline transition on the SVG, so compare geometry.
      it('draws the house 16 px disclosure triangle, not a private copy', () => {
        const house = new DOMParser().parseFromString(IconDisclosure16, 'image/svg+xml');
        const result = buildToggleItem(createDefaultContext());
        const svg = result.arrowElement.querySelector('svg');

        expect(svg?.getAttribute('viewBox')).toBe('0 0 16 16');
        expect(svg?.querySelector('path')?.getAttribute('d')).toBe(house.querySelector('path')?.getAttribute('d'));
      });

      it('has no rotation transform on arrow container when closed', () => {
        const context = createDefaultContext({ isOpen: false });
        const result = buildToggleItem(context);

        expect(result.arrowElement.style.transform).toBe('');
      });

      it('has no rotation transform on arrow container when open (rotation is on SVG)', () => {
        const context = createDefaultContext({ isOpen: true });
        const result = buildToggleItem(context);

        expect(result.arrowElement.style.transform).toBe('');
      });

      it('rotates the SVG inside the arrow 90deg when open', () => {
        const context = createDefaultContext({ isOpen: true });
        const result = buildToggleItem(context);

        const svg = result.arrowElement.querySelector('svg') as SVGSVGElement;

        expect(svg.style.transform).toBe('rotate(90deg)');
      });

      it('does not rotate the SVG when closed', () => {
        const context = createDefaultContext({ isOpen: false });
        const result = buildToggleItem(context);

        const svg = result.arrowElement.querySelector('svg') as SVGSVGElement;

        expect(svg.style.transform).toBe('');
      });

      it('has transition-colors on the arrow container for hover effects', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        expect(result.arrowElement.className).toContain('transition-colors');
        expect(result.arrowElement.className).toContain('duration-200');
      });

      it('has transition on the SVG for smooth rotation', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        const svg = result.arrowElement.querySelector('svg') as SVGSVGElement;

        expect(svg.style.transition).toContain('transform');
      });

      it('calls onArrowClick when clicked', () => {
        const onArrowClick = vi.fn();
        const context = createDefaultContext({ onArrowClick });
        const result = buildToggleItem(context);

        result.arrowElement.click();

        expect(onArrowClick).toHaveBeenCalledOnce();
      });

      it('stops event propagation on click', () => {
        const onArrowClick = vi.fn();
        const context = createDefaultContext({ onArrowClick });
        const result = buildToggleItem(context);

        const event = new MouseEvent('click', { bubbles: true });
        const stopPropagation = vi.spyOn(event, 'stopPropagation');

        result.arrowElement.dispatchEvent(event);

        expect(stopPropagation).toHaveBeenCalledOnce();
      });
    });

    describe('content element', () => {
      it('has data-blok-toggle-content attribute', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        expect(result.contentElement.hasAttribute(TOGGLE_ATTR.toggleContent)).toBe(true);
      });

      it('renders text from data', () => {
        const context = createDefaultContext({ data: { text: 'My toggle text' } });
        const result = buildToggleItem(context);

        expect(result.contentElement.innerHTML).toBe('My toggle text');
      });

      it('renders HTML content from data', () => {
        const context = createDefaultContext({ data: { text: '<b>Bold</b> text' } });
        const result = buildToggleItem(context);

        expect(result.contentElement.innerHTML).toBe('<b>Bold</b> text');
      });

      it('has contentEditable="true" when not readOnly', () => {
        const context = createDefaultContext({ readOnly: false });
        const result = buildToggleItem(context);

        expect(result.contentElement.contentEditable).toBe('true');
      });

      it('has contentEditable="false" when readOnly', () => {
        const context = createDefaultContext({ readOnly: true });
        const result = buildToggleItem(context);

        expect(result.contentElement.contentEditable).toBe('false');
      });

      it('attaches keydown handler when provided', () => {
        const keydownHandler = vi.fn();
        const context = createDefaultContext({ keydownHandler });
        const result = buildToggleItem(context);

        const event = new KeyboardEvent('keydown', { key: 'Enter' });
        result.contentElement.dispatchEvent(event);

        expect(keydownHandler).toHaveBeenCalledOnce();
      });

      it('does not attach keydown handler when null', () => {
        const context = createDefaultContext({ keydownHandler: null });
        const result = buildToggleItem(context);

        // Should not throw
        const event = new KeyboardEvent('keydown', { key: 'Enter' });
        result.contentElement.dispatchEvent(event);
      });
    });

    describe('DOM structure', () => {
      it('wrapper contains a header row as first child with flex layout', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);
        const headerRow = result.wrapper.firstElementChild as HTMLElement;

        expect(headerRow).toBeInstanceOf(HTMLElement);
        expect(headerRow.className).toContain('flex');
        // items-start keeps the arrow pinned to the first line of a multi-line title
        // instead of vertically centering it across every wrapped line.
        expect(headerRow.className).toContain('items-start');
        expect(headerRow.className).not.toContain('items-center');
      });

      it('header row contains arrow element as first child', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);
        const headerRow = result.wrapper.firstElementChild as HTMLElement;

        expect(headerRow.firstElementChild).toBe(result.arrowElement);
      });

      it('header row contains content element as second child', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);
        const headerRow = result.wrapper.firstElementChild as HTMLElement;

        expect(headerRow.children[1]).toBe(result.contentElement);
      });

      it('wrapper contains body placeholder as second child', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        expect(result.wrapper.children[1]).toBe(result.bodyPlaceholderElement);
      });

      it('wrapper has exactly three children (header row + body placeholder + child container)', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        expect(result.wrapper.children.length).toBe(3);
      });

      it('body placeholder has correct data attribute', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        expect(result.bodyPlaceholderElement.hasAttribute(TOGGLE_ATTR.toggleBodyPlaceholder)).toBe(true);
      });

      // It stands in for the first child, so hovering it shows no block toolbar.
      it('body placeholder is marked as a stand-in for the first child block', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        expect(result.bodyPlaceholderElement.hasAttribute('data-blok-child-stand-in')).toBe(true);
      });

      it('body placeholder has correct text content', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        expect(result.bodyPlaceholderElement.textContent).toBe('Empty toggle. Click or drop blocks inside.');
      });

      it('body placeholder starts hidden', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        expect(result.bodyPlaceholderElement.classList.contains('hidden')).toBe(true);
      });

      it('body placeholder calls onBodyPlaceholderClick when clicked', () => {
        const onBodyPlaceholderClick = vi.fn();
        const context = createDefaultContext({ onBodyPlaceholderClick });
        const result = buildToggleItem(context);

        result.bodyPlaceholderElement.click();

        expect(onBodyPlaceholderClick).toHaveBeenCalledOnce();
      });
    });

    describe('empty state', () => {
      it('marks wrapper data-blok-toggle-empty="true" by default (no children yet)', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        expect(result.wrapper.getAttribute(TOGGLE_ATTR.toggleEmpty)).toBe('true');
      });

      it('hollows the triangle of an empty toggle and keeps its ink', () => {
        const context = createDefaultContext();
        const result = buildToggleItem(context);

        expect(result.arrowElement.className).toContain('in-data-[blok-toggle-empty=true]:[&_path]:fill-none');
        expect(result.arrowElement.className).not.toMatch(/(^|\s)(in-data-\[blok-toggle-empty=true\]:)?text-text-(soft|off-overlay|faint)(\s|$)/);
      });

      it('draws the triangle filled and stroked in the text ink', () => {
        const path = buildToggleItem(createDefaultContext()).arrowElement.querySelector('svg path');

        expect(path?.getAttribute('fill')).toBe('currentColor');
        expect(path?.getAttribute('stroke')).toBe('currentColor');
      });
    });
  });

  describe('buildArrow', () => {
    it('does not set contentEditable by default', () => {
      const arrow = buildArrow(false, vi.fn());

      // By default, contentEditable should be 'inherit' (the browser default)
      expect(arrow.contentEditable).not.toBe('false');
    });

    it('sets contentEditable to "false" when contentEditableFalse option is true', () => {
      const arrow = buildArrow(false, vi.fn(), { contentEditableFalse: true });

      expect(arrow.contentEditable).toBe('false');
    });

    it('has data-blok-mutation-free="true" to prevent mutation observer loops', () => {
      const arrow = buildArrow(false, vi.fn());

      expect(arrow.getAttribute('data-blok-mutation-free')).toBe('true');
    });
  });

  describe('arrow clickability affordance', () => {
    it('shows the triangle at a fixed 16 px by default', () => {
      const arrow = buildArrow(false, vi.fn());

      expect(arrow.className).toContain('[&>svg]:size-4');
      expect(arrow.className).not.toContain('clamp(');
    });

    it('shows the 20-unit triangle at a fixed 20 px when asked', () => {
      const house = new DOMParser().parseFromString(IconDisclosure20, 'image/svg+xml');
      const arrow = buildArrow(false, vi.fn(), { iconSize: 20 });
      const svg = arrow.querySelector('svg');

      expect(svg?.getAttribute('viewBox')).toBe('0 0 20 20');
      expect(svg?.querySelector('path')?.getAttribute('d')).toBe(house.querySelector('path')?.getAttribute('d'));
      expect(arrow.className).toContain('[&>svg]:size-5');
      expect(arrow.className).not.toContain('[&>svg]:size-4');
    });

    it('shows the 20-unit triangle at 24 px with its line held at 1.25 px', () => {
      const arrow = buildArrow(false, vi.fn(), { iconSize: 24 });

      expect(arrow.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 20 20');
      expect(arrow.className).toContain('[&>svg]:size-6');
      expect(arrow.className).toContain('[&>svg_[stroke-width]]:[stroke-width:1.0417px]');
      expect(arrow.className).not.toContain('[&>svg]:size-4');
    });

    it('reveals the hover pill when the pointer is anywhere over the title row', () => {
      const arrow = buildArrow(false, vi.fn());

      expect(arrow.className).toContain('can-hover:group-hover/toggle-row:bg-fill-hover-overlay');
    });

    it('marks the header row as the hover group for the arrow reveal', () => {
      const result = buildToggleItem(createDefaultContext());
      const headerRow = result.arrowElement.parentElement;

      expect(headerRow?.className).toContain('group/toggle-row');
    });

    describe('tooltip', () => {
      const createTooltip = (): { show: Mock<ArrowTooltip['show']>; hide: Mock<ArrowTooltip['hide']> } => ({
        show: vi.fn<ArrowTooltip['show']>(),
        hide: vi.fn<ArrowTooltip['hide']>(),
      });

      it('shows the current aria-label on mouseenter', () => {
        const tooltip = createTooltip();
        const arrow = buildArrow(false, vi.fn(), { tooltip });

        arrow.dispatchEvent(new MouseEvent('mouseenter'));

        expect(tooltip.show).toHaveBeenCalledWith(arrow, 'Expand');
      });

      it('shows the updated label after the toggle state changes', () => {
        const tooltip = createTooltip();
        const arrow = buildArrow(false, vi.fn(), { tooltip });

        updateArrowState(arrow, document.createElement('div'), true);
        arrow.dispatchEvent(new MouseEvent('mouseenter'));

        expect(tooltip.show).toHaveBeenCalledWith(arrow, 'Collapse');
      });

      it('hides on mouseleave', () => {
        const tooltip = createTooltip();
        const arrow = buildArrow(false, vi.fn(), { tooltip });

        arrow.dispatchEvent(new MouseEvent('mouseenter'));
        arrow.dispatchEvent(new MouseEvent('mouseleave'));

        expect(tooltip.hide).toHaveBeenCalled();
      });

      it('hides when the arrow is clicked', () => {
        const tooltip = createTooltip();
        const arrow = buildArrow(false, vi.fn(), { tooltip });

        arrow.dispatchEvent(new MouseEvent('mouseenter'));
        arrow.dispatchEvent(new MouseEvent('click'));

        expect(tooltip.hide).toHaveBeenCalled();
      });

      it('does not wire the tooltip when the arrow is inert (no onArrowClick)', () => {
        const tooltip = createTooltip();
        const arrow = buildArrow(false, null, { tooltip });

        arrow.dispatchEvent(new MouseEvent('mouseenter'));

        expect(tooltip.show).not.toHaveBeenCalled();
      });

      it('threads the tooltip from the buildToggleItem context', () => {
        const tooltip = createTooltip();
        const result = buildToggleItem(createDefaultContext({ tooltip }));

        result.arrowElement.dispatchEvent(new MouseEvent('mouseenter'));

        expect(tooltip.show).toHaveBeenCalledWith(result.arrowElement, 'Expand');
      });
    });
  });
});
