import type { BlockComponent } from '../../src/block-portal-registry.svelte.js';

/** The registry takes any component; props are checked where the block is made. */
export const asBlock = (component: unknown): BlockComponent => component as BlockComponent;
