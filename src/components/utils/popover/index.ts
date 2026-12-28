import { PopoverDesktop } from './popover-desktop';
import type { PopoverInline } from './popover-inline';
import { PopoverMobile } from './popover-mobile';
import { popoverOrSheet, PopoverSheet } from './popover-sheet';

export type * from '@/types/utils/popover';
export { PopoverItemType } from '@/types/utils/popover/popover-item-type';

/**
 * Union type for all popovers
 */
export type Popover = PopoverDesktop | PopoverMobile | PopoverInline;

export { PopoverDesktop, PopoverMobile, popoverOrSheet, PopoverSheet };
