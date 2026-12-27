// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
//
// The rules: how big the bin has to be, where the tools sit in it and what won't fit.
// No page code here, so the same file runs in the browser and in the tests.
//
// Everything is in mm. Seen from above, x runs right and y runs up. Traces come from photos, where y runs
// down, so prepare() flips the outline once and nothing after it has to think about that again.
//
// Bin sizes follow the numbers in gridfinity-rebuilt-openscad (MIT), src/core/standard.scad.

export const GRID = 42; // one Gridfinity square
export const GRID_GAP = 0.5; // a bin is this much smaller than its squares
export const HEIGHT_STEP = 7; // one Gridfinity height unit
export const LIP_HEIGHT = 3.8; // the spec's 4.4 ends in a knife edge, so it is cut off where the top is 0.6 wide
export const MIN_FLOOR = 6; // lowest pocket floor, which leaves 1.25 above the feet

export const MIN_WALL = 1.6; // a thinner wall between two pockets would snap, so the pockets are joined instead
export const FINGER_ROOM = 12; // room wanted beside the tool for a finger
const TIP_DROP = 6; // how much deeper the pocket goes under the end you press

export const ACCESS = ['none', 'middle', 'ends', 'tip'];

// What the whole bin shares. Zero units means "work it out".
export const BIN_DEFAULTS = {
  unitsWide: 0,
  unitsLong: 0,
  unitsHigh: 0,
  offset: 0.5,
  lip: true,
  magnets: false,
};

// What each tool has for itself.
export const TOOL_DEFAULTS = {
  x: 0, // where its middle is, compared with the other tools
  y: 0,
  angle: 0,
  depth: 12,
  access: 'middle',
  position: 0.5, // finger slot, as a fraction of the tool's length from the top
  side: 'both',
  fingerWidth: 24,
  end: 'bottom',
};

export const LIMITS = {
  unitsWide: [1, 20],
  unitsLong: [1, 20],
  unitsHigh: [2, 20],
  offset: [0, 3],
  x: [-900, 900],
  y: [-900, 900],
  angle: [-180, 180],
  depth: [3, 60],
  position: [0.06, 0.94],
  fingerWidth: [16, 40],
};
const CHOICES = { access: ACCESS, side: ['left', 'both', 'right'], end: ['top', 'bottom'] };

export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** Options from a saved file or an old visit: known names only, each one inside its limits. */
export function cleanOptions(saved, defaults) {
  const options = { ...defaults };
  for (const [key, standard] of Object.entries(defaults)) {
    const value = saved?.[key];
    if (typeof value !== typeof standard || Number.isNaN(value)) continue;
    if (CHOICES[key] && !CHOICES[key].includes(value)) continue;
    const isAutomatic = key.startsWith('units') && value === 0;
    options[key] = LIMITS[key] && !isAutomatic ? clamp(value, ...LIMITS[key]) : value;
  }
  return options;
}

/** Signed area of a closed ring. Positive when it runs counter-clockwise. */
export function ringArea(ring) {
  let twice = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    twice += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return twice / 2;
}

export function bounds(points) {
  const box = { left: Infinity, bottom: Infinity, right: -Infinity, top: -Infinity };
  for (const [x, y] of points) {
    box.left = Math.min(box.left, x);
    box.right = Math.max(box.right, x);
    box.bottom = Math.min(box.bottom, y);
    box.top = Math.max(box.top, y);
  }
  return { ...box, width: box.right - box.left, height: box.top - box.bottom };
}

/** A function that turns a point around the origin, counter-clockwise. */
export function rotation(degrees) {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return ([x, y]) => [x * cos - y * sin, x * sin + y * cos];
}

/** Drops points that are within `tolerance` of a straight line between the ones that stay. */
function simplifyRing(ring, tolerance) {
  const keep = new Set([0, ring.length - 1]);
  const spans = [[0, ring.length - 1]];
  while (spans.length) {
    const [start, end] = spans.pop();
    let furthest = tolerance;
    let split = 0;
    for (let i = start + 1; i < end; i++) {
      const distance = pointToSegment(ring[i], ring[start], ring[end]);
      if (distance > furthest) [furthest, split] = [distance, i];
    }
    if (!split) continue;
    keep.add(split);
    spans.push([start, split], [split, end]);
  }
  return ring.filter((_, i) => keep.has(i));
}

