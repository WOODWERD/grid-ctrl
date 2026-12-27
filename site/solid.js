// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
//
// Turns a plan from core.js into a printable solid, and the solid into an STL file. Sizes in mm.

import { GRID, GRID_GAP, MIN_WALL, bounds, ringArea, rotation } from './core.js';

const CORNER_RADIUS = 3.75;
const FOOT_HEIGHT = 4.75;
// Each step is [height, inset from the edge of the bin].
const FOOT_PROFILE = [
  [0, 2.95],
  [0.8, 2.15],
  [2.6, 2.15],
  [FOOT_HEIGHT, 0],
];
// Heights here start at the top of the bin's body. The last step is above the lip, so the cut goes right through.
const LIP_PROFILE = [
  [0, 2.6],
  [0.7, 1.9],
  [2.5, 1.9],
  [4.4, 0],
];
const MAGNET = { radius: 3.25, depth: 2.4, fromEdge: 8 };

const NOTCH_REACH = 18; // how far a finger slot goes past the tool
const SMALL_ISLAND = 40; // mm², an island in the pocket smaller than this would snap, so it is left out
const LAYER = 0.2;
const MAX_CHAMFER_LAYERS = 4;
const SMOOTHING = 0.03; // detail smaller than this can't be printed

/** A rounded rectangle around the origin, counter-clockwise. */
function roundedRect(width, length, radius) {
  const steps = 12; // per corner
  const corners = [
    [1, 1, 0],
    [-1, 1, 90],
    [-1, -1, 180],
    [1, -1, 270],
  ];
  return corners.flatMap(([sideX, sideY, startAngle]) =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const angle = ((startAngle + (90 * i) / steps) * Math.PI) / 180;
      return [
        sideX * (width / 2 - radius) + radius * Math.cos(angle),
        sideY * (length / 2 - radius) + radius * Math.sin(angle),
      ];
    }),
  );
}

/** Joins a stack of convex rings, each with the same number of points, into one closed mesh. */
function loftMesh(layers) {
  const count = layers[0].ring.length;
  const vertices = layers.flatMap(({ ring, z }) => ring.flatMap(([x, y]) => [x, y, z]));
  const triangles = [];
  const lastLayer = (layers.length - 1) * count;
  for (let i = 1; i < count - 1; i++) {
    triangles.push(0, i + 1, i);
    triangles.push(lastLayer, lastLayer + i, lastLayer + i + 1);
  }
  for (let layer = 0; layer < layers.length - 1; layer++) {
    const low = layer * count;
    const high = low + count;
    for (let i = 0; i < count; i++) {
      const next = (i + 1) % count;
      triangles.push(low + i, low + next, high + next, low + i, high + next, high + i);
    }
  }
  return { numProp: 3, vertProperties: new Float32Array(vertices), triVerts: new Uint32Array(triangles) };
}

/**
 * Makes the bin. `manifold` is the loaded Manifold library.
 * Gives back the mesh, how many separate pieces it has (one, if all is well) and each tool's pocket before finger access.
 */
