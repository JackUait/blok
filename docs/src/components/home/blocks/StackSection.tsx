import { useState } from 'react';
import { siAngular, siHtml5, siJavascript, siReact, siSolid, siSvelte, siVuedotjs } from 'simple-icons';
import { CopyKey } from '../../common/CopyKey';
import { useI18n } from '../../../contexts/I18nContext';
import { BLOK_VERSION } from '../../../utils/constants';
import { trackEvent, ANALYTICS_EVENTS } from '@/lib/analytics';

interface Stack {
  /** Also the i18n key prefix under home.frameworks. */
  id: 'vanilla' | 'react' | 'vue' | 'svelte' | 'solid' | 'angular' | 'cdn';
  file: string;
  /** The brand color that fills the selected block. */
  color: string;
  /** Ink on the brand color. */
  ink: string;
  /** The brand mark, a 24-unit path. */
  mark: string;
  code: string;
}

const DARK_INK = '#1c1c1b';

const STACKS: Stack[] = [
  {
    id: 'vanilla',
    file: 'editor.ts',
    color: '#F7DF1E',
    ink: DARK_INK,
    mark: siJavascript.path,
    code: `import { Blok, defaultTools } from '@bloklabs/core/full';

new Blok({
  holder: 'editor',
  tools: defaultTools,
});`,
  },
  {
    id: 'react',
    file: 'Editor.tsx',
    color: '#61DAFB',
    ink: DARK_INK,
    mark: siReact.path,
    code: `import { useBlok, BlokContent } from '@bloklabs/react';
import { defaultTools } from '@bloklabs/core/full';

function Editor() {
  const editor = useBlok({ tools: defaultTools });
  return <BlokContent editor={editor} />;
}`,
  },
  {
    id: 'vue',
    file: 'Editor.vue',
    color: '#4FC08D',
    ink: DARK_INK,
    mark: siVuedotjs.path,
    code: `<script setup>
import { useBlok, BlokContent } from '@bloklabs/vue';
import { defaultTools } from '@bloklabs/core/full';

const editor = useBlok({ tools: defaultTools });
</script>

<template>
  <BlokContent :editor="editor" />
</template>`,
  },
  {
    id: 'svelte',
    file: 'Editor.svelte',
    color: '#FF3E00',
    ink: DARK_INK,
    mark: siSvelte.path,
    code: `<script>
  import { BlokEditor } from '@bloklabs/svelte';
  import { defaultTools } from '@bloklabs/core/full';
</script>

<BlokEditor tools={defaultTools} />`,
  },
  {
    id: 'solid',
    file: 'Editor.tsx',
    color: '#2C4F7C',
    ink: '#fff',
    mark: siSolid.path,
    code: `import { BlokEditor } from '@bloklabs/solid';
import { defaultTools } from '@bloklabs/core/full';

export function Editor() {
  return <BlokEditor tools={defaultTools} />;
}`,
  },
  {
    id: 'angular',
    file: 'editor.component.ts',
    color: '#DD0031',
    ink: '#fff',
    mark: siAngular.path,
    code: `import { Component } from '@angular/core';
import { BlokEditorComponent } from '@bloklabs/angular';
import { defaultTools } from '@bloklabs/core/full';

@Component({
  selector: 'app-editor',
  standalone: true,
  imports: [BlokEditorComponent],
  template: \`<blok-editor [tools]="tools" />\`,
})
export class EditorComponent {
  tools = defaultTools;
}`,
  },
  {
    id: 'cdn',
    file: 'index.html',
    color: '#E34F26',
    ink: DARK_INK,
    mark: siHtml5.path,
    // Pinned to the published version, so a later release cannot change what a pasted snippet loads.
    code: `<div id="editor"></div>
<script src="https://unpkg.com/@bloklabs/core@${BLOK_VERSION}/dist/blok.iife.js"></script>
<script>
  new BlokEditor.Blok({
    holder: 'editor',
    tools: BlokEditor.defaultTools,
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

const brand = (stack: Stack, withInk: boolean): React.CSSProperties => {
  const vars: Record<string, string> = withInk ? { '--c': stack.color, '--ci': stack.ink } : { '--c': stack.color };

  return vars;
};

/** The "Drop Blok into your stack" heading, the seven framework blocks and the code window. */
export const StackSection: React.FC = () => {
  const { t } = useI18n();
  const [selected, setSelected] = useState(0);
  const current = STACKS[selected] ?? STACKS[0];

  const select = (index: number, id: Stack['id']): void => {
    if (index === selected) return;
    setSelected(index);
    trackEvent(ANALYTICS_EVENTS.frameworkCardExpand, { framework: id });
  };

  return (
    <>
      <div className="b-sec">
        <h2>{t('home.frameworks.title')}</h2>
      </div>
      <div className="fwsec" id="fwsec">
        <div className="fwb-col">
          {STACKS.map((stack, index) => (
            <button
              key={stack.id}
              type="button"
              className="fwb"
              aria-pressed={index === selected}
              style={brand(stack, true)}
              onClick={() => select(index, stack.id)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={stack.mark} />
              </svg>
              <span>
                <b>{t(`home.frameworks.${stack.id}Name`)}</b>
                <small>{t(`home.frameworks.${stack.id}Tagline`)}</small>
              </span>
            </button>
          ))}
        </div>
        <div className="tile t-fwcode wide cw" style={brand(current, false)}>
          <div className="cw-top">
            <span className="cw-file cw-dot">{current.file}</span>
            <CopyKey text={current.code} />
          </div>
          <pre className="cw-pre">{highlight(current.code)}</pre>
        </div>
      </div>
    </>
  );
};
