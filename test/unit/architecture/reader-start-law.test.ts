/**
 * People who only read do not download editing code.
 * It is listed in src/components/modules/editing/kit.ts; the size budget is in test/unit/build/bundle-outputs.test.ts.
 */
import { relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { staticClosure } from '../helpers/static-closure';

const root = resolve(__dirname, '../../..');
const kit = resolve(root, 'src/components/modules/editing/kit.ts');

/** What every page loads: the core and the block tools. */
const start = staticClosure([resolve(root, 'src/components/core.ts'), resolve(root, 'src/tools/index.ts')]);

/** Files whose code the kit holds alone. A shared helper may load with the page. */
const IN_KIT = [
  'src/components/modules/editing/kit.ts',
  'src/components/modules/drag/DragController.ts',
  'src/components/modules/drag/target/DropTargetDetector.ts',
  'src/components/modules/blockEvents/index.ts',
  'src/components/modules/blockEvents/composers/emojiTrigger.ts',
  'src/components/modules/blockEvents/composers/keyboardNavigation.ts',
  'src/components/modules/blockEvents/composers/markdownShortcuts.ts',
  'src/components/modules/blockEvents/composers/navigationMode.ts',
  'src/components/modules/blockEvents/composers/pageReferenceTrigger.ts',
  'src/components/modules/uiControllers/controllers/gesture.ts',
  'src/components/modules/uiControllers/controllers/keyboard.ts',
  'src/components/ui/toolbox.ts',
];

describe('reader start law', () => {
  it('no page loads editing code at the start', () => {
    const loaded = new Set([...start].map((file) => relative(root, file)));

    expect(IN_KIT.filter((file) => loaded.has(file))).toEqual([]);
  });

  it('the kit holds every file named here', () => {
    const held = new Set([...staticClosure([kit])].map((file) => relative(root, file)));

    expect(IN_KIT.filter((file) => !held.has(file))).toEqual([]);
  });
});
