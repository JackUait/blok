import type { Blok } from '@/types';
import { editorContext } from './contexts';
import type { Accessor } from './runtime-contract';

const noEditor = (): null => null;

/**
 * The editor this component is inside. In a Solid block that is the block's own
 * editor, so `useBlocks(useBlokInstance())` follows its child tree. Null before
 * the editor is ready, and always null outside an editor. Call it in a component
 * body.
 */
export const useBlokInstance = (): Accessor<Blok | null> => editorContext.use() ?? noEditor;
