import { useI18n } from '../../../contexts/I18nContext';
import type { DemoName } from '../../film/demos';
import { LiveBlok } from '../../film/LiveBlok';
import { Rail } from '../../film/Rail';
import { cn } from '@/lib/utils';

interface Part {
  demo: DemoName;
  wide?: boolean;
  /** Taller than its card: shown from the top. */
  tall?: boolean;
}

export const PARTS: Part[] = [
  { demo: 'callout' },
  { demo: 'todo' },
  { demo: 'table', wide: true },
  { demo: 'toggle' },
  { demo: 'audio' },
  { demo: 'video', wide: true },
  { demo: 'tabs' },
  { demo: 'code' },
  { demo: 'marks' },
  { demo: 'heads' },
  { demo: 'mermaid', wide: true },
  { demo: 'latex' },
  { demo: 'quote' },
  { demo: 'columns' },
  { demo: 'image' },
  { demo: 'lists' },
  { demo: 'toc', tall: true },
  { demo: 'bookmark', wide: true },
  { demo: 'file', tall: true },
];

/** Live blocks a reader can play with, in a row that scrolls sideways. */
export const PartsSection: React.FC = () => {
  const { t } = useI18n();

  return (
    <section className="f-pad" data-blok-testid="parts-section">
      <h2 className="f-wrap">{t('home.parts.title')}</h2>
      <Rail label={t('home.parts.label')} className="f-rail">
        {PARTS.map(({ demo, wide = false, tall = false }) => (
          <article key={demo} className={wide ? 'is-wide' : undefined}>
            <div className={cn('f-pic', tall && 'is-tall')}>
              <LiveBlok demo={demo} auto still={false} width={wide ? 620 : 344} phoneWidth={300} />
            </div>
            <p>
              <b>{t(`home.parts.items.${demo}.title`)}.</b> {t(`home.parts.items.${demo}.text`)}
            </p>
          </article>
        ))}
      </Rail>
    </section>
  );
};
