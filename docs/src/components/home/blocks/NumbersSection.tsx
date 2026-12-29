import { useI18n } from '../../../contexts/I18nContext';
import { cn } from '@/lib/utils';

const GREETINGS = ['Hello', 'Привет', 'こんにちは', '你好', '안녕하세요', 'مرحبا', 'שלום', 'नमस्ते', 'Γειά σου', 'Xin chào', 'Olá', 'สวัสดี', 'Hola', 'Bonjour', 'Ciao', 'Cześć', 'Merhaba', 'გამარჯობა'];

export const NumbersSection: React.FC = () => {
  const { t } = useI18n();
  const cards = [
    { id: 'blocks', words: t('home.numbers.blocksList').split(', '), wide: true, main: true },
    { id: 'languages', words: GREETINGS, wide: true },
    { id: 'views' },
    { id: 'properties' },
    { id: 'embeds' },
  ];

  return (
    <section className="f-pad dark" data-blok-testid="numbers-section">
      <div className="f-wrap">
        <h2>{t('home.numbers.title')}</h2>
        <div className="f-nums">
          {cards.map(({ id, words, wide, main }) => (
            <div key={id} className={cn(wide === true && 'is-wide', main === true && 'is-main')}>
              <b>{t(`home.numbers.${id}Value`)}</b>
              {words !== undefined && (
                <div className="f-words">
                  {words.map((word) => <span key={word} dir="auto">{word}</span>)}
                </div>
              )}
              <p>{t(`home.numbers.${id}Label`)}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
