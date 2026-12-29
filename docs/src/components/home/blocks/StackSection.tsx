import { useState } from 'react';
import { CopyKey } from '../../common/CopyKey';
import { HomeSection } from '../HomeSection';
import { useI18n } from '../../../contexts/I18nContext';
import { BLOK_VERSION } from '../../../utils/constants';
import { trackEvent, ANALYTICS_EVENTS } from '@/lib/analytics';

interface Stack {
  /** Also the i18n key prefix under home.frameworks. */
  id: 'vanilla' | 'react' | 'vue' | 'svelte' | 'solid' | 'angular' | 'cdn';
  code: string;
}

const STACKS: Stack[] = [
  {
    id: 'vanilla',
    code: `import { Blok, defaultTools } from '@bloklabs/core/full';

new Blok({
  holder: 'editor',
  tools: defaultTools,
});`,
  },
  {
    id: 'react',
    code: `import { useBlok, BlokContent } from '@bloklabs/react';
import { defaultTools } from '@bloklabs/core/full';

function Editor() {
  const editor = useBlok({ tools: defaultTools });
  return <BlokContent editor={editor} />;
}`,
  },
  {
    id: 'vue',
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
    code: `<script>
  import { BlokEditor } from '@bloklabs/svelte';
  import { defaultTools } from '@bloklabs/core/full';
</script>

<BlokEditor tools={defaultTools} />`,
  },
  {
    id: 'solid',
    code: `import { BlokEditor } from '@bloklabs/solid';
import { defaultTools } from '@bloklabs/core/full';

export function Editor() {
  return <BlokEditor tools={defaultTools} />;
}`,
  },
  {
    id: 'angular',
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

/** The seven ways to add Blok to an app, one code sample at a time. */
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
    <HomeSection title={t('home.frameworks.title')}>
      <div className="stk">
        <div className="tabs" role="group" aria-label={t('home.frameworks.groupLabel')}>
          {STACKS.map((stack, index) => (
            <button key={stack.id} type="button" aria-pressed={index === selected} onClick={() => select(index, stack.id)}>
              {t(`home.frameworks.${stack.id}Name`)}
            </button>
          ))}
        </div>
        <div className="stk-code">
          <pre className="cw-pre">{highlight(current.code)}</pre>
          <CopyKey text={current.code} />
        </div>
      </div>
    </HomeSection>
  );
};
