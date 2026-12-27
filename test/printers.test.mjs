// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
// Where bins go on each printer's plate, and each printer's settings for Bambu Studio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_PRINTER, PRINTERS, placeOnPlate, printArea, settingsFor } from '../site/printers.js';
import { readSite, site } from './helpers.mjs';

const base = JSON.parse(readSite('bambu-settings.json'));
const settingsOf = (id) =>
  id === DEFAULT_PRINTER ? base : settingsFor(base, JSON.parse(readSite(`printers/${id}.json`)));
const corners = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

test('every size that fits lands where one nozzle reaches, clear of the reserved corner', () => {
  for (const printer of Object.values(PRINTERS)) {
    const { corner, depth, name, zones } = printer;
    let count = 0;
    for (let wide = 1; wide <= 10; wide++) {
      for (let long = 1; long <= 10; long++) {
        const [width, length] = [wide, long].map((units) => units * 42 - 0.5);
        const place = placeOnPlate(printer, width, length);
        if (!place) continue;
        count++;
        const { x, y, angle } = place;
        const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
        const label = `${wide}x${long} on ${name}`;
        const points = corners.map(([cornerX, cornerY]) => {
          const [fromX, fromY] = [(cornerX * width) / 2, (cornerY * length) / 2];
          return [x + cos * fromX - sin * fromY, y + sin * fromX + cos * fromY];
        });
        const near = 1e-6;
        const isReached = zones.some(([left, right]) =>
          points.every(([onX]) => onX > left - near && onX < right + near),
        );
        assert.ok(isReached, `${label} is out of reach`);
        assert.ok(
          points.every(([, onY]) => onY > -near && onY < depth + near),
          `${label} hangs over the edge`,
        );
        if (!corner) continue;
        // The nearest point of the bin to the reserved corner, measured in the bin's own directions
        const [toX, toY] = [corner.x - x, corner.y - y];
        const isOver = Math.abs(cos * toX + sin * toY) < width / 2 && Math.abs(-sin * toX + cos * toY) < length / 2;
        assert.ok(!isOver, `${label} covers the corner`);
      }
    }
    assert.ok(count >= 16, name);
  }
});

const fit = (id, wide, long) => placeOnPlate(PRINTERS[id], wide * 42 - 0.5, long * 42 - 0.5);

test('the limits of each kind of plate', () => {
  assert.equal(fit('x1c', 2, 5).isTight, false);
  assert.equal(fit('x1c', 2, 6).isTight, true);
  assert.equal(fit('x1c', 1, 7).angle, 45);
  assert.equal(fit('x1c', 2, 8), null);
  assert.equal(fit('x1c', 6, 6), null, 'the corner is in the way');
  assert.equal(fit('a1', 6, 6).angle, 0);
  assert.equal(fit('a1mini', 4, 4).angle, 0);
  assert.equal(fit('a1mini', 5, 1), null);
  assert.equal(fit('h2s', 8, 7).angle, 0);
  assert.equal(fit('h2s', 7, 8).angle, 90);
});

test('two nozzles: where both reach if it fits there, or else where one does', () => {
  assert.equal(fit('h2d', 7, 4).x, 175);
  assert.equal(placeOnPlate(PRINTERS.h2d, 324, 100).x, 162.5);
  assert.equal(placeOnPlate(PRINTERS.h2d, 330, 330), null);
  assert.deepEqual(printArea(PRINTERS.h2d), { width: 325, length: 320 });
  assert.equal(fit('x2d', 6, 3).x, 128);
});

test('every printer has complete settings of its own, that agree with its plate', () => {
  const files = fs.readdirSync(new URL('printers/', site)).map((name) => name.replace('.json', ''));
  assert.deepEqual(new Set([DEFAULT_PRINTER, ...files]), new Set(Object.keys(PRINTERS)));
  for (const [id, { corner, depth, name, zones }] of Object.entries(PRINTERS)) {
    const settings = settingsOf(id);
    assert.equal(settings.printer_settings_id, `Bambu Lab ${name} 0.4 nozzle`);
    assert.equal(settings.brim_type, 'no_brim');
    assert.ok(Object.keys(settings).length > 600, name);
    assert.ok(settings.machine_start_gcode.length > 100, name);
    const points = settings.printable_area.map((point) => point.split('x').map(Number));
    assert.equal(Math.max(...points.map(([, y]) => y)), depth, name);
    assert.ok(Math.max(...points.map(([x]) => x)) >= Math.max(...zones.flat()), name);
    assert.ok(Number(settings.printable_height) > 144, name);
    assert.equal(settings.bed_exclude_area.includes('18x28'), Boolean(corner), name);
  }
});