function pointToSegment([x, y], [ax, ay], [bx, by]) {
  const [dx, dy] = [bx - ax, by - ay];
  const along = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(x - ax - along * dx, y - ay - along * dy);
}

function segmentsCross(a, b, c, d) {
  const turn = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
}

function isInside([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j];
    const [bx, by] = ring[i];
    if (ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) inside = !inside;
  }
  return inside;
}

/** The narrowest space between two rings, or 0 when they touch, cross or one is inside the other. */
export function ringDistance(first, second) {
  if (isInside(first[0], second) || isInside(second[0], first)) return 0;
  let nearest = Infinity;
  for (let i = 0, j = first.length - 1; i < first.length; j = i++) {
    const [a, b] = [first[j], first[i]];
    for (let k = 0, m = second.length - 1; k < second.length; m = k++) {
      const [c, d] = [second[m], second[k]];
      const apartX = Math.max(Math.min(a[0], b[0]) - Math.max(c[0], d[0]), Math.min(c[0], d[0]) - Math.max(a[0], b[0]));
      const apartY = Math.max(Math.min(a[1], b[1]) - Math.max(c[1], d[1]), Math.min(c[1], d[1]) - Math.max(a[1], b[1]));
      if (Math.max(apartX, apartY) >= nearest) continue;
      if (segmentsCross(a, b, c, d)) return 0;
      nearest = Math.min(
        nearest,
        pointToSegment(a, c, d),
        pointToSegment(b, c, d),
        pointToSegment(c, a, b),
        pointToSegment(d, a, b),
      );
    }
  }
  return nearest;
}

/** How far a long tool leans from upright, in degrees counter-clockwise, or 0 when it is about as wide as it is long. */
export function leanOf(ring) {
  // The direction the shape's area is most spread out in.
  const sums = { area: 0, x: 0, y: 0, xx: 0, yy: 0, xy: 0 };
  ring.forEach(([bx, by], i) => {
    const [ax, ay] = ring.at(i - 1);
    const cross = ax * by - bx * ay;
    sums.area += cross / 2;
    sums.x += ((ax + bx) * cross) / 6;
    sums.y += ((ay + by) * cross) / 6;
    sums.xx += ((ax * ax + ax * bx + bx * bx) * cross) / 12;
    sums.yy += ((ay * ay + ay * by + by * by) * cross) / 12;
    sums.xy += ((ax * by + 2 * ax * ay + 2 * bx * by + bx * ay) * cross) / 24;
  });
  const [x, y] = [sums.x / sums.area, sums.y / sums.area];
  const spreadX = sums.xx / sums.area - x * x;
  const spreadY = sums.yy / sums.area - y * y;
  const both = sums.xy / sums.area - x * y;
  const difference = Math.hypot(spreadY - spreadX, 2 * both);
  const isLong = difference > 0.6 * (spreadX + spreadY); // twice as long as wide
  return isLong ? (Math.atan2(-2 * both, spreadY - spreadX) * 90) / Math.PI : 0;
}

/** Turns a traced outline (y down) into a centered, counter-clockwise ring (y up) at true size. */
export function prepare(outline, scale = 1) {
  const points = outline
    .filter((point) => Array.isArray(point) && isFinite(point[0]) && isFinite(point[1]))
    .map(([x, y]) => [x * scale, -y * scale]);
  const [first, last] = [points[0], points.at(-1)];
  const isClosedTwice = points.length > 1 && Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-6;
  if (isClosedTwice) points.pop();
  if (points.length < 3) throw Error('That file has no outline in it.');

  const box = bounds(points);
  const centerX = (box.left + box.right) / 2;
  const centerY = (box.bottom + box.top) / 2;
  const ring = points.map(([x, y]) => [x - centerX, y - centerY]);
  return ringArea(ring) < 0 ? ring.reverse() : ring;
}

