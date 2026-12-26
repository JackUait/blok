import { solid } from '../../src/solid-runtime';
import { el } from './element';
import { isSolid2 } from './harness';

/** An editor div between two siblings, with the owners an editor component makes. */
export const ServerPage = (props: { onScope?: (scope: ReturnType<typeof solid.scope>, box: () => HTMLElement | undefined) => void }): unknown =>
  el('main', {}, () => [
    el('h1', {}, () => 'before'),
    solid.component(() => {
      const box: { element?: HTMLElement } = {};
      const scope = solid.scope();

      solid.effect(() => 1, () => props.onScope?.(scope, () => box.element));

      return solid.div({ id: 'box', class: 'mine' }, (element) => {
        box.element = element;
      });
    }, {}),
    el('footer', {}, () => 'after'),
  ]);

/** What the server build of each major gives for it. `solid-runtime.ssr.test.ts` checks that. */
export const SERVER_HTML = isSolid2
  ? '<main _hk=0><h1 _hk=1>before</h1><div _hk=4 id="box" class="mine"></div><footer _hk=5>after</footer></main>'
  : '<main data-hk="000" ><h1 data-hk="0010" >before</h1><div data-hk="00200" id="box" class="mine " ></div><footer data-hk="0030" >after</footer></main>';
