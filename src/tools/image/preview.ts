import { createPreview, h } from '../../components/utils/block-preview';
import { previewWithScene, sceneArt } from '../../components/utils/preview-scene';

export const imageScene = /* @__PURE__ */ sceneArt(() => import('./preview-scene.svg?raw'));

/** A photo of sunset over Lake Bled, with a caption line under it. */
export const renderImagePreview = /* @__PURE__ */ previewWithScene(imageScene, (scene) => createPreview(
  'image',
  h('div', { 'data-part': 'photo' }, scene),
  h('div', { 'data-part': 'caption' }, 'Golden hour at Lake Bled')
));
