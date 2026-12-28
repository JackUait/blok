import { h } from './block-preview';
import { onDemand, type OnDemand } from './on-demand';

/** A `render` of a toolbox preview whose drawing is a download of its own. */
type SceneRender = (() => HTMLElement) & { scene?: OnDemand<string> };

/** A drawing only the toolbox shows, so a page that is only read never downloads it. */
export const sceneArt = (download: () => Promise<{ default: string }>): OnDemand<string> =>
  onDemand(() => download().then((art) => art.default));

/**
 * A preview card around a drawn scene. The card waits for the drawing, see {@link sceneOf}.
 * @param draw - puts the scene into the card
 */
export const previewWithScene = (art: OnDemand<string>, draw: (scene: HTMLElement) => HTMLElement): SceneRender => {
  const render: SceneRender = () => {
    const scene = h('div', { 'data-part': 'scene' });

    // The scene is static and never contains user data.
    scene.innerHTML = art.loaded ?? '';

    return draw(scene);
  };

  render.scene = art;

  return render;
};

/** What `render` still has to download, or null. */
export const sceneOf = (render: SceneRender): OnDemand<string> | null =>
  render.scene === undefined || render.scene.loaded !== null ? null : render.scene;
