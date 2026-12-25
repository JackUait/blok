import type { Meta, StoryObj } from '@storybook/html-vite';
import { waitFor, expect } from 'storybook/test';

import { Marker } from '../tools';

import { createEditorContainer, defaultTools, simulateClick, waitForToolbar, selectTextInBlock, waitForPointerEvents, waitForInlineToolbarOpen } from './helpers';
import type { EditorFactoryOptions } from './helpers';

import type { OutputData } from '@/types';


interface MarkerColorArgs extends EditorFactoryOptions {
  minHeight: number;
  data: OutputData | undefined;
}

// ---------------------------------------------------------------------------
//  Tools configuration — include the marker inline tool
// ---------------------------------------------------------------------------

const markerTools = {
  ...defaultTools,
  marker: Marker,
};

const createEditor = (args: MarkerColorArgs): HTMLElement =>
  createEditorContainer({ ...args, tools: markerTools });

// ---------------------------------------------------------------------------
//  Color presets (mirrors src/components/shared/color-presets.ts)
// ---------------------------------------------------------------------------

interface Preset {
  name: string;
  text: string;
  bg: string;
}

// Stored preset colors are a compatibility surface; structural rules still run.
const SERIALIZED_COLOR_A11Y = {
  a11y: {
    config: {
      rules: [{ id: 'color-contrast', enabled: false }],
    },
  },
};

const PRESETS: Preset[] = [
  { name: 'gray', text: '#787774', bg: '#f1f1ef' },
  { name: 'brown', text: '#9f6b53', bg: '#f4eeee' },
  { name: 'orange', text: '#d9730d', bg: '#fbecdd' },
  { name: 'yellow', text: '#cb9b00', bg: '#fbf3db' },
  { name: 'green', text: '#448361', bg: '#edf3ec' },
  { name: 'teal', text: '#2b9a8f', bg: '#e4f5f3' },
  { name: 'blue', text: '#337ea9', bg: '#e7f3f8' },
  { name: 'purple', text: '#9065b0', bg: '#f6f3f9' },
  { name: 'pink', text: '#c14c8a', bg: '#f9f0f5' },
  { name: 'red', text: '#d44c47', bg: '#fdebec' },
];

// ---------------------------------------------------------------------------
//  Mark-HTML helpers
// ---------------------------------------------------------------------------

/** Wrap `label` in a text-color-only mark. */
const textMark = (hex: string, label: string): string =>
  `<mark style="color: ${hex}; background-color: transparent">${label}</mark>`;

/** Wrap `label` in a background-color mark. */
const bgMark = (hex: string, label: string): string =>
  `<mark style="background-color: ${hex}">${label}</mark>`;

/** Wrap `label` in a dual-color (text + background) mark. */
const dualMark = (textHex: string, bgHex: string, label: string): string =>
  `<mark style="color: ${textHex}; background-color: ${bgHex}">${label}</mark>`;

// ---------------------------------------------------------------------------
//  Meta
// ---------------------------------------------------------------------------

const meta: Meta<MarkerColorArgs> = {
  title: 'Components/Marker Colors',
  tags: ['autodocs'],
  args: {
    minHeight: 200,
    data: undefined,
  },
  render: createEditor,
};

export default meta;


type Story = StoryObj<MarkerColorArgs>;

// ---------------------------------------------------------------------------
//  Interaction constants & helpers
// ---------------------------------------------------------------------------

const BLOCK_TESTID = '[data-blok-testid="block-wrapper"]';
const INLINE_TOOLBAR_TESTID = '[data-blok-testid="inline-toolbar"]';
const CONTENTEDITABLE_SELECTOR = '[contenteditable="true"]';
const MARKER_TOOL_SELECTOR = '[data-blok-item-name="marker"]';
const MARKER_PICKER_SELECTOR = '[data-blok-testid="marker-picker"]';
const MARKER_TILE_SELECTOR = '[data-blok-testid="marker-tile"]';
const MARKER_COLOR_SWATCH_SELECTOR = '[data-blok-testid^="marker-swatch-color-"]';
const MARKER_BG_SWATCH_SELECTOR = '[data-blok-testid^="marker-swatch-background-color-"]';
const TIMEOUT_INIT = { timeout: 5000 };
const TIMEOUT_ACTION = { timeout: 5000 };

