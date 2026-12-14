import { useEffect, useRef, useState, type RefObject } from "react";

/** Below this the page is still at its top, where the bar sits in place anyway. */
const NEAR_TOP = 120;

/**
 * The bar is pinned to the top of the screen. Scrolling down slides it away,
 * scrolling up brings it back. While it is back over the page, <html> carries
 * `data-nav-shown` and `--nav-room`, so sticky side panels can step below it.
 */
export const useBarFollows = (bar: RefObject<HTMLElement | null>, pinned: boolean): boolean => {
  const [hidden, setHidden] = useState(false);
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;

  useEffect(() => {
    if (pinned) setHidden(false);
  }, [pinned]);

  useEffect(() => {
    const root = document.documentElement;
    let lastY = window.scrollY;
    // A jump to an anchor may scroll up. The bar would then cover what the reader jumped to.
    let jumping = false;

    const mark = (shown: boolean) => {
      if (shown === root.hasAttribute("data-nav-shown")) return;
      if (shown) {
        const el = bar.current;
        const top = el ? parseFloat(getComputedStyle(el).top) || 0 : 0;
        root.style.setProperty("--nav-room", `${(el?.offsetHeight ?? 0) + top}px`);
        root.setAttribute("data-nav-shown", "");
      } else {
        root.removeAttribute("data-nav-shown");
      }
    };

    const onScroll = () => {
      const y = window.scrollY;
      const down = y > lastY;
      const up = y < lastY;
      lastY = y;
      let hide: boolean;
      if (pinnedRef.current || y <= NEAR_TOP) hide = false;
      else if (jumping) hide = true;
      else if (down) hide = true;
      else if (up) hide = false;
      else return;
      setHidden(hide);
      mark(!hide && y > NEAR_TOP);
    };

    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (!link || !link.hash || link.pathname !== window.location.pathname) return;
      jumping = true;
      if (window.scrollY > NEAR_TOP) {
        setHidden(true);
        mark(false);
      }
    };
    const onUserScroll = () => {
      jumping = false;
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("click", onClick, true);
    for (const type of ["wheel", "touchmove", "keydown"] as const) {
      window.addEventListener(type, onUserScroll, { passive: true });
    }
    return () => {
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("click", onClick, true);
      for (const type of ["wheel", "touchmove", "keydown"] as const) {
        window.removeEventListener(type, onUserScroll);
      }
      mark(false);
    };
  }, [bar]);

  return hidden;
};
