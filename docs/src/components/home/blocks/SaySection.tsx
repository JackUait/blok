import { Fragment, useRef } from 'react';
import { useI18n } from '../../../contexts/I18nContext';
import { clamp, wordGlow } from '../../film/scene-math';
import { useScene, type Scene } from '../../film/useScene';

/** The words start to light while the sentence is still coming up, a third of a screen early. */
const EARLY = 0.35;
/** All lit before the end, so the whole sentence can be read. */
const LIT_BY = 0.82;

const glow: Scene = (el, { rect, still }) => {
  const words = el.querySelectorAll<HTMLElement>('span');
  const early = window.innerHeight * EARLY;
  const q = still ? 1 : clamp((early - rect.top) / (early + (rect.height - window.innerHeight) * LIT_BY));

  words.forEach((word, index) => word.style.setProperty('--k', wordGlow(q, index, words.length).toFixed(3)));
};

/** One sentence that lights up word by word. */
export const SaySection: React.FC = () => {
  const { t } = useI18n();
  const ref = useRef<HTMLElement>(null);

  useScene(ref, glow);

  return (
    <section ref={ref} className="f-pin f-say" data-blok-testid="say-section">
      <div className="f-stage">
        <p className="f-wrap">
          {t('home.say').split(' ').map((word, index) => (
            <Fragment key={index}><span>{word}</span>{' '}</Fragment>
          ))}
        </p>
      </div>
    </section>
  );
};
