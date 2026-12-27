// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIMITS,
  TOOL_DEFAULTS,
  BIN_DEFAULTS,
  cleanOptions,
  leanOf,
  lineUp,
  prepare,
  ringDistance,
  rotation,
} from '../site/core.js';
import { planTool, planTools, practicePliers, rectangle } from './helpers.mjs';

test('the outline is centered and flipped to y up, but never mirrored', () => {
  const lShape = [
    [0, 0],
    [20, 0],
    [20, 60],
    [60, 60],
    [60, 80],
    [0, 80],
  ];
  const ring = prepare(lShape);
  const has = (x, y) => ring.some((point) => point[0] === x && point[1] === y);
  assert.ok(has(30, -40), 'the foot of the L points right, at the bottom');
  assert.ok(!has(30, 40));
});

test('the outline is resized to the measured length', () => {
  const ys = prepare(rectangle(20, 100), 1.5).map(([, y]) => y);
  assert.equal(Math.max(...ys) - Math.min(...ys), 150);
});

test('an outline with too few points is refused', () => {
  assert.throws(() => prepare([[0, 0], [1, 1], null]), /no outline/);
});

test('a box that is too small is refused, and the suggested one fits', () => {
  const tooSmall = planTool(practicePliers, { unitsWide: 2, unitsLong: 4 });
  assert.equal(tooSmall.fits, false);
  assert.ok(planTool(practicePliers, tooSmall.suggested).fits);
});

test('a pocket that is too deep is refused, and the suggested height takes it', () => {
  const tooDeep = planTool(rectangle(20, 60), { depth: 30, unitsHigh: 3 });
  assert.equal(tooDeep.depthFits, false);
  assert.ok(planTool(rectangle(20, 60), { depth: 30, unitsHigh: tooDeep.autoHigh }).depthFits);
});

test('the suggested box leaves a finger its room', () => {
  assert.ok(planTool(rectangle(20, 120)).tools[0].fingerRoom >= 12);
});

test('a turn is offered only when it saves squares', () => {
  const { turned, suggested } = planTool(rectangle(20, 120));
  assert.ok(turned.unitsWide * turned.unitsLong < suggested.unitsWide * suggested.unitsLong);
  assert.equal(planTool(rectangle(20, 100)).turned, null);
});

test('saved options are kept when they make sense and dropped when they do not', () => {
  assert.deepEqual(cleanOptions(undefined, TOOL_DEFAULTS), TOOL_DEFAULTS);
  const saved = { unitsWide: 1e6, unitsLong: 0, depth: 'deep', access: 'magic', lip: false, extra: 1 };
  const binOptions = cleanOptions(saved, BIN_DEFAULTS);
  assert.equal(binOptions.unitsWide, LIMITS.unitsWide[1]);
  assert.equal(binOptions.unitsLong, 0, 'zero means automatic');
  assert.equal(binOptions.lip, false);
  assert.ok(!('extra' in binOptions));
  assert.deepEqual(cleanOptions(saved, TOOL_DEFAULTS), TOOL_DEFAULTS);
});

test('the distance between two shapes', () => {
  const square = rectangle(10, 10);
  const moved = (x, y) => square.map(([px, py]) => [px + x, py + y]);
  assert.equal(ringDistance(square, moved(15, 0)), 5);
  assert.equal(ringDistance(square, moved(13, 14)), 5);
  assert.equal(ringDistance(square, moved(5, 5)), 0, 'overlapping');
  assert.equal(
    ringDistance(
      square,
      rectangle(2, 2).map(([x, y]) => [x + 4, y + 4]),
    ),
    0,
    'one inside the other',
  );
});

test('finds how far a long tool leans, and leaves a round one alone', () => {
  for (const angle of [0, 7, -30, 80]) {
    const ring = prepare(rectangle(20, 120)).map(rotation(angle));
    assert.ok(Math.abs(leanOf(ring) - angle) < 0.01);
  }
  assert.equal(leanOf(prepare(rectangle(50, 60)).map(rotation(20))), 0);
});

test('a set keeps its spacing, and the box holds all of it', () => {
  const set = planTools([rectangle(20, 120)], [rectangle(20, 120), { x: 45 }], [rectangle(20, 90), { x: 90, y: -10 }]);
  assert.ok(set.fits);
  const [first, second, third] = set.tools.map((tool) => tool.center);
  assert.ok(Math.abs(second[0] - first[0] - 45) < 1e-9);
  assert.ok(Math.abs(third[1] - first[1] + 10) < 1e-9);
  const [pair] = set.pairs;
  assert.ok(Math.abs(pair.wall - 24) < 1e-9, '45 apart, less one tool and an offset on each side');
  for (const tool of set.tools) {
    for (const [x, y] of tool.ring.map(tool.place)) {
      assert.ok(Math.abs(x) + 0.5 <= set.halfInside.x && Math.abs(y) + 0.5 <= set.halfInside.y);
    }
  }
});

test('says when a tool blocks the finger slot of another', () => {
  const row = (gap) => planTools([rectangle(20, 100)], [rectangle(20, 100), { x: 20 + gap }]);
  assert.equal(row(13).blocked.length, 0);
  assert.equal(row(8).blocked.length, 2);
});

test('lining up straightens the tools and keeps their order, with finger room between', () => {
  const messy = planTools(
    [rectangle(20, 100), { x: 30, angle: 12 }],
    [rectangle(30, 80), { x: 0, y: 9 }],
    [rectangle(20, 100), { x: 40, angle: 170 }],
  );
  assert.ok(messy.overlaps);
  const places = lineUp(messy.tools, messy.options.offset);
  assert.deepEqual(
    places.map(({ angle }) => angle),
    [0, 0, 180],
  );
  assert.ok(places[1].x < places[0].x && places[0].x < places[2].x);
  const outlines = [rectangle(20, 100), rectangle(30, 80), rectangle(20, 100)];
  const tidy = planTools(...outlines.map((outline, i) => [outline, places[i]]));
  assert.ok(Math.abs(Math.min(...tidy.pairs.map(({ wall }) => wall)) - 12) < 1e-9);
  assert.equal(tidy.blocked.length, 0);
});
