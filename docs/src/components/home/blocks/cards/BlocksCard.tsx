import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../contexts/I18nContext';
import { BUILT_IN_BLOCKS } from './blocks/blocks-data';
import { BLOCK_ICONS } from './blocks/block-icons';
import { createEditorPool } from './blocks/editor-pool';
import type { EditorPool, PoolTheme } from './blocks/editor-pool';
import { mountWaitingBlok } from './blocks/waiting-blok';
import type { WaitingBlok } from './blocks/waiting-blok';

const COUNT = BUILT_IN_BLOCKS.length;
const TOOLS = BUILT_IN_BLOCKS.map((block) => block.tool);
const EASE = 'cubic-bezier(.22,1,.36,1)';

const Stroke: React.FC<{ d: string }> = ({ d }) => (
  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d={d} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const themeNow = (): PoolTheme => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

/** Moves are skipped for people who asked for less motion, and where the browser cannot animate. */
const isStill = (): boolean =>
  typeof Element.prototype.animate !== 'function' || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

const px = (value: string): number => Number.parseFloat(value) || 0;

/**
 * The block is scaled to the room there is: a small one up, a tall one down. It stays live.
 * @param stage - the room
 * @param hold - the block's editor, already in the stage
 */
const fit = (stage: HTMLElement, hold: HTMLElement): void => {
  const style = getComputedStyle(stage);
  const stageBox = (): DOMRect => stage.getBoundingClientRect();
  const room = (stage.clientHeight - px(style.paddingTop) - px(style.paddingBottom) - 12) / stage.clientHeight;
  const wide = (stage.clientWidth - px(style.paddingLeft) - px(style.paddingRight)) / stage.clientWidth;
  const set = (zoom: number): void => {
    // How a percent width meets zoom differs between browsers, so the width is measured, not assumed.
    hold.style.setProperty('zoom', zoom === 1 ? '' : String(zoom));
    hold.style.width = '100%';

    const got = hold.getBoundingClientRect().width / stageBox().width;

    if (got > 0 && Math.abs(got - wide) > 0.004) hold.style.width = `${(100 * wide) / got}%`;
  };
  const zoom = { now: 1 };

  set(1);
  // A few passes: every new zoom changes the height it is judged by.
  [0, 1, 2, 3].some(() => {
    const tall = hold.getBoundingClientRect().height / stageBox().height;

    if (!(tall > 0)) return true;

    const up = Math.min(1.3, (zoom.now * room * 0.86) / tall);
    const want = tall > room ? Math.max(0.45, (zoom.now * room) / tall) : Math.max(zoom.now, up);

    if (Math.abs(want - zoom.now) < 0.02) return true;
    zoom.now = want;
    set(want);

    return false;
  });
};

interface Controls {
  open: (index: number) => void;
  step: (by: number) => void;
  close: () => void;
  warmUp: () => void;
}

/**
 * The slider card that shows every built-in block as a real block: a chip per
 * block, and a sheet over the whole card that the pressed chip opens into.
 * Nothing of the editor is fetched until the card is used.
 */
export const BlocksCard: React.FC = () => {
  const { t } = useI18n();
  const [pressed, setPressed] = useState<number | null>(null);
  /** The block the sheet's words are about. It stays while the sheet closes. */
  const [shown, setShown] = useState<number | null>(null);

  const cardRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const whatRef = useRef<HTMLParagraphElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const ghostRef = useRef<HTMLButtonElement>(null);
  const chipRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const controls = useRef<Controls | null>(null);
  const tRef = useRef(t);

  tRef.current = t;

  useEffect(() => {
    const card = cardRef.current;
    const sheet = sheetRef.current;
    const stage = stageRef.current;
    const top = topRef.current;
    const what = whatRef.current;
    const ghost = ghostRef.current;

    if (card === null || sheet === null || stage === null || top === null || what === null || ghost === null) return;

    const off = new AbortController();
    const { signal } = off;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const run: {
      pool: EditorPool | null;
      current: number;
      turn: number;
      closing: ReturnType<typeof setTimeout> | null;
      outs: Animation[];
      blok: WaitingBlok | null;
      warmed: boolean;
      dead: boolean;
    } = { pool: null, current: -1, turn: 0, closing: null, outs: [], blok: null, warmed: false, dead: false };

    const later = (fn: () => void, ms: number): ReturnType<typeof setTimeout> => {
      const id = setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);

      timers.add(id);

      return id;
    };
    const pool = (): EditorPool => (run.pool ??= createEditorPool());
    const name = (index: number): string => tRef.current(`home.blocksCard.blocks.${TOOLS[index]}.name`);
    const roomWidth = (): number => {
      const style = getComputedStyle(stage);

      return stage.clientWidth - px(style.paddingLeft) - px(style.paddingRight);
    };
    const cancelOuts = (): void => {
      run.outs.forEach((animation) => animation.cancel());
      run.outs = [];
    };
    const clearStage = (): void => {
      run.blok?.stop();
      run.blok = null;
      stage.querySelectorAll<HTMLElement>('.bx-hold').forEach((hold) => pool().park(hold));
      stage.replaceChildren();
    };

    const fill = async (mine: number): Promise<void> => {
      const index = run.current;
      const still = isStill();

      setShown(index);
      clearStage();

      const entry = pool().warm(TOOLS[index], themeNow(), roomWidth());
      const { hold } = entry;
      const put = (): void => {
        hold.style.transition = 'none';
        stage.append(hold);
        fit(stage, hold);
        hold.getBoundingClientRect();
        hold.style.transition = '';
      };

      if (entry.done) {
        put();
        hold.classList.add('rdy');

        return;
      }

      const wait = document.createElement('div');
      const loader = document.createElement('div');
      const host = document.createElement('span');
      const says = document.createElement('p');

      wait.className = 'bx-wait';
      wait.setAttribute('role', 'status');
      loader.className = 'bx-loader';
      host.className = 'bk';
      says.textContent = tRef.current('home.blocksCard.waiting').replace('{name}', name(index));
      loader.append(host);
      wait.append(loader, says);
      stage.append(wait);

      // Blok himself waits here, thinking.
      const blok = mountWaitingBlok(host);
      const leave = (): void => {
        blok.stop();
        if (run.blok === blok) run.blok = null;
        wait.remove();
      };

      run.blok = blok;

      try {
        await entry.ready;
        if (run.dead || mine !== run.turn || !wait.isConnected) return;
        put();

        const seen = Number(getComputedStyle(wait).opacity) > 0.4;

        if (!seen || still) {
          leave();
          hold.classList.add('rdy');

          return;
        }

        // The block opens out of Blok's tile.
        const tile = loader.getBoundingClientRect();
        const box = hold.getBoundingClientRect();
        const part = (value: number, of: number): string => `${Math.max(0, Math.min(49, (value / of) * 100))}%`;

        hold.style.clipPath = `inset(${part(tile.top - box.top, box.height)} ${part(box.right - tile.right, box.width)} ${part(box.bottom - tile.bottom, box.height)} ${part(tile.left - box.left, box.width)} round 20px)`;
        hold.classList.add('rdy', 'open');
        hold.getBoundingClientRect();
        hold.style.clipPath = 'inset(-30% -6% -30% -6% round 20px)';
        blok.cheer();
        wait.classList.add('out');
        later(leave, 320);
        later(() => {
          if (!stage.contains(hold)) return;
          hold.style.clipPath = '';
          hold.classList.remove('open');
        }, 700);
      } catch {
        if (!wait.isConnected) return;
        says.textContent = tRef.current('home.blocksCard.failed');
        wait.classList.add('shown');
        blok.fail();
      }
    };

    const show = (index: number, soft = false, direction = 1): void => {
      const still = isStill();

      run.current = (index + COUNT) % COUNT;
      run.turn += 1;

      const mine = run.turn;

      setPressed(run.current);
      cancelOuts();
      stage.style.setProperty('--dir', soft && !still ? String(direction) : '0');
      if (!soft || still) {
        void fill(mine);

        return;
      }

      // The old block leaves the way you step, the new one comes in from the other side.
      const leave = (element: Element, far: number): Animation =>
        element.animate({ opacity: [1, 0], transform: ['none', `translateX(${-direction * far}px)`] }, { duration: 130, easing: 'ease-in', fill: 'forwards' });

      run.outs = [...[...stage.children].map((element) => leave(element, 18)), leave(top, 8), leave(what, 8)];
      later(() => {
        if (mine !== run.turn) return;
        cancelOuts();
        void fill(mine);
        [top, what].forEach((element, order) =>
          element.animate(
            { opacity: [0, 1], transform: [`translateX(${direction * 10}px)`, 'none'] },
            { duration: 320, delay: order * 40, easing: EASE, fill: 'backwards' },
          ),
        );
      }, 130);
    };

    /** The sheet grows out of the chip that was pressed, and goes back into it. */
    const from = (chip: HTMLElement): void => {
      const box = sheet.getBoundingClientRect();
      const chipBox = chip.getBoundingClientRect();
      const scale = box.width / sheet.offsetWidth || 1;

      sheet.style.setProperty('--cl', `${(chipBox.left - box.left) / scale}px`);
      sheet.style.setProperty('--ct', `${(chipBox.top - box.top) / scale}px`);
      sheet.style.setProperty('--cr', `${(box.right - chipBox.right) / scale}px`);
      sheet.style.setProperty('--cb', `${(box.bottom - chipBox.bottom) / scale}px`);
      sheet.style.setProperty('--crad', getComputedStyle(chip).borderTopLeftRadius || '15px');
      ghost.replaceChildren(...[...chip.childNodes].map((node) => node.cloneNode(true)));
    };

    const open = (index: number): void => {
      const chip = chipRefs.current[index];

      if (run.closing !== null) clearTimeout(run.closing);
      run.closing = null;
      if (sheet.classList.contains('on') || chip === null || chip === undefined) {
        show(index, true);

        return;
      }
      sheet.style.transition = 'none';
      from(chip);
      sheet.getBoundingClientRect();
      sheet.style.transition = '';
      sheet.classList.add('on', 'opening');
      show(index);
      closeRef.current?.focus({ preventScroll: true });
      if (run.warmed) return;
      run.warmed = true;
      // The card is in use: the other blocks are built now, so each opens at once.
      later(() => pool().warmAll(TOOLS, themeNow, roomWidth()), 1200);
    };

    const close = (): void => {
      const chip = chipRefs.current[run.current];

      if (!sheet.classList.contains('on')) return;
      if (chip !== null && chip !== undefined) from(chip);
      sheet.classList.remove('on', 'opening');
      chip?.focus({ preventScroll: true });
      setPressed(null);
      cancelOuts();
      run.turn += 1;
      // The stage empties once the sheet is back inside the chip.
      run.closing = later(clearStage, 330);
    };

    controls.current = {
      open,
      close,
      step: (by) => show(run.current + by, true, by),
      warmUp: () => pool().load(),
    };

    card.addEventListener('pointerenter', () => pool().load(), { once: true, signal });
    stage.addEventListener(
      'animationend',
      (event) => {
        if (event.target === stage && event.animationName === 'bx-content') sheet.classList.remove('opening');
      },
      { signal },
    );
    // The editor inside owns its pointer and its keys; the slider must not move under it.
    sheet.addEventListener('pointerdown', (event) => event.stopPropagation(), { signal });
    sheet.addEventListener(
      'keydown',
      (event) => {
        const inBlock = event.target instanceof Node && stage.contains(event.target);

        if (event.key === 'Escape' && !event.defaultPrevented) close();
        if (!inBlock && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
          const by = event.key === 'ArrowRight' ? 1 : -1;

          event.preventDefault();
          show(run.current + by, true, by);
        }
        event.stopPropagation();
      },
      { signal },
    );

    // Editors are built for one theme. When the site's theme turns, they are built again.
    const themes = new MutationObserver(() => {
      if (run.pool === null) return;

      const wasOpen = sheet.classList.contains('on');

      stage.replaceChildren();
      run.blok?.stop();
      run.blok = null;
      run.pool.keepOnly(themeNow());
      if (wasOpen) show(run.current);
      if (run.warmed) run.pool.warmAll(TOOLS, themeNow, roomWidth());
    });

    themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    return () => {
      run.dead = true;
      controls.current = null;
      off.abort();
      themes.disconnect();
      timers.forEach((id) => clearTimeout(id));
      cancelOuts();
      run.blok?.stop();
      run.pool?.destroy();
    };
  }, []);

  const open = useCallback((index: number) => controls.current?.open(index), []);
  const block = shown === null ? null : BUILT_IN_BLOCKS[shown];

  return (
    <div ref={cardRef} className="tile nc slide bx bx-whole" data-toy="pink">
      <div className="nc-head">
        <b>{COUNT}</b>
        <h3>{t('home.blocksCard.caption')}</h3>
        <p>{t('home.blocksCard.hint')}</p>
      </div>
      <div className="nc-body">
        <div className="chips">
          {BUILT_IN_BLOCKS.map(({ tool, icon }, index) => (
            <button
              key={tool}
              ref={(element) => {
                chipRefs.current[index] = element;
              }}
              type="button"
              data-k={index}
              aria-pressed={pressed === index}
              onClick={() => open(index)}
              onFocus={() => controls.current?.warmUp()}
            >
              <span className="bx-i" dangerouslySetInnerHTML={{ __html: BLOCK_ICONS[icon] }} />
              {t(`home.blocksCard.blocks.${tool}.name`)}
            </button>
          ))}
        </div>
      </div>
      <div ref={sheetRef} className="bx-sheet" role="group" aria-label={t('home.blocksCard.sheetLabel')}>
        <div ref={topRef} className="bx-top">
          {block !== null && (
            <>
              <span className="bx-ico" dangerouslySetInnerHTML={{ __html: BLOCK_ICONS[block.icon] }} />
              <b>{t(`home.blocksCard.blocks.${block.tool}.name`)}</b>
            </>
          )}
        </div>
        <div className="bx-nav">
          <i>{shown === null ? '' : t('home.blocksCard.counter').replace('{n}', String(shown + 1)).replace('{total}', String(COUNT))}</i>
          <button type="button" data-d="-1" aria-label={t('home.blocksCard.previous')} onClick={() => controls.current?.step(-1)}>
            <Stroke d="M12 4.5 6.5 10l5.5 5.5" />
          </button>
          <button type="button" data-d="1" aria-label={t('home.blocksCard.next')} onClick={() => controls.current?.step(1)}>
            <Stroke d="M8 4.5 13.5 10 8 15.5" />
          </button>
        </div>
        {/* The stage is filled by hand: React never renders into it. */}
        <div ref={stageRef} className="bx-stage" />
        <p ref={whatRef} className="bx-what">
          {block === null ? '' : t(`home.blocksCard.blocks.${block.tool}.what`)}
        </p>
        <button ref={closeRef} type="button" className="bx-x" aria-label={t('home.blocksCard.close')} onClick={() => controls.current?.close()}>
          <Stroke d="M5 5l10 10M15 5 5 15" />
        </button>
        <div className="bx-veil" aria-hidden="true">
          <div className="chips">
            <button ref={ghostRef} type="button" tabIndex={-1} />
          </div>
        </div>
      </div>
    </div>
  );
};
