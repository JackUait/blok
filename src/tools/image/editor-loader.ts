import { onDemand } from '../../components/utils/on-demand';

/** The image editor (crop, filters, markup). A page that is only read never downloads it. */
export const imageEditor = /* @__PURE__ */ onDemand(() => import('./darkroom'));