/**
 * Shared helper: waits for the editor to initialize, selects text in the
 * first block's contenteditable, opens the inline toolbar, then clicks the
 * marker tool to reveal the color picker.
 */
const openMarkerPicker = async (canvasElement: HTMLElement): Promise<void> => {
  // 1. Wait for the editor block to appear
  await waitFor(
    () => {
      const block = canvasElement.querySelector(BLOCK_TESTID);

      expect(block).toBeInTheDocument();
    },
    TIMEOUT_INIT
  );

  // 2. Wait for toolbar initialization via requestIdleCallback
  await waitForToolbar(canvasElement);

  // 3. Select text in the first block's contenteditable
  const block = canvasElement.querySelector(BLOCK_TESTID);
  const contentEditable = block?.querySelector(CONTENTEDITABLE_SELECTOR);

  if (contentEditable) {
    simulateClick(contentEditable);

    const range = document.createRange();

    // Select the first text node directly — more reliable in headless Chromium
    const textNode = contentEditable.firstChild;

    if (textNode?.nodeType === Node.TEXT_NODE && textNode.textContent) {
      range.setStart(textNode, 0);
      range.setEnd(textNode, textNode.textContent.length);
    } else {
      range.selectNodeContents(contentEditable);
    }

    const selection = window.getSelection();

    selection?.removeAllRanges();
    selection?.addRange(range);

    (contentEditable as HTMLElement).focus();

    // 4. Dispatch selectionchange event
    document.dispatchEvent(new Event('selectionchange'));
  }

  // 5. Wait for debounced selection handler (180ms) plus popover creation
  await new Promise((resolve) => setTimeout(resolve, 300));

  // 6. Wait for inline toolbar to be fully open (with popover content)
  await waitForInlineToolbarOpen();

  // 7. Wait for pointer events on the popover container
  await waitForPointerEvents(`${INLINE_TOOLBAR_TESTID} [data-blok-testid="popover-container"]`);

  // Small delay for CSS animation to complete
  await new Promise((resolve) => setTimeout(resolve, 150));

  // 8. Click the marker tool to open the picker
  const markerTool = document.querySelector(MARKER_TOOL_SELECTOR);

  expect(markerTool).toBeInTheDocument();

  if (markerTool) {
    simulateClick(markerTool);
  }

  // 9. Wait for the picker element to appear
  await waitFor(
    () => {
      const picker = document.querySelector(MARKER_PICKER_SELECTOR);

      expect(picker).toBeInTheDocument();
    },
    TIMEOUT_ACTION
  );
};

// ---------------------------------------------------------------------------
//  Interaction data fixtures
// ---------------------------------------------------------------------------

/** Plain text paragraph for picker interaction tests. */
const pickerData: OutputData = {
  time: Date.now(),
  version: '1.0.0',
  blocks: [
    {
      id: 'picker-block-1',
      type: 'paragraph',
      data: { text: 'Select this text to open the marker color picker.' },
    },
  ],
};

/** Paragraph with pre-applied red text color for active-swatch tests. */
const preColoredTextData: OutputData = {
  time: Date.now(),
  version: '1.0.0',
  blocks: [
    {
      id: 'pre-color-text-1',
      type: 'paragraph',
      data: {
        text: '<mark style="color: #d44c47; background-color: transparent">Red colored text</mark>',
      },
    },
  ],
};

/** Paragraph with pre-applied orange background color for active-swatch tests. */
const preColoredBgData: OutputData = {
  time: Date.now(),
  version: '1.0.0',
  blocks: [
    {
      id: 'pre-color-bg-1',
      type: 'paragraph',
      data: {
        text: '<mark style="background-color: #fbecdd">Orange highlighted text</mark>',
      },
    },
  ],
};

// ---------------------------------------------------------------------------
//  Static stories
// ---------------------------------------------------------------------------

/**
 * Single paragraph showing all 10 text-color presets.
 * Each color name is rendered with its corresponding foreground hex value.
 */
export const AllTextColors: Story = {
  parameters: SERIALIZED_COLOR_A11Y,
  args: {
    data: {
      time: Date.now(),
      version: '1.0.0',
      blocks: [
        {
          id: 'text-colors-1',
          type: 'paragraph',
          data: {
            text: PRESETS.map((p) => textMark(p.text, p.name)).join(' '),
          },
        },
      ],
    },
  },
};

