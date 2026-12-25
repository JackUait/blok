import type { Blok } from '@/types';
import type { BlockScope } from './block-registry';
import type { InlineToolHandle } from './inline-tool';
import type { Accessor } from './runtime-contract';
import { solid } from './solid-runtime';
import type { CreateBlokConfig } from './types';

/** The editor around a block. */
export const editorContext = solid.context<Accessor<Blok | null>>('blok-editor');

/** What the nearest `BlokProvider` gives. */
export const defaultsContext = solid.context<Accessor<Partial<CreateBlokConfig>>>('blok-defaults');

/** The block around a component. Null in an inline tool and a toolbox title, also inside another block. */
export const blockContext = solid.context<BlockScope | null>('blok-block');

export const inlineToolContext = solid.context<InlineToolHandle>('blok-inline-tool');
