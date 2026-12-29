/** Blok himself, standing still and blinking. The eyes take the sheet's color, so they read as holes. */
export const BlokFace: React.FC = () => (
  <svg className="hero-face" viewBox="2 0 16 20" aria-hidden="true">
    <path
      d="M5.900 3.300c2 .5 2.900-2.800 1.400-2.600s-1 3.100 1.200 2.800c1.600-.2 2.200-2.200 1-2.200s-.7 2.500 1.300 2.300c1.600-.2 2.200-2.800 1-2.700s-.6 2.600 1 2.800c.6.1 1-.1 1.300-.5"
      fill="none"
      stroke="currentColor"
      strokeWidth=".8"
      strokeLinecap="round"
    />
    <rect x="2.6" y="4.9" width="14.8" height="14.8" rx="4.6" fill="currentColor" />
    <rect className="hero-eye" x="7" y="9.9" width="1.8" height="3.4" rx=".9" />
    <rect className="hero-eye" x="11.2" y="9.9" width="1.8" height="3.4" rx=".9" />
  </svg>
);