/**
 * Single paragraph showing all 10 background-color presets.
 * Each color name is highlighted with its corresponding background hex value.
 */
export const AllBackgroundColors: Story = {
  args: {
    data: {
      time: Date.now(),
      version: '1.0.0',
      blocks: [
        {
          id: 'bg-colors-1',
          type: 'paragraph',
          data: {
            text: PRESETS.map((p) => bgMark(p.bg, p.name)).join(' '),
          },
        },
      ],
    },
  },
};

/**
 * Ten paragraphs — one per preset — each showing the same-preset text + background
 * combo applied to a full sentence.
 */
export const DualColorMatrix: Story = {
  parameters: SERIALIZED_COLOR_A11Y,
  args: {
    data: {
      time: Date.now(),
      version: '1.0.0',
      blocks: PRESETS.map((p) => ({
        id: `dual-${p.name}`,
        type: 'paragraph',
        data: {
          text: dualMark(
            p.text,
            p.bg,
            `This sentence uses the ${p.name} preset with text and background color.`
          ),
        },
      })),
    },
  },
};

/**
 * Bold text rendered with each of the 10 text-color presets.
 * Verifies that marker styles compose correctly with the bold inline tool.
 */
export const ColorWithBold: Story = {
  parameters: SERIALIZED_COLOR_A11Y,
  args: {
    data: {
      time: Date.now(),
      version: '1.0.0',
      blocks: [
        {
          id: 'bold-colors-1',
          type: 'paragraph',
          data: {
            text: PRESETS.map(
              (p) => textMark(p.text, `<strong>Bold ${p.name}</strong>`)
            ).join(' '),
          },
        },
      ],
    },
  },
};

/**
 * Italic text rendered with each of the 10 text-color presets.
 * Verifies that marker styles compose correctly with the italic inline tool.
 */
export const ColorWithItalic: Story = {
  parameters: SERIALIZED_COLOR_A11Y,
  args: {
    data: {
      time: Date.now(),
      version: '1.0.0',
      blocks: [
        {
          id: 'italic-colors-1',
          type: 'paragraph',
          data: {
            text: PRESETS.map(
              (p) => textMark(p.text, `<em>Italic ${p.name}</em>`)
            ).join(' '),
          },
        },
      ],
    },
  },
};

/**
 * Linked text rendered with each of the 10 text-color presets.
 * Verifies that marker styles compose correctly with link formatting.
 */
export const ColorWithLink: Story = {
  args: {
    data: {
      time: Date.now(),
      version: '1.0.0',
      blocks: [
        {
          id: 'link-colors-1',
          type: 'paragraph',
          data: {
            text: PRESETS.map(
              (p) => textMark(p.text, `<a href="#">Link ${p.name}</a>`)
            ).join(' '),
          },
        },
      ],
    },
  },
};

/**
 * Ten paragraphs showing colored text within plain surrounding text.
 * Verifies visual rendering when only a word mid-sentence is colored.
 */
export const PartialTextColor: Story = {
  parameters: SERIALIZED_COLOR_A11Y,
  args: {
    data: {
      time: Date.now(),
      version: '1.0.0',
      blocks: PRESETS.map((p) => ({
        id: `partial-${p.name}`,
        type: 'paragraph',
        data: {
          text: `The word ${textMark(p.text, p.name)} appears mid-sentence with surrounding plain text.`,
        },
      })),
    },
  },
};

// ---------------------------------------------------------------------------
//  PICKER UI — Interaction stories with play functions
// ---------------------------------------------------------------------------

/**
 * Opens the marker picker on the Text tab and verifies its grid holds
 * exactly 10 swatches (Default + 9 presets).
 */
export const PickerTextTab: Story = {
  args: {
    data: pickerData,
  },
  parameters: {
    chromatic: { delay: 500 },
  },
  play: async ({ canvasElement, step }) => {
    await step('Open marker picker on text tab', async () => {
      await openMarkerPicker(canvasElement);

      await waitFor(
        () => {
          const swatches = document.querySelectorAll(MARKER_COLOR_SWATCH_SELECTOR);

          expect(swatches?.length).toBe(10);
        },
        TIMEOUT_ACTION
      );
    });
  },
};

