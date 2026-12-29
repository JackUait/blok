import { cn } from '@/lib/utils';
import type { DemoName } from './demos';
import { LiveBlok } from './LiveBlok';

interface ShotProps {
  demo: DemoName;
  /** Says what the picture shows. */
  alt: string;
  width: number;
  phoneWidth: number;
  auto?: boolean;
  className?: string;
  liveClassName?: string;
  onReady?: () => void;
}

/** A live Blok shown as a picture: a frame around an editor nobody can press. */
export const Shot: React.FC<ShotProps> = ({ alt, className, liveClassName, ...live }) => (
  <div className={cn('f-shot', className)} role="img" aria-label={alt}>
    <LiveBlok {...live} className={liveClassName} />
  </div>
);