/** The tool's leftmost and rightmost x inside a band across it. */
function toolEdges(ring, y, halfBand) {
  let left = Infinity;
  let right = -Infinity;
  const include = (x) => {
    left = Math.min(left, x);
    right = Math.max(right, x);
  };
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j];
    const [bx, by] = ring[i];
    if (Math.abs(by - y) <= halfBand) include(bx);
    for (const level of [y - halfBand, y, y + halfBand]) {
      const crosses = (ay - level) * (by - level) < 0;
      if (crosses) include(ax + ((bx - ax) * (level - ay)) / (by - ay));
    }
  }
  return left > right ? [0, 0] : [left, right];
}

/**
 * Where fingers get in, before the tool is turned. `directions` lists the sides a slot opens to:
 * -1 is left and 1 is right. A press pad has none, because it sits over the tool instead of beside it.
 */
function findNotches(ring, options) {
  const { access, fingerWidth } = options;
  const box = bounds(ring);
  if (access === 'none') return [];

  if (access === 'tip') {
    const fromEnd = Math.min(10, box.height / 4);
    const y = options.end === 'top' ? box.top - fromEnd : box.bottom + fromEnd;
    const [left, right] = toolEdges(ring, y, 2);
    const middle = (left + right) / 2;
    // At least a finger wide, and wide enough to span both handles of a pair of pliers.
    return [
      {
        y,
        left: Math.min(left, middle - fingerWidth / 2),
        right: Math.max(right, middle + fingerWidth / 2),
        directions: [],
        isPad: true,
      },
    ];
  }

  const position = clamp(options.position, ...LIMITS.position);
  const nearEnd = Math.min(position, 1 - position);
  const positions = access === 'ends' ? [nearEnd, 1 - nearEnd] : [position];
  const directions = { left: [-1], right: [1], both: [-1, 1] }[options.side];
  return positions.map((fraction) => {
    const y = box.top - fraction * box.height;
    const [left, right] = toolEdges(ring, y, (fingerWidth / 2) * 0.8);
    return { y, left, right, directions, isPad: false };
  });
}

/** From the outside of the bin to where the pocket may start. The lip needs a thicker wall. */
export const wallInset = (options) => (options.lip ? 2.6 : 1.6);

const unitsFor = (size, options) => Math.max(1, Math.ceil((size + 2 * wallInset(options) + GRID_GAP) / GRID - 1e-9));

function stretch(box, x, y) {
  box.left = Math.min(box.left, x);
  box.right = Math.max(box.right, x);
  box.bottom = Math.min(box.bottom, y);
  box.top = Math.max(box.top, y);
}

/** The space the tools take with their offset, alone and with finger room beside them. */
function spaceNeeded(tools, offset) {
  const pockets = bounds([]);
  const withRoom = bounds([]);
  for (const { ring, options } of tools) {
    const rotate = rotation(options.angle);
    const box = bounds(ring.map(rotate));
    for (const space of [pockets, withRoom]) {
      stretch(space, box.left - offset + options.x, box.bottom - offset + options.y);
      stretch(space, box.right + offset + options.x, box.top + offset + options.y);
    }
    for (const notch of findNotches(ring, options)) {
      for (const direction of notch.directions) {
        const fingertip = direction < 0 ? notch.left - offset - FINGER_ROOM : notch.right + offset + FINGER_ROOM;
        const [x, y] = rotate([fingertip, notch.y]);
        stretch(withRoom, x + options.x, y + options.y);
      }
    }
  }
  return { pockets, withRoom };
}

/** The smallest box, in squares, that holds the tools and their finger room. */
function smallestBox(tools, options) {
  const { withRoom } = spaceNeeded(tools, options.offset);
  return {
    unitsWide: unitsFor(withRoom.right - withRoom.left, options),
    unitsLong: unitsFor(withRoom.top - withRoom.bottom, options),
  };
}

const squares = (box) => box.unitsWide * box.unitsLong;

/** A slight turn can save squares when there is one tool. It is only ever offered, never applied. */
function findBetterTurn([tool, ...others], options, suggested) {
  if (others.length || tool.options.angle) return null;
  let best = null;
  for (let angle = 1; angle <= 45; angle++) {
    const box = smallestBox([{ ...tool, options: { ...tool.options, angle } }], options);
    if (squares(box) < squares(best || suggested)) best = { angle, ...box };
  }
  return best;
}

