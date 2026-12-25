// src/tools/callout/dom-builder.ts

import { DATA_ATTR } from '../../components/constants/data-attributes';
import { TOGGLE_ATTR } from '../toggle/constants';
import {
  WRAPPER_STYLES,
  EMOJI_BUTTON_STYLES,
  EMOJI_FACE_STYLES,
  CHILDREN_STYLES,
  EDITABLE_CARD_CURSOR,
  EDITABLE_CHILDREN_CURSOR,
} from './constants';

export interface CalloutDOMRefs {
  wrapper: HTMLElement;
  emojiButton: HTMLButtonElement;
  emojiFace: HTMLElement;
  childContainer: HTMLElement;
}

export interface BuildCalloutDOMOptions {
  emoji: string;
  readOnly: boolean;
  addEmojiLabel: string;
  /** Name for the trigger once an emoji is set; falls back to `addEmojiLabel`. */
  editEmojiLabel?: string;
}

/**
 * The trigger is named by what activating it does; the emoji trails the action
 * as supplementary detail, so the button never announces as just "light bulb".
 */
export function calloutEmojiButtonLabel(
  emoji: string,
  addEmojiLabel: string,
  editEmojiLabel: string
): string {
  return emoji === '' ? addEmojiLabel : `${editEmojiLabel} ${emoji}`;
}

/** Without an icon the button has no width, so Tab must not stop on it: the block menu adds one. */
export function describeEmojiButton(button: HTMLButtonElement, emoji: string, addEmojiLabel: string, editEmojiLabel: string): void {
  button.setAttribute('aria-label', calloutEmojiButtonLabel(emoji, addEmojiLabel, editEmojiLabel));
  button.setAttribute('tabindex', emoji === '' ? '-1' : '0');
}

export function buildCalloutDOM(options: BuildCalloutDOMOptions): CalloutDOMRefs {
  const { emoji, readOnly, addEmojiLabel } = options;
  const editEmojiLabel = options.editEmojiLabel ?? addEmojiLabel;

  // Wrapper — flex row: emoji | children
  const wrapper = document.createElement('div');
  wrapper.className = WRAPPER_STYLES;
  wrapper.setAttribute(DATA_ATTR.tool, 'callout');
  wrapper.setAttribute(DATA_ATTR.frameSpans, '');
  // Notion drags the callout from a press on its padding; its text and icon keep their presses.
  wrapper.setAttribute(DATA_ATTR.dragSurface, '');
  wrapper.classList.toggle(EDITABLE_CARD_CURSOR, !readOnly);

  // Emoji button — the emoji itself lives in an inner "face" span so the swap
  // animation can move it independently of the button (and of the knock-out ghost)
  const emojiButton = document.createElement('button');
  emojiButton.type = 'button';
  emojiButton.className = EMOJI_BUTTON_STYLES;

  const emojiFace = document.createElement('span');
  emojiFace.className = EMOJI_FACE_STYLES;
  emojiFace.textContent = emoji || '';
  emojiFace.setAttribute('data-blok-testid', 'callout-emoji-face');
  emojiButton.appendChild(emojiFace);

  describeEmojiButton(emojiButton, emoji, addEmojiLabel, editEmojiLabel);
  emojiButton.setAttribute('data-blok-testid', 'callout-emoji-btn');

  if (readOnly) {
    emojiButton.disabled = true;
  }

  // Children container — holds all block children
  const childContainer = document.createElement('div');
  childContainer.className = CHILDREN_STYLES;
  childContainer.classList.toggle(EDITABLE_CHILDREN_CURSOR, !readOnly);
  childContainer.setAttribute(TOGGLE_ATTR.toggleChildren, '');
  childContainer.setAttribute(DATA_ATTR.nestedBlocks, '');
  childContainer.setAttribute('data-blok-child-toolbar', '');
  childContainer.setAttribute('data-blok-mutation-free', 'true');

  wrapper.appendChild(emojiButton);
  wrapper.appendChild(childContainer);

  return { wrapper, emojiButton, emojiFace, childContainer };
}
