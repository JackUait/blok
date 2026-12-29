import { describe, expect, it } from 'vitest';

import { onDemand } from '../../../../src/components/utils/on-demand';
import { previewWithScene, sceneOf } from '../../../../src/components/utils/preview-scene';

describe('a preview with a drawn scene', () => {
  it('names its download until the drawing is in, then draws it', async () => {
    const art = onDemand(() => Promise.resolve('<svg></svg>'));
    const render = previewWithScene(art, (scene) => scene);

    expect(sceneOf(render)).toBe(art);
    expect(render().innerHTML).toBe('');
    await art.load();
    expect(sceneOf(render)).toBeNull();
    expect(render().innerHTML).toBe('<svg></svg>');
  });

  it('has nothing to wait for in a preview without a scene', () => {
    expect(sceneOf(() => document.createElement('div'))).toBeNull();
  });
});
