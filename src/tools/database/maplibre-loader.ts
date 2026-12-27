import type * as MapLibre from 'maplibre-gl';

import { onDemand } from '../../components/utils/on-demand';

export type MapLibreModule = typeof MapLibre;

const mapLibre = /* @__PURE__ */ onDemand((): Promise<MapLibreModule> =>
  import('./maplibre-runtime').then((runtime) => runtime.boot()));

/**
 * MapLibre and its worker load only when a map draws, so an editor without
 * maps pays nothing. A failed download is retried by the next map.
 */
export const loadMapLibre = (): Promise<MapLibreModule> => mapLibre.load();

/** MapLibre draws with WebGL. Server rendering and blocked GPUs have none. */
export const supportsWebGL = (): boolean => {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');

    return (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) !== null;
  } catch {
    return false;
  }
};
