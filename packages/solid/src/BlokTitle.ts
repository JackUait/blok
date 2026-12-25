import { solid } from './solid-runtime';
import type { BlokTitleProps } from './types';

/**
 * Puts the page title of an editor in a div of your own. The editor needs
 * `pageTitle` set. On unmount the title goes back above the first block.
 */
export const BlokTitle = (props: BlokTitleProps): unknown => {
  const box: { element?: HTMLDivElement } = {};
  // A parent that spreads its props tells about every prop when one changes.
  const current = solid.memo(() => props.editor);
  const view = solid.div(solid.omit(props, ['editor', 'children', 'ref']), (element) => {
    box.element = element;
    solid.giveRef(
      solid.untrack(() => props.ref),
      element
    );
  });

  solid.effect(current, (editor) => {
    if (editor === null || box.element === undefined) {
      return undefined;
    }
    editor.title.mount(box.element);

    return (): void => {
      // `destroy()` deletes the editor's fields.
      if ('title' in editor) {
        editor.title.mount(null);
      }
    };
  });

  return view;
};
