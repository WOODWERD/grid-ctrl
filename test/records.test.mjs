// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BIN_DEFAULTS, TOOL_DEFAULTS, plan, prepare } from '../site/core.js';
import {
  MAX_TOOLS,
  binPicture,
  binRecord,
  parseBin,
  parseTrace,
  positiveNumber,
  tracePicture,
} from '../site/records.js';
import { rectangle, setRecord, traceRecord } from './helpers.mjs';

test('numbers as people type them', () => {
  assert.equal(positiveNumber('10,5'), 10.5);
  for (const value of ['', 'abc', '-3', 0, null]) assert.equal(positiveNumber(value), null);
});

const openTool = (record) => parseTrace(record).tools[0];
const planOf = ({ tools, options }) =>
  plan(
    tools.map((tool) => ({ ...tool, ring: prepare(tool.trace.outline) })),
    options,
  );
const saveAndOpen = (bin) => JSON.parse(JSON.stringify(binRecord(bin, planOf(bin))));

test('a trace opens at the length that was typed, not the rounded outline', () => {
  assert.equal(openTool(traceRecord({ length: 120.02 })).length, 120.02);
  assert.equal(openTool(traceRecord({ length: 300 })).length, 120, 'a length that does not match is ignored');
});

test('an outline of unproven size has to be measured first', () => {
  for (const scale of ['practice', 'unknown']) assert.equal(openTool(traceRecord({ scale })).length, null);
});

test('files that are not traces are refused', () => {
  assert.throws(() => parseTrace(null), /no tool outline/);
  assert.throws(() => parseTrace({ outline: [[0, 0]] }), /no tool outline/);
  assert.throws(() => parseTrace(traceRecord({ units: 'in' })), /millimeters/);
  assert.throws(() => parseTrace(traceRecord({ outline: rectangle(20, 0) })), /no size/);
});

const withOptions = ({ name, tools }, options = {}) => ({
  name,
  tools: tools.map(({ place, ...tool }) => ({ ...tool, options: { ...TOOL_DEFAULTS, ...place, ...options } })),
  options: { ...BIN_DEFAULTS },
});

test('a saved bin opens exactly as it was, with its size fixed', () => {
  for (const record of [traceRecord(), setRecord()]) {
    const bin = withOptions(parseTrace(record), { access: 'ends', position: 0.2, depth: 4 });
    const { unitsWide, unitsLong, unitsHigh } = planOf(bin);
    const saved = saveAndOpen(bin);
    assert.deepEqual(saved.size, [unitsWide, unitsLong, unitsHigh]);
    assert.deepEqual(parseBin(saved), { ...bin, options: { ...bin.options, unitsWide, unitsLong, unitsHigh } });
  }
});

test('a bin saved before there were sets still opens', () => {
  const { tools } = parseTrace(traceRecord());
  const options = {
    unitsWide: 2,
    unitsLong: 4,
    unitsHigh: 3,
    angle: 10,
    depth: 9,
    offset: 1,
    access: 'tip',
    lip: false,
  };
  const { name, length, thickness, trace } = tools[0];
  const bin = parseBin({ format: 1, kind: 'gridfinity bin', name, size: [2, 4, 3], length, thickness, trace, options });
  assert.equal(bin.tools.length, 1);
  assert.deepEqual({ ...bin.tools[0].options, ...bin.options }, { ...TOOL_DEFAULTS, ...BIN_DEFAULTS, ...options });
});

test('a set opens where its tools lay, each one upright so it can be measured', () => {
  const { name, tools } = parseTrace(setRecord());
  assert.equal(name, 'Screwdriver set');
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ['Small', 'Medium', 'Large'],
  );
  assert.deepEqual(
    tools.map((tool) => tool.thickness),
    [12, 18, null],
  );
  assert.deepEqual(
    tools.map((tool) => tool.length),
    [120, 120, 120],
  );
  const places = tools.map(({ place }) => Object.values(place).map((value) => Math.round(value * 100) / 100));
  assert.deepEqual(places, [
    [20, -100, 0],
    [60, -100, 0],
    [105, -100, -5],
  ]);

  // Put back at its angle, the crooked one lands on the outline from the file.
  const drawn = tracePicture(setRecord())[2];
  const traced = setRecord().tools[2].outline;
  for (const [x, y] of traced) assert.ok(drawn.some(([dx, dy]) => Math.hypot(dx - x, dy - y) < 0.01));
});

test('a set that cannot be used is refused', () => {
  assert.throws(() => parseTrace(setRecord({ tools: [] })), /no tool outline/);
  assert.throws(() => parseTrace(setRecord({ tools: [null] })), /no tool outline/);
  assert.throws(() => parseTrace(setRecord({ scale: 'unknown' })), /how big/);
  const tooMany = Array(MAX_TOOLS + 1).fill(setRecord().tools[0]);
  assert.throws(() => parseTrace(setRecord({ tools: tooMany })), /more than 24/);
});

test('pictures show every tool, and refuse a damaged file', () => {
  const bin = withOptions(parseTrace(setRecord()));
  assert.equal(binPicture(saveAndOpen(bin)).length, 3);
  for (const damaged of [null, undefined, {}, { tools: 'x' }]) {
    assert.throws(() => tracePicture(damaged));
    assert.throws(() => binPicture(damaged));
  }
});
