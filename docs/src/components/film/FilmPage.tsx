import { useEffect, useRef } from 'react';
import { useScene } from './useScene';

/** Half the bar's height: the section under this line is the one the bar sits on. */
const BAR_MIDDLE = 30;

/** A page of full-width scenes. The bar turns dark while a dark scene is under it. */
export const FilmPage: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const ref = useRef<HTMLDivElement>(null);

  useScene(ref, (el) => {
    const under = [...el.children].find((section) => {
      const { top, bottom } = section.getBoundingClientRect();

      return top <= BAR_MIDDLE && bottom > BAR_MIDDLE;
    });

    document.querySelector('[data-nav]')?.classList.toggle('dark', under?.classList.contains('dark') === true);
  });

  useEffect(() => () => document.querySelector('[data-nav]')?.classList.remove('dark'), []);

  return <div ref={ref} className="film">{children}</div>;
};
