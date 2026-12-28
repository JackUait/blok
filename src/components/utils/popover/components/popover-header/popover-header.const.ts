/**
 * Tailwind CSS classes for popover header component
 */
export const css = {
  root: 'grid grid-cols-[1fr_auto_1fr] items-center shrink-0 h-(--blok-touch-target)',
  text: 'col-start-2 min-w-0 truncate text-base font-semibold text-text',
  close: 'col-start-3 justify-self-end border-0 bg-transparent h-full px-(--blok-space-4) text-base text-text cursor-pointer',
  backButton: 'col-start-1 row-start-1 flex items-center justify-center p-0 border-0 bg-transparent w-(--blok-phone-sheet-back) h-full text-icon cursor-pointer outline-hidden [&_svg]:block [&_svg]:w-6 [&_svg]:h-6 [&_svg_[stroke-width]]:[stroke-width:1.0417px]',
};
