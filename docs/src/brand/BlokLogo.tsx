import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { characterMarkup, lettersMarkup, LOGO } from "./logo-geometry";
import { mountLogoCharacter } from "./stage";
import "./BlokLogo.css";

interface BlokLogoProps {
  /** The font size of the letters, in px. The capitals are 78% of it. */
  size?: number;
  className?: string;
}

const em = (units: number): string => `${Number((units / 1000).toFixed(4))}em`;

const BOX = `${LOGO.box.x} ${LOGO.box.y} ${LOGO.box.width} ${LOGO.box.height}`;
const LETTERS_HTML = { __html: lettersMarkup() };
// Set as HTML so React never touches what is inside: the rig swaps it for his live drawing.
const STILL_HTML = { __html: characterMarkup() };
const CHARACTER_STYLE = {
  left: em(LOGO.characterLeft - LOGO.box.x),
  top: em(LOGO.characterTop - LOGO.box.y),
  width: em(LOGO.characterSize),
  height: em(LOGO.characterSize),
};

/** The Blok logo: the word with Blok himself as its o. He is alive once the page runs. */
export const BlokLogo: React.FC<BlokLogoProps> = ({ size = 28, className }) => {
  const root = useRef<HTMLSpanElement>(null);
  const character = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (root.current === null || character.current === null) return;
    // In a link, the whole link wakes him, not only the logo's own box.
    return mountLogoCharacter(character.current, LOGO.lineUnits, root.current.closest("a") ?? root.current);
  }, []);

  return (
    <span
      ref={root}
      role="img"
      aria-label="Blok"
      className={cn("blok-logo", className)}
      style={{ fontSize: size, width: em(LOGO.box.width), height: em(LOGO.box.height) }}
      data-blok-testid="logo"
    >
      <svg className="blok-logo-letters" viewBox={BOX} aria-hidden="true" focusable="false" dangerouslySetInnerHTML={LETTERS_HTML} />
      <span
        ref={character}
        className="blok-logo-character"
        style={CHARACTER_STYLE}
        data-blok-testid="logo-character"
        dangerouslySetInnerHTML={STILL_HTML}
      />
    </span>
  );
};
