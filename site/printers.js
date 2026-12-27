// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
//
// The printers you can choose in Setup, and how a bin goes on each one's plate.
// Sizes come from Bambu Studio's own printer profiles. Height is left out, as the tallest bin fits them all.

const EDGE = 1; // kept from the corner a printer reserves for itself
const TIGHT = 5; // less room than this beside the bin leaves none for a brim
const DIAGONAL_EDGE = 3; // kept from the plate edge when the bin's corners point at it

const CORNER = { x: 18, y: 28 }; // the front left corner the X1 and P1 printers keep for themselves

// `zones` are the parts of the plate a nozzle can reach, as [left, right]. One color needs only one nozzle. With two,
// the part both reach comes first, so changing the nozzle in Bambu Studio doesn't mean moving the bin.
// `isUntried` marks the ones whose start code needs a newer Bambu Studio than we could run.
const square = (size, more) => ({ depth: size, zones: [[0, size]], ...more });
export const PRINTERS = {
  x1c: { name: 'X1 Carbon', ...square(256, { corner: CORNER }) },
  x1e: { name: 'X1E', ...square(256, { corner: CORNER }) },
  p1s: { name: 'P1S', ...square(256, { corner: CORNER }) },
  p1p: { name: 'P1P', ...square(256, { corner: CORNER }) },
  p2s: { name: 'P2S', ...square(256, { isUntried: true }) },
  p3c: { name: 'P3C', ...square(256, { isUntried: true }) },
  x2d: {
    name: 'X2D',
    depth: 256,
    zones: [
      [20.5, 256],
      [0, 256],
    ],
    isUntried: true,
  },
  a1: { name: 'A1', ...square(256) },
  a1mini: { name: 'A1 mini', ...square(180) },
  a2l: { name: 'A2L', depth: 320, zones: [[0, 330]], isUntried: true },
  h2s: { name: 'H2S', depth: 320, zones: [[0, 340]] },
  h2d: {
    name: 'H2D',
    depth: 320,
    zones: [
      [25, 325],
      [0, 325],
    ],
    isUntried: true,
  },
  h2dpro: {
    name: 'H2D Pro',
    depth: 320,
    zones: [
      [25, 325],
      [0, 325],
    ],
    isUntried: true,
  },
  h2c: {
    name: 'H2C',
    depth: 320,
    zones: [
      [25, 325],
      [0, 325],
    ],
    isUntried: true,
  },
  h3c: { name: 'H3C', depth: 320, zones: [[0, 330]], isUntried: true },
};
export const DEFAULT_PRINTER = 'x1c';

/** The widest bin a printer can make in one color, and the longest, in mm. */
export function printArea({ zones, depth }) {
  return { width: Math.max(...zones.map(([left, right]) => right - left)), length: depth };
}

/** The print area in words. */
export function describeArea(printer) {
  const { width, length } = printArea(printer);
  const { corner } = printer;
  const less = corner ? `, less the ${corner.x} × ${corner.y} mm front left corner it keeps for itself` : '';
  return `${width} × ${length} mm${less}`;
}

/** Puts a box in the middle of a zone, or beside the reserved corner. Gives back null when it can't go there. */
function placeIn([left, right], { depth, corner }, width, length) {
  if (width > right - left || length > depth) return null;
  const place = { x: (left + right) / 2, y: depth / 2 };
  if (!corner) return place;
  const clear = { x: corner.x + width / 2, y: corner.y + length / 2 };
  if (clear.x <= place.x || clear.y <= place.y) return place;
  // Off center by as little as clears the corner, and by EDGE more when there is room for it.
  if (clear.y + length / 2 <= depth) return { ...place, y: Math.min(clear.y + EDGE, depth - length / 2) };
  if (clear.x + width / 2 <= right) return { ...place, x: Math.min(clear.x + EDGE, right - width / 2) };
  return null;
}

/**
 * How a footprint goes on a printer's plate: { x, y, angle, isTight, spare }, with its middle at x and y in mm from the
 * front left. Spare is the room left at the closest edge. Gives back null when it doesn't fit.
 */
export function placeOnPlate(printer, width, length) {
  const { zones, depth } = printer;
  const area = printArea(printer);
  for (const angle of [0, 90]) {
    const [across, along] = angle ? [length, width] : [width, length];
    for (const zone of zones) {
      const place = placeIn(zone, printer, across, along);
      if (!place) continue;
      const spare = Math.min(area.width - across, depth - along) / 2;
      return { ...place, angle, spare, isTight: spare < TIGHT };
    }
  }
  const diagonal = (width + length) / Math.SQRT2;
  const spare = (Math.min(area.width, area.length) - diagonal) / 2;
  if (spare < DIAGONAL_EDGE) return null;
  const [left, right] = zones.at(-1);
  // Turned so its ends point away from the front left corner
  return { x: (left + right) / 2, y: depth / 2, angle: length > width ? 45 : -45, spare, isTight: false };
}

/** The names of the printers that can make this footprint. */
export const printersThatFit = (width, length) =>
  Object.values(PRINTERS)
    .filter((printer) => placeOnPlate(printer, width, length))
    .map(({ name }) => name);

/** A printer's complete Bambu Studio settings: the ones for the X1 Carbon with its own differences put in. */
export function settingsFor(base, { changed = {}, removed = [] } = {}) {
  const settings = { ...base, ...changed };
  for (const key of removed) delete settings[key];
  return settings;
}