/** How far to move tools that are being added, so they land to the right of the others with finger room between. */
export function moveBeside(others, added, offset) {
  const taken = spaceNeeded(others, offset).pockets;
  const own = spaceNeeded(added, offset).pockets;
  return {
    x: taken.right + FINGER_ROOM - own.left,
    y: (taken.top + taken.bottom - own.top - own.bottom) / 2,
  };
}

/** A new { x, y, angle } for each tool: straight, in a row in the order they are in now, with finger room between. */
export function lineUp(tools, offset) {
  const positions = tools.map(({ options }) => ({ x: 0, y: 0, angle: Math.round(options.angle / 90) * 90 }));
  const order = tools.map((_, i) => i).sort((a, b) => tools[a].options.x - tools[b].options.x);
  const placed = [];
  for (const i of order) {
    const tool = { ...tools[i], options: { ...tools[i].options, ...positions[i] } };
    if (placed.length) Object.assign(positions[i], moveBeside(placed, [tool], offset));
    placed.push({ ...tool, options: { ...tool.options, ...positions[i] } });
  }
  return positions;
}

/** Centers the tools together with their finger room, but never pushes a tool itself past the wall. */
function centerShift(roomLow, roomHigh, toolLow, toolHigh, halfInside) {
  if (toolHigh - toolLow > 2 * halfInside) return -(toolLow + toolHigh) / 2;
  return Math.min(halfInside - toolHigh, Math.max(-halfInside - toolLow, -(roomLow + roomHigh) / 2));
}

/** The shortest way from a tool to the wall along any of its finger slots, or null when it has none. */
function fingerRoom(notches, offset, place, angle, halfInside) {
  const rotate = rotation(angle);
  const toWall = (from, toward, half) =>
    Math.abs(toward) < 1e-9 ? Infinity : ((toward > 0 ? half : -half) - from) / toward;
  const rooms = notches.flatMap((notch) =>
    notch.directions.map((direction) => {
      const [x, y] = place([direction < 0 ? notch.left - offset : notch.right + offset, notch.y]);
      const [towardX, towardY] = rotate([direction, 0]);
      return Math.max(0, Math.min(toWall(x, towardX, halfInside.x), toWall(y, towardY, halfInside.y)));
    }),
  );
  return rooms.length ? Math.min(...rooms) : null;
}

/** The areas a finger needs beside a tool, as rings in the bin. */
function fingerAreas({ notches, place, options }, offset) {
  return notches.flatMap((notch) =>
    notch.directions.map((direction) => {
      const edge = direction < 0 ? notch.left - offset : notch.right + offset;
      const tip = edge + direction * (FINGER_ROOM - 0.1);
      const half = options.fingerWidth / 4; // the middle of the slot, where the finger goes
      const corners = [
        [edge, notch.y - half],
        [tip, notch.y - half],
        [tip, notch.y + half],
        [edge, notch.y + half],
      ];
      return corners.map(place);
    }),
  );
}

/** How the tools get along: the wall between each pair, and which tool blocks another's finger slot. */
function compareTools(tools, offset) {
  const outlines = tools.map(({ ring, place }) => simplifyRing(ring, 0.02).map(place));
  const pairs = [];
  const blocked = [];
  tools.forEach((tool, first) => {
    tools.forEach((_, second) => {
      if (first === second) return;
      if (fingerAreas(tool, offset).some((area) => ringDistance(area, outlines[second]) === 0)) {
        blocked.push({ tool: first, by: second });
      }
      if (second < first) return;
      const distance = ringDistance(outlines[first], outlines[second]);
      pairs.push({ first, second, overlaps: distance === 0, wall: distance - 2 * offset });
    });
  });
  return { pairs, blocked };
}

const extraDepth = ({ options }) => (options.access === 'tip' ? TIP_DROP : 0);

/** The lowest box, in 7 mm steps, that leaves a floor under every pocket. */
function heightNeeded(tools) {
  const deepest = Math.max(...tools.map((tool) => tool.options.depth + extraDepth(tool)));
  return Math.max(LIMITS.unitsHigh[0], Math.ceil((deepest + MIN_FLOOR) / HEIGHT_STEP - 1e-9));
}

