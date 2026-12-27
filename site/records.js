// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
//
// The two kinds of file Grid Ctrl reads: traced tools from Trace Ctrl, and a bin saved here.
// Both may have been edited by hand or come from a stranger, so everything is checked on the way in.

import { BIN_DEFAULTS, TOOL_DEFAULTS, bounds, cleanOptions, leanOf, prepare, rotation } from './core.js';

export const MAX_TOOLS = 24;
const MAX_POINTS = 20000;
const MAX_NAME = 60;
const SAME_LENGTH = 0.05; // an outline's length is rounded, so it can differ this much from the typed one
const UNPROVEN_SCALES = ['practice', 'unknown']; // the size has to be measured before anything is printed

/** A number above zero from a file or a form field, or null. A decimal comma is fine. */
export function positiveNumber(value) {
  const number = parseFloat(String(value).replace(',', '.'));
  return isFinite(number) && number > 0 ? number : null;
}

const cleanName = (name) => String(name).slice(0, MAX_NAME);

/** Reads one outline and what is known about its size. */
function parseOutline(record, fallbackName) {
  const points = record?.outline;
  if (!Array.isArray(points) || points.length < 3 || points.length > MAX_POINTS) {
    throw Error('That file has no tool outline in it.');
  }
  if (record.units && record.units !== 'mm') throw Error('That file is not in millimeters.');
  prepare(points); // throws if too few of the points are usable

  const outline = points.map((point) => [Number(point?.[0]), Number(point?.[1])]);
  const drawnLength = bounds(outline).height;
  if (!(drawnLength > 0)) throw Error('That outline has no size.');

  const scale = String(record.scale || '');
  const typedLength = positiveNumber(record.length);
  let length = Math.round(drawnLength * 100) / 100;
  if (UNPROVEN_SCALES.includes(scale)) length = null;
  else if (typedLength && Math.abs(typedLength - drawnLength) < SAME_LENGTH) length = typedLength;

  return {
    name: cleanName(record.name || fallbackName),
    length,
    thickness: positiveNumber(record.thickness),
    trace: {
      outline,
      drawnLength,
      scale,
      clearance: Number(record.clearance) || 0,
      stretched: Boolean(record.stretched),
    },
  };
}

function checkCount(tools) {
  if (!tools.length) throw Error('That file has no tool outline in it.');
  if (tools.length > MAX_TOOLS) throw Error(`That file has more than ${MAX_TOOLS} tools in it.`);
}

/**
 * Stands a tool from a set upright, so its length can be measured, and works out the options that put it back where it
 * lay in the photo.
 */
function standUpright(outline) {
  const ring = outline.map(([x, y]) => [x, -y]); // y is down in the file
  const angle = Math.round(leanOf(ring) * 10) / 10 + 0; // adding zero turns -0 into 0
  const upright = ring.map(rotation(-angle));
  const { left, right, bottom, top } = bounds(upright);
  const [x, y] = rotation(angle)([(left + right) / 2, (bottom + top) / 2]);
  return { outline: upright.map(([px, py]) => [px, -py]), place: { x, y, angle } };
}

/**
 * Reads traced tools (trace.json, format 1): one `outline`, or a set photographed together as a list of `tools`.
 * Gives back { name, tools }, each tool with the place { x, y, angle } it had in the photo.
 * Throws with a message for the person if the file can't be used.
 */
export function parseTrace(record, fallbackName = 'Tool') {
  if (!Array.isArray(record?.tools)) {
    const tool = parseOutline(record, fallbackName);
    return { name: tool.name, tools: [{ ...tool, place: { x: 0, y: 0, angle: 0 } }] };
  }
  const { units, scale, clearance, stretched } = record;
  checkCount(record.tools);
  if (UNPROVEN_SCALES.includes(scale)) throw Error('That file does not say how big its tools are.');
  const tools = record.tools.map((entry, i) => {
    const { name, outline, thickness } = entry || {};
    const tool = parseOutline({ name, outline, thickness, units, scale, clearance, stretched }, `Tool ${i + 1}`);
    const { outline: upright, place } = standUpright(tool.trace.outline);
    return { ...parseOutline({ ...tool, ...tool.trace, outline: upright, length: null }), place };
  });
  return { name: cleanName(record.name || fallbackName), tools };
}

/** Reads one tool in a saved bin: its outline, its measured size and its own choices. */
function parseBinTool(record) {
  const tool = parseOutline({ ...record?.trace, name: record?.name, thickness: record?.thickness }, 'Tool');
  return { ...tool, length: positiveNumber(record.length), options: cleanOptions(record.options, TOOL_DEFAULTS) };
}

/** Reads a saved bin: { name, tools, options }. A bin with one tool has everything at the top of the file. */
export function parseBin(record) {
  const entries = Array.isArray(record?.tools) ? record.tools : [record];
  checkCount(entries);
  const tools = entries.map(parseBinTool);
  return {
    name: cleanName(record.name || tools[0].name),
    tools,
    options: cleanOptions(record.options, BIN_DEFAULTS),
  };
}

/** The file for a bin. Its size is written out, so it opens the same even if the way sizes are suggested changes. */
export function binRecord({ name, tools, options }, plan) {
  const { unitsWide, unitsLong, unitsHigh } = plan;
  const kind = 'gridfinity bin';
  const size = [unitsWide, unitsLong, unitsHigh];
  const binOptions = { ...options, unitsWide, unitsLong, unitsHigh };
  const toolRecord = ({ length, thickness, trace, options: own }) => ({ length, thickness, trace, options: own });
  if (tools.length > 1) {
    const entries = tools.map((tool) => ({ name: tool.name, ...toolRecord(tool) }));
    return { format: 2, kind, name, size, options: binOptions, tools: entries };
  }
  const [tool] = tools;
  return { format: 1, kind, name, size, ...toolRecord(tool), options: { ...tool.options, ...binOptions } };
}

/* ---------- pictures for the lists ---------- */

// These throw when a file can't be opened, so the list can say so.

const drawTools = (tools) =>
  tools.map(({ length, trace, options }) => {
    const rotate = rotation(options.angle);
    return prepare(trace.outline, length ? length / trace.drawnLength : 1).map((point) => {
      const [x, y] = rotate(point);
      return [x + options.x, -(y + options.y)]; // y is down in a picture
    });
  });

export const tracePicture = (record) =>
  drawTools(parseTrace(record).tools.map((tool) => ({ ...tool, options: tool.place })));

export const binPicture = (record) => drawTools(parseBin(record).tools);
