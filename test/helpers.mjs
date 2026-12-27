// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
import fs from 'node:fs';
import { TOOL_DEFAULTS, plan, prepare } from '../site/core.js';

/** The site folder, as a URL to resolve file names against. */
export const site = new URL('../site/', import.meta.url);
export const readSite = (name) => fs.readFileSync(new URL(name, site), 'utf8');

export const rectangle = (width, height) => [
  [0, 0],
  [width, 0],
  [width, height],
  [0, height],
];
export const practicePliers = JSON.parse(readSite('practice.json')).outline;

/** A plan for tools given as [outline, options, more], with options for the bin and the tool together. */
export function planTools(...tools) {
  const binOptions = {};
  const list = tools.map(([outline, chosen = {}, more = {}], i) => {
    const options = {};
    for (const [key, value] of Object.entries(chosen)) (key in TOOL_DEFAULTS ? options : binOptions)[key] = value;
    return { name: `Tool ${i + 1}`, length: 100, thickness: null, trace: {}, ...more, ring: prepare(outline), options };
  });
  return plan(list, binOptions);
}
export const planTool = (...tool) => planTools(tool);

/** A traced tool as Trace Ctrl saves it. */
export const traceRecord = (changes = {}) => ({
  format: 1,
  id: 'wrench',
  name: 'Wrench',
  units: 'mm',
  length: 120,
  width: 20,
  thickness: 6,
  scale: 'typed length',
  outline: rectangle(20, 120),
  ...changes,
});

/** Three screwdrivers from one photo, the last one lying a little crooked. */
export function setRecord(changes = {}) {
  const driver = (x, degrees = 0) => {
    const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
    return rectangle(20, 120).map(([px, py]) => {
      const [dx, dy] = [px - 10, py - 60];
      return [x + dx * cos - dy * sin, 100 + dx * sin + dy * cos];
    });
  };
  return {
    format: 1,
    name: 'Screwdriver set',
    units: 'mm',
    scale: 'reference',
    clearance: 0,
    stretched: false,
    tools: [
      { name: 'Small', outline: driver(20), thickness: 12 },
      { name: 'Medium', outline: driver(60), thickness: 18 },
      { name: 'Large', outline: driver(105, 5), thickness: null },
    ],
    ...changes,
  };
}
