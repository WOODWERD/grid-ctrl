// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import loadManifold from '../site/vendor/manifold.js';
import { MIN_FLOOR, bounds } from '../site/core.js';
import { buildBin, toStl } from '../site/solid.js';
import { planTools, practicePliers, rectangle } from './helpers.mjs';

const manifold = await loadManifold();
manifold.setup();

const makeBin = (outline, options) => makeSet([outline, options]);
function makeSet(...tools) {
  const binPlan = planTools(...tools);
  return { plan: binPlan, mesh: buildBin(manifold, binPlan) };
}

function extent({ vertices }, axis) {
  const values = vertices.filter((_, i) => i % 3 === axis);
  return values.reduce((a, b) => Math.max(a, b)) - values.reduce((a, b) => Math.min(a, b));
}

/** A mesh is closed when every edge is used exactly once in each direction. */
function isClosed({ triangles }) {
  const edges = new Set();
  for (let i = 0; i < triangles.length; i += 3) {
    for (let corner = 0; corner < 3; corner++) {
      const edge = `${triangles[i + corner]}_${triangles[i + ((corner + 1) % 3)]}`;
      if (edges.has(edge)) return false;
      edges.add(edge);
    }
  }
  return [...edges].every((edge) => edges.has(edge.split('_').reverse().join('_')));
}

const variations = {
  'no finger access': { access: 'none' },
  'one grip': { access: 'middle' },
  'two grips and magnets': { access: 'ends', position: 0.2, magnets: true },
  'press to tip': { access: 'tip' },
  'turned, pressing the top end': { angle: 20, access: 'tip', end: 'top' },
  'no lip, one side, loose': { lip: false, side: 'left', offset: 2 },
};
for (const [name, options] of Object.entries(variations)) {
  test(`${name}: one closed solid at the Gridfinity size`, () => {
    const { plan: binPlan, mesh } = makeBin(practicePliers, options);
    assert.ok(binPlan.fits && binPlan.depthFits);
    assert.ok(isClosed(mesh));
    assert.equal(mesh.pieces, 1);
    assert.equal(binPlan.width, binPlan.unitsWide * 42 - 0.5);
    [binPlan.width, binPlan.length, binPlan.fullHeight].forEach((size, axis) => {
      assert.ok(Math.abs(extent(mesh, axis) - size) < 1e-3);
    });
    assert.ok(binPlan.tools.every((tool) => tool.floorHeight - tool.extraDepth >= MIN_FLOOR));
  });
}

test('the offset adds the same gap on every side', () => {
  const { mesh } = makeBin(rectangle(20, 60), { access: 'none', offset: 1 });
  const pocket = bounds(mesh.toolPockets[0][0]);
  assert.ok(Math.abs(pocket.width - 22) < 0.1);
  assert.ok(Math.abs(pocket.height - 62) < 0.1);
});

/** Whether there is bin material at a point, counted by the surfaces above it. */
function isSolidAt({ vertices, triangles }, [x, y, z]) {
  let above = 0;
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((corner) => {
      const start = 3 * triangles[i + corner];
      return vertices.slice(start, start + 3);
    });
    const cross = (p, q) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
    const sides = [cross(b, c), cross(c, a), cross(a, b)];
    if (!sides.every((side) => side > 0) && !sides.every((side) => side < 0)) continue;
    const total = sides[0] + sides[1] + sides[2];
    if ((sides[0] * a[2] + sides[1] * b[2] + sides[2] * c[2]) / total > z) above++;
  }
  return above % 2 === 1;
}

test('a set: every tool has its own pocket at its own depth, with walls between', () => {
  const none = { access: 'none' };
  const { plan: binPlan, mesh } = makeSet(
    [rectangle(20, 100), { ...none, depth: 8 }],
    [rectangle(20, 100), { ...none, x: 25, depth: 14 }],
    [rectangle(12, 60), { x: 60, access: 'tip', depth: 8 }],
  );
  assert.ok(isClosed(mesh));
  assert.equal(mesh.pieces, 1);
  const at = (tool, depth, [x, y] = [0.3, 0.7]) =>
    isSolidAt(mesh, [tool.center[0] + x, tool.center[1] + y, binPlan.bodyHeight - depth]);
  const [first, second, third] = binPlan.tools;
  for (const tool of [first, second, third]) {
    assert.ok(!at(tool, tool.options.depth - 0.5) && at(tool, tool.options.depth + 0.5));
  }
  assert.ok(at(first, 4, [12.5, 0.7]), 'the wall between the first two is there');
  assert.ok(!at(third, 12, [0.3, -22]), 'and the end you press is deeper');
});

test('a wall too thin to print is left out', () => {
  const wallIsThere = (gap) => {
    const options = { access: 'none', depth: 10 };
    const { plan: binPlan, mesh } = makeSet(
      [rectangle(20, 100), options],
      [rectangle(20, 100), { ...options, x: 20 + gap }],
    );
    const [{ center }] = binPlan.tools;
    assert.ok(isClosed(mesh) && mesh.pieces === 1);
    return isSolidAt(mesh, [center[0] + 10 + gap / 2 + 0.01, center[1] + 0.7, binPlan.bodyHeight - 5]);
  };
  assert.equal(wallIsThere(2.4), false);
  assert.equal(wallIsThere(2.8), true);
});

test('the STL is the right length and says how many triangles it has', () => {
  const { mesh } = makeBin(rectangle(10, 20), {});
  const stl = toStl(mesh, 'Test');
  const count = mesh.triangles.length / 3;
  assert.equal(stl.byteLength, 84 + 50 * count);
  assert.equal(new DataView(stl).getUint32(80, true), count);
});
