import { createPreview, h } from '../../components/utils/block-preview';
import { previewWithScene, sceneArt } from '../../components/utils/preview-scene';
import { IconExpandFullscreen16, IconPlayerPause16, IconPlayerPlay20, IconPlayerVolume16 } from '../../components/icons';

export const videoScene = /* @__PURE__ */ sceneArt(() => import('./preview-scene.svg?raw'));

const glyph = (part: string, svg: string): HTMLElement => {
  const el = h('span', { 'data-part': part, 'aria-hidden': 'true' });

  el.innerHTML = svg;

  return el;
};

/** A playing video of a night caravan: the play press fades, then the scene pans while the clock and progress bar run. */
export const renderVideoPreview = /* @__PURE__ */ previewWithScene(videoScene, (scene) => {
  const track = h(
    'div',
    { 'data-part': 'track' },
    h('div', { 'data-part': 'fill' }),
    h('div', { 'data-part': 'head' })
  );

  return createPreview(
    'video',
    h(
      'div',
      { 'data-part': 'frame' },
      scene,
      glyph('disc', IconPlayerPlay20),
      h(
        'div',
        { 'data-part': 'bar' },
        track,
        h(
          'div',
          { 'data-part': 'row' },
          glyph('play', IconPlayerPause16),
          h(
            'span',
            { 'data-part': 'time' },
            h('span', { 'data-part': 'elapsed' }),
            ' / ',
            h('span', { 'data-part': 'duration' }, '0:24')
          ),
          h('span', { 'data-part': 'spacer' }),
          glyph('icon', IconPlayerVolume16),
          glyph('icon', IconExpandFullscreen16)
        )
      )
    )
  );
});
