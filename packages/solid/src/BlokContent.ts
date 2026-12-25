import { editorDiv } from './attach-editor';
import { solid } from './solid-runtime';
import type { BlokContentProps } from './types';

/** The div an editor from `createBlok` lives in. Other attributes go on the div. */
export const BlokContent = (props: BlokContentProps): unknown =>
  editorDiv(
    () => props.editor,
    solid.omit(props, ['editor', 'children', 'ref']),
    {
      element: (element) =>
        solid.giveRef(
          solid.untrack(() => props.ref),
          element
        ),
    }
  );