/**
 * What lets another bin stack on top, by sinking every tool that stands above the bin.
 * Gives { depths, unitsHigh }, with a depth for each tool, or null when a tool is too thick for the deepest pocket.
 */
function makeStackable(tools, unitsHigh) {
  const sunk = tools.map(({ thickness, options }) => {
    const level = Math.ceil((thickness || 0) * 2 - 1e-9) / 2; // up to the next half mm, as the depth slider goes
    return { options: { ...options, depth: Math.max(options.depth, level) } };
  });
  const depths = sunk.map(({ options }) => options.depth);
  if (Math.max(...depths) > LIMITS.depth[1]) return null;
  return { depths, unitsHigh: Math.max(unitsHigh, heightNeeded(sunk)) };
}

/**
 * Everything that can be decided about a bin without making a solid.
 * Each tool is { ring, thickness, options }, with the ring from prepare(). Anything else on it is passed along.
 */
export function plan(tools, binOptions) {
  const options = { ...BIN_DEFAULTS, ...binOptions };
  const { offset } = options;
  const chosen = tools.map((tool) => ({ ...tool, options: { ...TOOL_DEFAULTS, ...tool.options } }));

  // Footprint
  const { pockets, withRoom } = spaceNeeded(chosen, offset);
  const suggested = smallestBox(chosen, options);
  const unitsWide = options.unitsWide || suggested.unitsWide;
  const unitsLong = options.unitsLong || suggested.unitsLong;
  const width = unitsWide * GRID - GRID_GAP;
  const length = unitsLong * GRID - GRID_GAP;
  const inset = wallInset(options);
  const halfInside = { x: width / 2 - inset, y: length / 2 - inset };
  const overflow = {
    x: Math.max(0, pockets.right - pockets.left - 2 * halfInside.x),
    y: Math.max(0, pockets.top - pockets.bottom - 2 * halfInside.y),
  };
  const shift = [
    centerShift(withRoom.left, withRoom.right, pockets.left, pockets.right, halfInside.x),
    centerShift(withRoom.bottom, withRoom.top, pockets.bottom, pockets.top, halfInside.y),
  ];

  // Height
  const autoHigh = heightNeeded(chosen);
  const unitsHigh = options.unitsHigh || autoHigh;
  const bodyHeight = unitsHigh * HEIGHT_STEP;

  const placed = chosen.map((tool) => {
    const { angle, x, y, depth } = tool.options;
    const rotate = rotation(angle);
    const center = [x + shift[0], y + shift[1]];
    const place = (point) => {
      const [turnedX, turnedY] = rotate(point);
      return [turnedX + center[0], turnedY + center[1]];
    };
    const notches = findNotches(tool.ring, tool.options);
    const deepest = bodyHeight - MIN_FLOOR - extraDepth(tool);
    return {
      ...tool,
      center,
      place,
      notches,
      extraDepth: extraDepth(tool),
      floorHeight: bodyHeight - depth,
      fingerRoom: fingerRoom(notches, offset, place, angle, halfInside),
      deepest,
      depthFits: depth <= deepest + 1e-9,
      standsProud: tool.thickness ? tool.thickness - depth : null, // how far the tool rises above the bin
    };
  });

  const lipless = options.lip ? smallestBox(chosen, { ...options, lip: false }) : suggested;
  const { pairs, blocked } = compareTools(placed, offset);
  return {
    options,
    tools: placed,
    pairs,
    blocked,
    unitsWide,
    unitsLong,
    unitsHigh,
    width,
    length,
    bodyHeight,
    fullHeight: bodyHeight + (options.lip ? LIP_HEIGHT : 0),
    inset,
    halfInside,
    shift,
    overflow,
    fits: overflow.x < 0.01 && overflow.y < 0.01,
    depthFits: placed.every((tool) => tool.depthFits),
    overlaps: pairs.some((pair) => pair.overlaps),
    suggested,
    autoHigh,
    stackable: makeStackable(chosen, options.unitsHigh),
    turned: findBetterTurn(chosen, options, suggested),
    withoutLip: squares(lipless) < squares(suggested) ? lipless : null,
  };
}