/**
 * Opens the marker picker and verifies the Background section is visible
 * beside Text and holds exactly 10 swatches (Default + 9 presets).
 */
export const PickerBackgroundSection: Story = {
  args: {
    data: pickerData,
  },
  parameters: {
    chromatic: { delay: 500 },
  },
  play: async ({ canvasElement, step }) => {
    await step('Open marker picker and verify background section', async () => {
      await openMarkerPicker(canvasElement);

      await waitFor(
        () => {
          const section = document.querySelector('[data-blok-testid="marker-section-background-color"]');

          expect(section).toBeVisible();

          const swatches = document.querySelectorAll(MARKER_BG_SWATCH_SELECTOR);

          expect(swatches?.length).toBe(10);
        },
        TIMEOUT_ACTION
      );
    });
  },
};

/**
 * Opens the marker picker and verifies the "Default" swatch is visible.
 */
export const PickerDefaultButton: Story = {
  args: {
    data: pickerData,
  },
  parameters: {
    chromatic: { delay: 500 },
  },
  play: async ({ canvasElement, step }) => {
    await step('Open marker picker and verify default button', async () => {
      await openMarkerPicker(canvasElement);

      await waitFor(
        () => {
          const defaultBtn = document.querySelector('[data-blok-testid="marker-swatch-color-default"]');

          expect(defaultBtn).toBeInTheDocument();
        },
        TIMEOUT_ACTION
      );
    });
  },
};

/**
 * Opens the marker picker on uncolored text and verifies no Text row
 * other than Default is marked as picked.
 */
export const PickerNoActiveSwatch: Story = {
  args: {
    data: pickerData,
  },
  parameters: {
    chromatic: { delay: 500 },
  },
  play: async ({ canvasElement, step }) => {
    await step('Open marker picker and verify no active swatch', async () => {
      await openMarkerPicker(canvasElement);

      await waitFor(
        () => {
          const swatches = document.querySelectorAll(MARKER_COLOR_SWATCH_SELECTOR);

          expect(swatches?.length).toBe(10);

          swatches?.forEach((swatch) => {
            // Default is the picked row when no color is set.
            if (swatch.getAttribute('data-blok-testid')?.endsWith('-default')) {
              return;
            }

            expect(swatch).toHaveAttribute('aria-pressed', 'false');
          });
        },
        TIMEOUT_ACTION
      );
    });
  },
};

/**
 * Selects pre-colored red text, opens the marker picker, and verifies the
 * red row is marked as picked: aria-pressed and a line around its tile.
 */
export const PickerActiveTextSwatch: Story = {
  args: {
    data: preColoredTextData,
  },
  parameters: {
    chromatic: { delay: 500 },
  },
  play: async ({ canvasElement, step }) => {
    await step('Select pre-colored text and open picker', async () => {
      // Wait for the editor block to appear
      await waitFor(
        () => {
          const block = canvasElement.querySelector(BLOCK_TESTID);

          expect(block).toBeInTheDocument();
        },
        TIMEOUT_INIT
      );

      // Wait for toolbar initialization
      await waitForToolbar(canvasElement);

      // Select the <mark> element text
      const block = canvasElement.querySelector(BLOCK_TESTID);

      if (block) {
        await selectTextInBlock(block, 'mark');
      }

      // Wait for inline toolbar to be fully open (with popover content)
      await waitForInlineToolbarOpen();

      // Wait for pointer events on the popover container
      await waitForPointerEvents(`${INLINE_TOOLBAR_TESTID} [data-blok-testid="popover-container"]`);

      // Small delay for CSS animation to complete
      await new Promise((resolve) => setTimeout(resolve, 150));

      // Click the marker tool to open the picker
      const markerTool = document.querySelector(MARKER_TOOL_SELECTOR);

      expect(markerTool).toBeInTheDocument();

      if (markerTool) {
        simulateClick(markerTool);
      }

      // Wait for the picker
      await waitFor(
        () => {
          const picker = document.querySelector(MARKER_PICKER_SELECTOR);

          expect(picker).toBeInTheDocument();
        },
        TIMEOUT_ACTION
      );

      await waitFor(
        () => {
          const redSwatch = document.querySelector('[data-blok-testid="marker-swatch-color-red"]');

          expect(redSwatch).toHaveAttribute('aria-pressed', 'true');
          expect(redSwatch?.querySelector(MARKER_TILE_SELECTOR)).toBeVisible();
          expect(redSwatch?.querySelector(MARKER_TILE_SELECTOR)).toHaveStyle({ outlineStyle: 'solid' });
          expect(document.querySelector(`[data-blok-testid="marker-swatch-color-default"] ${MARKER_TILE_SELECTOR}`)).toHaveStyle({ outlineStyle: 'none' });
        },
        TIMEOUT_ACTION
      );
    });
  },
};

