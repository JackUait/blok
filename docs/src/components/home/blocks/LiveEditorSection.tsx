import { Fragment, memo, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from '../../common/Link';
import { useI18n } from '../../../contexts/I18nContext';
import { useTheme } from '../../../hooks/useTheme';
import { PANEL_END, drawRows, isSavedData, nextPanel, type Card, type Panel, type Row } from './live-json';

interface LiveEditor {
  isReady?: Promise<unknown>;
  save: () => Promise<unknown>;
  destroy?: () => void;
  theme?: { set: (mode: 'light' | 'dark') => void };
  blocks?: {
    getBlocksCount: () => number;
    getBlockByIndex: (index: number) => { name: string; isEmpty: boolean } | undefined;
    insert: (type: string, data: unknown, config: unknown, index: number, needToFocus: boolean) => unknown;
  };
  caret?: { setToBlock: (index: number, position: 'start' | 'end') => unknown };
}

interface LiveModule {
  Blok: new (config: Record<string, unknown>) => LiveEditor;
  allTools: Record<string, unknown>;
}

/**
 * The tools of the live editor, by their export name in tools.mjs: seven block
 * tools and every inline tool. The set and the settings are those of `allTools`
 * in Blok's full bundle.
 */
const LIVE_BLOCKS: Record<string, string> = {
  paragraph: 'Paragraph',
  header: 'Header',
  list: 'List',
  quote: 'Quote',
  callout: 'Callout',
  code: 'Code',
  toggle: 'Toggle',
};
const LIVE_INLINE: Record<string, string> = {
  bold: 'Bold',
  italic: 'Italic',
  underline: 'Underline',
  strikethrough: 'Strikethrough',
  inlineCode: 'InlineCode',
  equation: 'Equation',
  supSub: 'SupSub',
  link: 'Link',
  marker: 'Marker',
  clearFormat: 'ClearFormat',
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/**
 * The editor and its tools. Built from blok.mjs and tools.mjs, the two bundles the
 * site build packs in; /dist/full.mjs is left out of the build and would not load.
 */
const loadLive = async (): Promise<LiveModule> => {
  const [core, tools]: [unknown, unknown] = await Promise.all([
    // @ts-expect-error - /dist/blok.mjs is served by Vite, not resolvable at compile time
    import('/dist/blok.mjs'),
    // @ts-expect-error - /dist/tools.mjs is served by Vite, not resolvable at compile time
    import('/dist/tools.mjs'),
  ]);
  const names = [...Object.values(LIVE_BLOCKS), ...Object.values(LIVE_INLINE)];

  if (!isRecord(core) || typeof core.Blok !== 'function' || !isRecord(tools) || names.some((name) => typeof tools[name] !== 'function')) {
    throw new Error('The editor bundle is stale.');
  }

  const allTools: Record<string, unknown> = {};

  Object.entries(LIVE_BLOCKS).forEach(([key, name]) => {
    allTools[key] = { class: tools[name], inlineToolbar: key !== 'code' };
  });
  // Without this an empty line between two paragraphs is dropped on save.
  allTools.paragraph = { class: tools.Paragraph, inlineToolbar: true, config: { preserveBlank: true } };
  Object.entries(LIVE_INLINE).forEach(([key, name]) => {
    allTools[key] = { class: tools[name] };
  });

  return { Blok: core.Blok as LiveModule['Blok'], allTools };
};

const PANEL_ID = 'livejson';
/** How far from the viewport the editor bundle starts to load. */
const NEAR = '600px';
/** The sum of the two column shares in `.live` (1.12fr + 1fr). */
const COLUMN_SHARES = 2.12;
/** A little longer than the fold's .4s move. */
const FOLD_DONE_MS = 450;
/** From a card's top to the middle of its title line. */
const RAIL_Y = 24;

const Rows: React.FC<{ rows: Row[] }> = ({ rows }) => (
  <>
    {rows.map((row, r) => (
      // A wrapped line hangs under its own text, not under the brace.
      <span key={r} className="jr" style={{ paddingLeft: `${row.indent + 2}ch`, textIndent: `-${row.indent + 2}ch` }}>
        {row.pieces.map((piece, p) => {
          const inner = (
            <>
              {piece.before}
              {piece.mark !== '' && <mark className="jn">{piece.mark}</mark>}
              {piece.after}
            </>
          );

          return piece.kind === ''
            ? <Fragment key={p}>{inner}</Fragment>
            : <span key={p} className={piece.kind}>{inner}</span>;
        })}
        {row.tail}
      </span>
    ))}
  </>
);

const classOf = (card: Card, lit: boolean, link: boolean): string =>
  ['jb', card.fresh ? 'new' : '', lit ? 'on' : '', link ? 'link' : ''].filter(Boolean).join(' ');

/** One saved block. Memoized: a card that did not change keeps its DOM, so text picked in it stays picked. */
const JsonCard = memo<{ card: Card; lit: boolean; link: boolean }>(({ card, lit, link }) => (
  <span className={classOf(card, lit, link)} data-id={card.id} data-c={card.tint}>
    <span className="jb-h"><b>{card.type}</b></span>
    {/* The key remounts the lines on a change, so the marks play again. */}
    <code key={card.rev}><Rows rows={drawRows(card.core, card.old, card.comma)} /></code>
  </span>
));

JsonCard.displayName = 'JsonCard';

const cardIn = (out: HTMLElement, id: string): HTMLElement | null =>
  [...out.querySelectorAll<HTMLElement>('.jb')].find((el) => el.dataset.id === id) ?? null;

const scrollBehavior = (): ScrollBehavior =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

/** The "Don't read about it. Type." heading and the real editor beside the JSON it saves. */
export const LiveEditorSection: React.FC = () => {
  const { t } = useI18n();
  const { resolvedTheme } = useTheme();
  const [status, setStatus] = useState<'wait' | 'ready' | 'failed'>('wait');
  const [panel, setPanel] = useState<Panel | null>(null);
  const [shut, setShut] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [rail, setRail] = useState<{ height: number; paths: string[] }>({ height: 0, paths: [] });

  const tileRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const holderRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const outRef = useRef<HTMLPreElement>(null);
  const endRef = useRef<HTMLElement>(null);
  const editorRef = useRef<LiveEditor | null>(null);
  const freeRef = useRef(0);

  const themeRef = useRef(resolvedTheme);
  themeRef.current = resolvedTheme;
  const tRef = useRef(t);
  tRef.current = t;
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const shutRef = useRef(shut);
  shutRef.current = shut;

  useEffect(() => {
    editorRef.current?.theme?.set(resolvedTheme);
  }, [resolvedTheme]);

  // A parent and its children sit side by side in the list. The rail in the margin ties them.
  const drawRails = useCallback(() => {
    const out = outRef.current;
    const end = endRef.current;
    const cards = panelRef.current?.cards;

    if (out === null || end === null || cards === undefined) return;

    const y = (el: HTMLElement): number => el.offsetTop + RAIL_Y;
    const byParent = new Map<HTMLElement, number[]>();

    cards.forEach((card) => {
      const el = cardIn(out, card.id);
      const parent = card.parent === null ? null : cardIn(out, card.parent);

      if (el !== null && parent !== null) byParent.set(parent, [...(byParent.get(parent) ?? []), y(el)]);
    });

    const height = end.offsetTop + end.offsetHeight;
    const paths = [...byParent].map(
      ([parent, ys]) => `M20 ${y(parent)}H10V${Math.max(...ys)}${ys.map((v) => `M10 ${v}H20`).join('')}`,
    );

    setRail((was) => (was.height === height && was.paths.join() === paths.join() ? was : { height, paths }));
  }, []);

  useEffect(() => {
    const out = outRef.current;

    if (out === null || panel === null) return;

    drawRails();

    // Bring the change into view only when it is out of it.
    const card = panel.hit === null ? null : cardIn(out, panel.hit);
    const target = card?.querySelector('.jn') ?? card;

    if (!target) return;

    const r = target.getBoundingClientRect();
    const o = out.getBoundingClientRect();

    if (r.top < o.top + 8 || r.bottom > o.bottom - 8) {
      out.scrollTo({ top: Math.max(0, out.scrollTop + r.top - o.top - out.clientHeight / 2), behavior: scrollBehavior() });
    }
  }, [panel, drawRails]);

  // The block under the pointer, or else the one holding the caret, has its saved twin ringed.
  useEffect(() => {
    const out = outRef.current;
    const card = out === null || link === null ? null : cardIn(out, link);

    if (out === null || card === null) return;

    const r = card.getBoundingClientRect();
    const o = out.getBoundingClientRect();

    if (r.top < o.top || r.bottom > o.bottom) {
      out.scrollTo({
        top: Math.max(0, card.offsetTop - Math.max(20, (out.clientHeight - card.offsetHeight) / 2)),
        behavior: scrollBehavior(),
      });
    }
  }, [link]);

  useEffect(() => {
    const tile = tileRef.current;
    const sheet = sheetRef.current;
    const holder = holderRef.current;
    const out = outRef.current;

    if (tile === null || sheet === null || holder === null || out === null) return;

    const state: { alive: boolean; editor: LiveEditor | null; due: boolean; frame: number; over: string | null; caret: string | null } = {
      alive: true, editor: null, due: false, frame: 0, over: null, caret: null,
    };

    const show = async (): Promise<void> => {
      if (!state.alive || state.editor === null) return;

      const data = await state.editor.save();

      if (state.alive && isSavedData(data)) setPanel((was) => nextPanel(was, data));
    };

    const soon = (): void => {
      if (state.due) return;
      state.due = true;
      state.frame = window.requestAnimationFrame(() => {
        state.due = false;
        void show();
      });
    };

    const start = async (): Promise<void> => {
      try {
        const mod = await loadLive();

        if (!state.alive) return;

        const translate = tRef.current;
        const editor = new mod.Blok({
          holder,
          tools: mod.allTools,
          minHeight: 0,
          theme: themeRef.current,
          data: {
            blocks: [
              { id: 'h', type: 'header', data: { text: translate('home.live.sampleTitle'), level: 1 } },
              { id: 'p', type: 'paragraph', data: { text: translate('home.live.sampleText') } },
              { id: 'l1', type: 'list', data: { style: 'checklist', text: translate('home.live.sampleTask1'), checked: true } },
              { id: 'l2', type: 'list', data: { style: 'checklist', text: translate('home.live.sampleTask2'), checked: false } },
            ],
          },
          onChange: () => {
            void show();
          },
        });

        state.editor = editor;
        editorRef.current = editor;
        await editor.isReady;
        if (!state.alive) return;
        // The site theme may have changed while the editor was starting.
        editor.theme?.set(themeRef.current);
        setStatus('ready');
        void show();
      } catch {
        if (state.alive) setStatus('failed');
      }
    };

    const near = new IntersectionObserver((entries) => {
      // Several notices can arrive in one call; only the last one is the current state.
      if (!entries[entries.length - 1].isIntersecting) return;
      near.disconnect();
      void start();
    }, { rootMargin: NEAR });

    near.observe(tile);

    const resized = new ResizeObserver(() => drawRails());

    resized.observe(out);

    const idOf = (node: Node | null): string | null => {
      const el = node instanceof Element ? node : node?.parentElement ?? null;
      const block = el !== null && holder.contains(el) ? el.closest<HTMLElement>('[data-blok-id]') : null;

      return block?.dataset.blokId ?? null;
    };
    const tie = (): void => setLink(state.over ?? state.caret);
    const onMove = (event: PointerEvent): void => {
      state.over = event.target instanceof Node ? idOf(event.target) : null;
      tie();
    };
    const onLeave = (): void => {
      state.over = null;
      tie();
    };
    const onSelection = (): void => {
      state.caret = idOf(document.getSelection()?.anchorNode ?? null);
      tie();
    };

    // A click on the empty sheet under the last block puts the caret in a last empty line.
    const onSheetClick = (event: MouseEvent): void => {
      const { blocks, caret } = state.editor ?? {};

      if (blocks === undefined || caret === undefined) return;
      if (event.target instanceof Element && event.target.closest('[data-blok-id]') !== null) return;

      const list = holder.querySelectorAll('[data-blok-redactor] > [data-blok-id]');
      const last = list.length > 0 ? list[list.length - 1] : null;

      if (last !== null && event.clientY <= last.getBoundingClientRect().bottom) return;

      const count = blocks.getBlocksCount();
      const end = count > 0 ? blocks.getBlockByIndex(count - 1) : undefined;

      try {
        if (end !== undefined && end.name === 'paragraph' && end.isEmpty) {
          caret.setToBlock(count - 1, 'end');
        } else {
          blocks.insert('paragraph', { text: '' }, undefined, count, true);
          caret.setToBlock(count, 'start');
        }
      } catch {
        // The editor is not ready.
      }
    };

    const saveOn = ['input', 'change', 'click', 'keyup'];

    saveOn.forEach((name) => holder.addEventListener(name, soon));
    holder.addEventListener('pointermove', onMove);
    holder.addEventListener('pointerleave', onLeave);
    document.addEventListener('selectionchange', onSelection);
    sheet.addEventListener('click', onSheetClick);

    return () => {
      state.alive = false;
      near.disconnect();
      resized.disconnect();
      window.cancelAnimationFrame(state.frame);
      window.clearTimeout(freeRef.current);
      saveOn.forEach((name) => holder.removeEventListener(name, soon));
      holder.removeEventListener('pointermove', onMove);
      holder.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('selectionchange', onSelection);
      sheet.removeEventListener('click', onSheetClick);
      state.editor?.destroy?.();
      editorRef.current = null;
    };
  }, [drawRails]);

  const toggleFold = useCallback(() => {
    const tile = tileRef.current;
    const out = outRef.current;
    const next = !shutRef.current;

    if (tile !== null && out !== null) {
      // The width is pinned while the half moves, so nothing inside rewraps.
      const stacked = window.getComputedStyle(tile).gridTemplateColumns.trim().split(/\s+/).length < 2;

      out.style.width = `${stacked ? tile.clientWidth : tile.clientWidth / COLUMN_SHARES}px`;
      window.clearTimeout(freeRef.current);
      if (!next) {
        freeRef.current = window.setTimeout(() => {
          out.style.width = '';
        }, FOLD_DONE_MS);
      }
    }
    setShut(next);
  }, []);

  // Folded, the strip opens on a click anywhere.
  useEffect(() => {
    const strip = stripRef.current;

    if (strip === null) return;

    const onClick = (event: MouseEvent): void => {
      const onButton = event.target instanceof Element && event.target.closest('.live-fold') !== null;

      if (shutRef.current && !onButton) toggleFold();
    };

    strip.addEventListener('click', onClick);

    return () => strip.removeEventListener('click', onClick);
  }, [toggleFold]);

  return (
    <>
      <div className="b-sec live-head">
        <h2>{t('home.live.title')} <u className="ub">{t('home.live.titleMark')}</u></h2>
      </div>
      <div ref={tileRef} className={shut ? 'tile live shut' : 'tile live'}>
        <div className="live-l">
          <div ref={sheetRef} className="live-sheet">
            <div ref={holderRef} />
            {status !== 'ready' && (
              <div className="live-wait">{t(status === 'failed' ? 'home.live.failed' : 'home.live.loading')}</div>
            )}
          </div>
        </div>
        <div ref={stripRef} className="live-r">
          <button
            type="button"
            className="live-fold"
            aria-expanded={!shut}
            aria-controls={PANEL_ID}
            aria-label={t(shut ? 'home.live.showJson' : 'home.live.hideJson')}
            onClick={toggleFold}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6.25 3.75 10.5 8l-4.25 4.25" />
            </svg>
          </button>
          <div className="live-clip">
            <pre ref={outRef} id={PANEL_ID}>
              <span className="jx"><code>{panel !== null && <Rows rows={drawRows(panel.top, null, '')} />}</code></span>
              {panel?.cards.map((card) => (
                <JsonCard key={card.id} card={card} lit={card.id === panel.lit} link={card.id === link} />
              ))}
              <code ref={endRef} className="jx">{panel !== null && <Rows rows={drawRows(PANEL_END, null, '')} />}</code>
              <svg className="jrail" aria-hidden="true" style={rail.height > 0 ? { height: rail.height } : undefined}>
                {rail.paths.map((d, k) => <path key={k} d={d} />)}
              </svg>
            </pre>
          </div>
        </div>
      </div>
      <p className="live-more">
        <Link to="/demo">
          {t('home.live.more')}
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3.5 8h9M8.75 4.25 12.5 8l-3.75 3.75" />
          </svg>
        </Link>
      </p>
    </>
  );
};