export function buildBin(manifold, plan) {
  const { Manifold, CrossSection, Mesh } = manifold;
  const { options } = plan;

  // Manifold's objects live outside JavaScript's memory and have to be freed by hand.
  const made = [];
  const track = (object) => {
    made.push(object);
    return object;
  };

  const loft = (layers) => track(new Manifold(new Mesh(loftMesh(layers))));
  const shape = (...rings) => track(new CrossSection(rings, 'Positive'));
  const grow = (section, distance, segments) => track(section.offset(distance, 'Round', 2, segments));
  const simplify = (section) => track(section.simplify(SMOOTHING));

  /** One layer of a stack that follows the bin's outline, pulled in by `inset`. */
  const layerOf = (width, length, inset, z) => ({
    ring: roundedRect(width - 2 * inset, length - 2 * inset, CORNER_RADIUS - inset),
    z,
  });

  function makeBody() {
    const body = loft([
      layerOf(plan.width, plan.length, 0, FOOT_HEIGHT),
      layerOf(plan.width, plan.length, 0, plan.fullHeight),
    ]);
    const footSize = GRID - GRID_GAP;
    const foot = loft(FOOT_PROFILE.map(([z, inset]) => layerOf(footSize, footSize, inset, z)));
    return [body, ...squareCenters().map(([x, y]) => track(foot.translate([x, y, 0])))];
  }

  function squareCenters() {
    const centers = [];
    for (let column = 0; column < plan.unitsWide; column++) {
      for (let row = 0; row < plan.unitsLong; row++) {
        centers.push([(column - (plan.unitsWide - 1) / 2) * GRID, (row - (plan.unitsLong - 1) / 2) * GRID]);
      }
    }
    return centers;
  }

  function makeMagnetHoles() {
    const fromCenter = (GRID - GRID_GAP) / 2 - MAGNET.fromEdge;
    const hole = track(Manifold.cylinder(MAGNET.depth + 1, MAGNET.radius, MAGNET.radius, 48));
    return squareCenters().flatMap(([x, y]) =>
      [-1, 1].flatMap((sideX) =>
        [-1, 1].map((sideY) => track(hole.translate([x + sideX * fromCenter, y + sideY * fromCenter, -1]))),
      ),
    );
  }

  const makeLipCut = () =>
    loft(LIP_PROFILE.map(([z, inset]) => layerOf(plan.width, plan.length, inset, plan.bodyHeight + z)));

  /** Leaves out the thin walls and small islands that would break off. */
  function withoutThinWalls(section, growth = 0) {
    const grown = grow(section, growth + MIN_WALL / 2, 48);
    const pocket = simplify(grow(grown, -MIN_WALL / 2, 48));
    const isWorthKeeping = (ring) => ringArea(ring) > 0 || ringArea(ring) < -SMALL_ISLAND;
    return shape(...pocket.toPolygons().filter(isWorthKeeping));
  }

  const makeToolPocket = (tool) => withoutThinWalls(shape(tool.ring.map(tool.place)), options.offset);

  /** A finger slot across the tool, or a pad over the end you press. */
  function makeNotch(tool, notch) {
    const radius = tool.options.fingerWidth / 2;
    const middle = (notch.left + notch.right) / 2;
    let { left, right } = notch;
    if (!notch.isPad) {
      const reach = options.offset + NOTCH_REACH;
      left = notch.directions.includes(-1) ? notch.left - reach : middle - radius;
      right = notch.directions.includes(1) ? notch.right + reach : middle + radius;
    }
    const width = Math.max(right - left, 2 * radius + 0.001); // Manifold drops corners that land on each other
    const ring = roundedRect(width, 2 * radius, radius);
    return shape(ring.map(([x, y]) => tool.place([x + (left + right) / 2, y + notch.y])));
  }

  /**
   * For "press to tip": everything above a floor that stays level to just past the middle of the tool,
   * then falls away under the end you press.
   */
  function makeTipWedge(tool) {
    const { height: toolLength } = bounds(tool.ring);
    const beyond = toolLength * 2;
    const low = tool.floorHeight - tool.extraDepth;
    const above = plan.bodyHeight + 1;
    // Drawn from the side: x runs from the middle of the tool toward the end you press, y is height.
    const profile = shape([
      [-toolLength, tool.floorHeight],
      [toolLength * 0.05, tool.floorHeight],
      [toolLength * 0.42, low],
      [beyond, low],
      [beyond, above],
      [-toolLength, above],
    ]);
    const thickness = 2000; // wider than any bin
    const slab = track(profile.extrude(thickness));
    const rotate = rotation(tool.options.angle);
    const end = tool.options.end === 'top' ? 1 : -1;
    const along = rotate([0, end]);
    const across = rotate([end, 0]);
    // The columns of a 4 x 4 matrix: where the slab's x, y and z go, then its position.
    return track(
      slab.transform([
        ...[along[0], along[1], 0, 0],
        ...[0, 0, 1, 0],
        ...[across[0], across[1], 0, 0],
        ...[tool.center[0] - (across[0] * thickness) / 2, tool.center[1] - (across[1] * thickness) / 2, 0, 1],
      ]),
    );
  }

  /** `sections` holds the pocket for each tool, finger access included. */
  function makePocketCuts(sections) {
    const cornerRadius = Math.max(CORNER_RADIUS - plan.inset, 0.5);
    const inside = shape(roundedRect(2 * plan.halfInside.x, 2 * plan.halfInside.y, cornerRadius));
    const cutDownTo = (outline, z) => {
      const kept = track(outline.intersect(inside));
      return track(track(kept.extrude(plan.bodyHeight + 1 - z)).translate([0, 0, z]));
    };
    const cuts = [];

    plan.tools.forEach((tool, i) => {
      if (!tool.extraDepth) return;
      const deepCut = cutDownTo(sections[i], tool.floorHeight - tool.extraDepth);
      cuts.push(track(deepCut.intersect(makeTipWedge(tool))));
    });

    // At each floor, cut every pocket that goes at least that deep, joined where the wall between them is thin.
    const deepEnoughFor = (level) => plan.tools.flatMap((tool, i) => (tool.floorHeight <= level ? [i] : []));
    const joinedDownTo = (level) => {
      const pockets = deepEnoughFor(level).map((i) => sections[i]);
      return pockets.length > 1 ? withoutThinWalls(track(CrossSection.union(pockets))) : pockets[0];
    };
    const levels = [...new Set(plan.tools.map((tool) => tool.floorHeight))];
    for (const level of levels) {
      const [first, ...others] = deepEnoughFor(level);
      const isAlreadyCut = !others.length && plan.tools[first].extraDepth;
      if (!isAlreadyCut) cuts.push(cutDownTo(joinedDownTo(level), level));
    }

    // A chamfer around the top edge, one printed layer at a time.
    const everything = joinedDownTo(Math.max(...levels));
    const shallowest = Math.min(...plan.tools.map((tool) => tool.options.depth));
    const layers = Math.min(MAX_CHAMFER_LAYERS, Math.floor(shallowest / LAYER) - 1);
    for (let i = 1; i <= layers; i++) {
      const wider = simplify(grow(everything, LAYER * i, 32));
      cuts.push(cutDownTo(wider, plan.bodyHeight - LAYER * (layers + 1 - i)));
    }
    return cuts;
  }

  try {
    const toolPockets = plan.tools.map(makeToolPocket);
    const sections = plan.tools.map((tool, i) =>
      tool.notches.length
        ? track(CrossSection.union([toolPockets[i], ...tool.notches.map((notch) => makeNotch(tool, notch))]))
        : toolPockets[i],
    );
    const cuts = [
      ...(options.magnets ? makeMagnetHoles() : []),
      ...(options.lip ? [makeLipCut()] : []),
      ...makePocketCuts(sections),
    ];
    const body = track(Manifold.union(makeBody()));
    const solid = track(body.subtract(track(Manifold.union(cuts))));
    const status = solid.status();
    if (status !== 'NoError') throw Error(`Could not make this shape (${status}).`);

    const mesh = solid.getMesh();
    const pieces = solid.decompose().map(track);
    return {
      vertices: mesh.vertProperties.slice(),
      triangles: mesh.triVerts.slice(),
      pieces: pieces.length,
      toolPockets: toolPockets.map((pocket) => pocket.toPolygons()),
    };
  } finally {
    made.reverse().forEach((object) => object.delete());
  }
}

/** A binary STL: an 80 byte header, the triangle count, then 50 bytes for each triangle. */
export function toStl({ vertices, triangles }, name) {
  const count = triangles.length / 3;
  const buffer = new ArrayBuffer(84 + 50 * count);
  const view = new DataView(buffer);
  const header = `Gridfinity bin ${name}`.replace(/[^ -~]/g, '').slice(0, 79);
  [...header].forEach((character, i) => view.setUint8(i, character.charCodeAt(0)));
  view.setUint32(80, count, true);

  for (let i = 0; i < count; i++) {
    const corners = [0, 1, 2].map((corner) => {
      const start = triangles[3 * i + corner] * 3;
      return [vertices[start], vertices[start + 1], vertices[start + 2]];
    });
    const [u, v] = [1, 2].map((corner) => corners[corner].map((value, axis) => value - corners[0][axis]));
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const size = Math.hypot(...cross) || 1;
    const normal = cross.map((value) => value / size);
    [...normal, ...corners.flat()].forEach((value, slot) => view.setFloat32(84 + 50 * i + 4 * slot, value, true));
  }
  return buffer;
}