/**
 * Selects pre-colored orange background text, opens the marker picker,
 * and verifies the orange background row is marked as picked: aria-pressed
 * and a line around its tile.
 */
export const PickerActiveBackgroundSwatch: Story = {
  args: {
    data: preColoredBgData,
  },
  parameters: {
    chromatic: { delay: 500 },
  },
  play: async ({ canvasElement, step }) => {
    await step('Select pre-colored background text and open picker', async () => {
      // Wait for the editor block to appear
      await waitFor(
        () => {
          const block = canvasElement.querySelector(BLOCK_TESTID);

          expect(block).toBeInTheDocument();
        },
        TIMEOUT_INIT
      );

      // Wait for toolbar initialization
      await waitForToolbar(canvasElement);

      // Select the <mark> element text
      const block = canvasElement.querySelector(BLOCK_TESTID);

      if (block) {
        await selectTextInBlock(block, 'mark');
      }

      // Wait for inline toolbar to be fully open (with popover content)
      await waitForInlineToolbarOpen();

      // Wait for pointer events on the popover container
      await waitForPointerEvents(`${INLINE_TOOLBAR_TESTID} [data-blok-testid="popover-container"]`);

      // Small delay for CSS animation to complete
      await new Promise((resolve) => setTimeout(resolve, 150));

      // Click the marker tool to open the picker
      const markerTool = document.querySelector(MARKER_TOOL_SELECTOR);

      expect(markerTool).toBeInTheDocument();

      if (markerTool) {
        simulateClick(markerTool);
      }

      // Wait for the picker
      await waitFor(
        () => {
          const picker = document.querySelector(MARKER_PICKER_SELECTOR);

          expect(picker).toBeInTheDocument();
        },
        TIMEOUT_ACTION
      );

      await waitFor(
        () => {
          const orangeSwatch = document.querySelector('[data-blok-testid="marker-swatch-background-color-orange"]');

          expect(orangeSwatch).toHaveAttribute('aria-pressed', 'true');
          expect(orangeSwatch?.querySelector(MARKER_TILE_SELECTOR)).toBeVisible();
          expect(orangeSwatch?.querySelector(MARKER_TILE_SELECTOR)).toHaveStyle({ outlineStyle: 'solid' });
          expect(document.querySelector(`[data-blok-testid="marker-swatch-background-color-default"] ${MARKER_TILE_SELECTOR}`)).toHaveStyle({ outlineStyle: 'none' });
        },
        TIMEOUT_ACTION
      );
    });
  },
};

/**
 * Selects pre-colored text and verifies the marker tool button shows its
 * active state (data-blok-popover-item-active="true") without opening
 * the picker.
 */
export const MarkerButtonActive: Story = {
  args: {
    data: preColoredTextData,
  },
  parameters: {
    chromatic: { delay: 500 },
  },
  play: async ({ canvasElement, step }) => {
    await step('Select pre-colored text to show marker active state', async () => {
      // Wait for the editor block to appear
      await waitFor(
        () => {
          const block = canvasElement.querySelector(BLOCK_TESTID);

          expect(block).toBeInTheDocument();
        },
        TIMEOUT_INIT
      );

      // Wait for toolbar initialization
      await waitForToolbar(canvasElement);

      // Select the <mark> element text
      const block = canvasElement.querySelector(BLOCK_TESTID);

      if (block) {
        await selectTextInBlock(block, 'mark');
      }

      // Wait for inline toolbar to be fully open (with popover content)
      await waitForInlineToolbarOpen();

      // Verify the marker tool button is active
      await waitFor(
        () => {
          const markerTool = document.querySelector(MARKER_TOOL_SELECTOR);

          expect(markerTool).toHaveAttribute('data-blok-popover-item-active', 'true');
        },
        TIMEOUT_ACTION
      );
    });
  },
};
