import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../contexts/I18nContext';
import { useCopyToClipboard } from '../../hooks/useCopyToClipboard';
import { cn } from '@/lib/utils';

/** How long the key stays on "Copied". */
const DONE_MS = 1800;

const CopyIcon = () => (
  <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
    <rect x="7" y="7" width="9.5" height="9.5" rx="2.2" />
    <path d="M4.6 12.5h-.4A1.7 1.7 0 0 1 2.5 10.8V4.2a1.7 1.7 0 0 1 1.7-1.7h6.6a1.7 1.7 0 0 1 1.7 1.7v.4" />
  </svg>
);

const CheckIcon = () => (
  <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4.5 10.5l3.5 3.5 7.5-8" />
  </svg>
);

interface CopyKeyProps {
  /** The text the key puts on the clipboard. */
  text: string;
  className?: string;
}

/**
 * The yellow Copy key of a dark block. It turns green and says "Copied" only
 * when the text really reached the clipboard.
 */
export const CopyKey: React.FC<CopyKeyProps> = ({ text, className }) => {
  const { t } = useI18n();
  const { copyToClipboard } = useCopyToClipboard();
  const [done, setDone] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    if (!(await copyToClipboard(text))) return;
    setDone(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setDone(false), DONE_MS);
  };

  return (
    <button type="button" className={cn('in-key', done && 'done', className)} onClick={() => void copy()} aria-live="polite">
      {done ? (
        <span className="b">
          <CheckIcon />
          {t('common.copied')}
        </span>
      ) : (
        <span className="a">
          <CopyIcon />
          {t('common.copy')}
        </span>
      )}
    </button>
  );
};
