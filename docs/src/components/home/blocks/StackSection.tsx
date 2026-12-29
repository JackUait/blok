import { useEffect, useRef, useState } from 'react';
import { siAngular, siHtml5, siJavascript, siReact, siSolid, siSvelte, siVuedotjs } from 'simple-icons';
import { LiveBlok } from '../../film/LiveBlok';
import { useCopyToClipboard } from '../../../hooks/useCopyToClipboard';
import { useI18n } from '../../../contexts/I18nContext';
import { BLOK_VERSION } from '../../../utils/constants';
import { trackEvent, ANALYTICS_EVENTS } from '@/lib/analytics';

interface Stack {
  /** Also the i18n key prefix under home.frameworks. */
  id: 'vanilla' | 'react' | 'vue' | 'svelte' | 'solid' | 'angular' | 'cdn';
  code: string;
  file: string;
  /** The install command. Without one there is nothing to install. */
  install?: string;
  mark: string;
  /** The framework's own color, and the ink that reads on it. */
  brand: string;
  ink: string;
}

const DARK = '#1f2328';
const LIGHT = '#ffffff';

const STACKS: Stack[] = [
  {
    id: 'vanilla',
    file: 'main.js',
    install: 'npm install @bloklabs/core',
    mark: siJavascript.path,
    brand: '#f7df1e',
    ink: DARK,
    code: `import { Blok, allTools } from '@bloklabs/core/full';

new Blok({
  holder: 'editor',
  tools: allTools,
});`,
  },
  {
    id: 'react',
    file: 'Editor.jsx',
    install: 'npm install @bloklabs/react @bloklabs/core',
    mark: siReact.path,
    brand: '#61dafb',
    ink: DARK,
    code: `import { useBlok, BlokContent } from '@bloklabs/react';
import { allTools } from '@bloklabs/core/full';

function Editor() {
  const editor = useBlok({ tools: allTools });
  return <BlokContent editor={editor} />;
}`,
  },
  {
    id: 'vue',
    file: 'Editor.vue',
    install: 'npm install @bloklabs/vue @bloklabs/core',
    mark: siVuedotjs.path,
    brand: '#41b883',
    ink: DARK,
    code: `<script setup>
import { useBlok, BlokContent } from '@bloklabs/vue';
import { allTools } from '@bloklabs/core/full';

const editor = useBlok({ tools: allTools });
</script>

<template>
  <BlokContent :editor="editor" />
</template>`,
  },
  {
    id: 'svelte',
    file: 'Editor.svelte',
    install: 'npm install @bloklabs/svelte @bloklabs/core',
    mark: siSvelte.path,
    brand: '#ff3e00',
    ink: LIGHT,
    code: `<script>
  import { BlokEditor } from '@bloklabs/svelte';
  import { allTools } from '@bloklabs/core/full';
</script>

<BlokEditor tools={allTools} />`,
  },
  {
    id: 'solid',
    file: 'Editor.jsx',
    install: 'npm install @bloklabs/solid @bloklabs/core',
    mark: siSolid.path,
    brand: '#2c4f7c',
    ink: LIGHT,
    code: `import { BlokEditor } from '@bloklabs/solid';
import { allTools } from '@bloklabs/core/full';

export function Editor() {
  return <BlokEditor tools={allTools} />;
}`,
  },
  {
    id: 'angular',
    file: 'editor.component.ts',
    install: 'npm install @bloklabs/angular @bloklabs/core',
    mark: siAngular.path,
    brand: '#e40035',
    ink: LIGHT,
    code: `import { Component } from '@angular/core';
import { BlokEditorComponent } from '@bloklabs/angular';
import { allTools } from '@bloklabs/core/full';

@Component({
  selector: 'app-editor',
  standalone: true,
  imports: [BlokEditorComponent],
  template: \`<blok-editor [tools]="tools" />\`,
})
export class EditorComponent {
  tools = allTools;
}`,
  },
  {
    id: 'cdn',
    file: 'index.html',
    mark: siHtml5.path,
    brand: '#e34f26',
    ink: LIGHT,
    // Pinned to the published version, so a later release cannot change what a pasted snippet loads.
    code: `<div id="editor"></div>
<script src="https://unpkg.com/@bloklabs/core@${BLOK_VERSION}/dist/blok.iife.js"></script>
<script>
  new BlokEditor.Blok({
    holder: 'editor',
    tools: BlokEditor.allTools,
  });
</script>`,
  },
];

