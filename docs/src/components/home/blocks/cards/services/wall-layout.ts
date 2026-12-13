export interface WallLayout {
  /** The side of one icon. */
  size: number;
  cols: number;
  rows: number;
  gap: number;
  /** The height of the name under an icon; 0 when the icons carry no names. */
  label: number;
  labelFont: number;
  named: boolean;
  top: number;
  /** The left and top of each icon, in order. */
  places: Array<[number, number]>;
}

const NAMED_UP_TO = 12;

const sizeCap = (count: number): number => {
  if (count > NAMED_UP_TO) {
    return 132;
  }

  return [340, 300, 270][count - 1] ?? 240;
};

const firstGap = (count: number): number => {
  if (count > 60) {
    return 8;
  }

  return count > 24 ? 10 : 14;
};

/** The largest icon that fits `count` icons into a wall of `width` by `height`. */
const bestFit = (width: number, height: number, count: number, gap: number, label: number, cap: number): [number, number] => {
  let best: [number, number] = [0, 1];

  for (let cols = 1; cols <= count; cols += 1) {
    const rows = Math.ceil(count / cols);
    const size = Math.min((width - gap * (cols - 1)) / cols, (height - (gap + label) * (rows - 1) - label) / rows, cap);

    if (size > best[0] + 0.5) {
      best = [size, cols];
    }
  }

  return best;
};

/**
 * Where `count` icons sit in a wall of `width` by `height`.
 * Twelve or fewer carry their names and sit in centered rows of even length
 * (10 is 4, 3, 3, not 4, 4, 2); more fill a plain grid.
 */
export const layWall = (width: number, height: number, count: number): WallLayout => {
  const named = count <= NAMED_UP_TO;
  const cap = sizeCap(count);
  let gap = firstGap(count);
  let label = named ? 26 : 0;
  let best: [number, number] = [0, 1];

  // Bigger icons get a bigger name and more air; the sizes are then worked out once more with those.
  for (let pass = 0; pass < 2; pass += 1) {
    best = bestFit(width, height, count, gap, label, cap);

    if (named) {
      label = Math.round(Math.max(26, Math.min(44, best[0] * 0.17)));
      gap = Math.round(Math.max(14, best[0] * 0.1));
    }
  }

  const [size, cols] = best;
  const rows = Math.ceil(count / cols);
  const top = Math.max(0, (height - rows * (size + label) - (rows - 1) * gap) / 2);
  const places: Array<[number, number]> = [];

  if (named) {
    const per = Math.floor(count / rows);
    const more = count % rows;

    for (let row = 0; row < rows; row += 1) {
      const inRow = per + (row < more ? 1 : 0);
      const left = (width - inRow * size - (inRow - 1) * gap) / 2;

      for (let col = 0; col < inRow; col += 1) {
        places.push([left + col * (size + gap), top + row * (size + gap + label)]);
      }
    }
  } else {
    for (let at = 0; at < count; at += 1) {
      places.push([(at % cols) * (size + gap), top + Math.floor(at / cols) * (size + gap + label)]);
    }
  }

  return {
    size,
    cols,
    rows,
    gap,
    label,
    labelFont: named ? Number(Math.max(13, Math.min(22, label * 0.5)).toFixed(1)) : 13,
    named,
    top,
    places,
  };
};
