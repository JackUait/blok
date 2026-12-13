import { useEffect, useRef } from 'react';
import { useI18n } from '../../../../contexts/I18nContext';
import { GREETINGS, LANGUAGE_COUNT } from './hello/greetings';
import { startHello, type HelloPlayer } from './hello/player';

/** The card counts as on screen once this much of it shows. */
const SEEN = .25;

/** The slider card that writes Hello in every language Blok speaks. */
export const LanguagesCard: React.FC = () => {
  const { t } = useI18n();
  const card = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), word = useRef<HTMLSpanElement>(null);
  const player = useRef<HelloPlayer | null>(null);
  const first = GREETINGS[0];

  useEffect(() => {
    if (!card.current || !box.current || !word.current) return undefined;

    const hello = startHello({ box: box.current, word: word.current, still: window.matchMedia('(prefers-reduced-motion: reduce)').matches });
    // The observer also sees the slider's own clipping, so the pen rests while another card is shown.
    const watcher = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];

      hello.setVisible(last.isIntersecting && last.intersectionRatio >= SEEN);
    }, { threshold: [0, SEEN] });

    player.current = hello;
    watcher.observe(card.current);

    return () => {
      watcher.disconnect();
      hello.stop();
      player.current = null;
    };
  }, []);

  return (
    <div className="tile nc slide hc hc-big" data-toy="blue" ref={card}>
      <div className="nc-head"><h3>{t('home.slider.languagesCaption').replace('{count}', String(LANGUAGE_COUNT))}</h3></div>
      <div className="hello-box" data-at="center" ref={box}>
        {/* The player writes into this element and renames it; React must never give it children. */}
        <span
          className="hw"
          data-f={first.face}
          role="button"
          tabIndex={0}
          aria-label={first.word}
          lang={first.code}
          ref={word}
          onClick={() => player.current?.next()}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            player.current?.next();
          }}
        />
      </div>
    </div>
  );
};