/** Strings, tags, keywords, decorators: in this order, so a keyword inside a string stays a string. */
const TOKEN =
  /('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`]*`)|(<\/?[A-Za-z][\w-]*|\/?>)|\b(import|from|new|const|function|return|export|class)\b|(@[A-Za-z]+)/g;

const tokenClass = (match: RegExpMatchArray): string => {
  if (match[1] !== undefined) return 'hk-s';
  if (match[2] !== undefined) return 'hk-t';
  if (match[3] !== undefined) return 'hk-k';

  return 'hk-d';
};

const highlight = (code: string): React.ReactNode[] => {
  const out: React.ReactNode[] = [];
  let last = 0;

  for (const match of code.matchAll(TOKEN)) {
    out.push(code.slice(last, match.index));
    out.push(
      <span key={match.index} className={tokenClass(match)}>
        {match[0]}
      </span>,
    );
    last = match.index + match[0].length;
  }
  out.push(code.slice(last));

  return out;
};

/** How long a pressed copy key shows its check. */
const DONE_MS = 1400;
/** Each line of code comes in a little after the one above it. */
const LINE_DELAY_MS = 22;

const CopyButton: React.FC<{ label: string; text: string }> = ({ label, text }) => {
  const { t } = useI18n();
  const { copyToClipboard } = useCopyToClipboard();
  const [done, setDone] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async (): Promise<void> => {
    if (!(await copyToClipboard(text))) return;
    setDone(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setDone(false), DONE_MS);
  };

  return (
    <button type="button" aria-label={done ? t('common.copied') : label} onClick={() => void copy()}>
      <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {done ? (
          <path d="m4.5 10.5 3.8 3.8 7.2-8" />
        ) : (
          <>
            <rect x="7" y="7" width="9.5" height="9.5" rx="2.5" />
            <path d="M13 4.2A2 2 0 0 0 11.3 3.500H6A2.500 2.500 0 0 0 3.500 6v5.300A2 2 0 0 0 4.200 13" />
          </>
        )}
      </svg>
    </button>
  );
};

/** The seven ways to add Blok to an app: the code in front, the editor it makes behind. */
export const StackSection: React.FC = () => {
  const { t } = useI18n();
  const [selected, setSelected] = useState(1);
  const [height, setHeight] = useState<number | undefined>(undefined);
  const pre = useRef<HTMLPreElement>(null);
  const current = STACKS[selected] ?? STACKS[0];

  // The window follows the code's height, and a height only moves smoothly between two numbers.
  useEffect(() => {
    const code = pre.current;

    if (code === null) return undefined;

    const watch = new ResizeObserver(() => setHeight(code.offsetHeight));

    watch.observe(code);

    return () => watch.disconnect();
  }, []);

  const select = (index: number, id: Stack['id']): void => {
    if (index === selected) return;
    setSelected(index);
    trackEvent(ANALYTICS_EVENTS.frameworkCardExpand, { framework: id });
  };

  return (
    <section className="f-pad f-stk" style={{ '--glow': current.brand } as React.CSSProperties} data-blok-testid="stack-section">
      <div className="f-wrap">
        <h2 className="f-center">{t('home.frameworks.title')}</h2>
        <div className="f-marks" role="group" aria-label={t('home.frameworks.groupLabel')}>
          {STACKS.map(({ id, mark, brand, ink }, index) => (
            <button
              key={id}
              type="button"
              aria-pressed={index === selected}
              style={{ '--brand': brand, '--brand-ink': ink } as React.CSSProperties}
              onClick={() => select(index, id)}
            >
              <span className="f-mark">
                <svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor" aria-hidden="true"><path d={mark} /></svg>
              </span>
              {t(`home.frameworks.${id}Name`)}
            </button>
          ))}
        </div>
        <div className="f-windows">
          <div className="f-shot f-try" role="group" aria-label={t('home.frameworks.tryLabel')}>
            <LiveBlok demo="try" still={false} />
          </div>
          <div className="f-shot f-src">
            <div className="f-src-bar">
              <span>{current.file}</span>
              <CopyButton key={current.id} label={t('home.frameworks.copyCode')} text={current.code} />
            </div>
            <div className="f-src-code" style={{ height }}>
              <pre ref={pre} className="cw-pre">
                {current.code.split('\n').map((line, index, lines) => (
                  <span key={`${current.id}-${index}`} style={{ animationDelay: `${index * LINE_DELAY_MS}ms` }}>
                    {highlight(line)}
                    {index < lines.length - 1 && '\n'}
                  </span>
                ))}
              </pre>
            </div>
            <div className="f-src-bar f-src-install">
              {current.install === undefined ? (
                <span>{t('home.frameworks.noInstall')}</span>
              ) : (
                <>
                  <code>{current.install}</code>
                  <CopyButton key={current.id} label={t('home.frameworks.copyCommand')} text={current.install} />
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
