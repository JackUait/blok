import { useI18n } from '../../../contexts/I18nContext';
import { HomeSection } from '../HomeSection';

// An archived version is served from /v/…/ and keeps its own copy of the picture.
const BASE = `${import.meta.env.BASE_URL}home/board-`;
const WIDTHS = [1920, 2560, 3840];
const SIZES = '(min-width: 1128px) 1080px, calc(100vw - 48px)';

const srcSet = (theme: string, format: string): string =>
  WIDTHS.map((width) => `${BASE}${theme}-${width}.${format} ${width}w`).join(', ');

export const BoardSection: React.FC = () => {
  const { t } = useI18n();

  return (
    <HomeSection title={t('home.board.title')} lead={t('home.board.lead')}>
      {/* Both themes are in the markup and the stylesheet shows one. A hidden lazy picture is never downloaded. */}
      {['light', 'dark'].map((theme) => (
        <picture key={theme} className="shot" data-theme-shot={theme}>
          <source type="image/avif" srcSet={srcSet(theme, 'avif')} sizes={SIZES} />
          <source type="image/webp" srcSet={srcSet(theme, 'webp')} sizes={SIZES} />
          <img src={`${BASE}${theme}-1920.jpg`} srcSet={srcSet(theme, 'jpg')} sizes={SIZES} alt={t('home.board.alt')} width={1920} height={1200} loading="lazy" decoding="async" />
        </picture>
      ))}
    </HomeSection>
  );
};
