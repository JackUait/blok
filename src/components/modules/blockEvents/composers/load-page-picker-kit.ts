import { onDemand } from '../../../utils/on-demand';
import type * as PagePickerKit from './page-picker-kit';

const kit = /* @__PURE__ */ onDemand(() => import('./page-picker-kit'));

/** The "@" page picker loads on the first "@". */
export const loadPagePickerKit = (): Promise<typeof PagePickerKit> => kit.load();
