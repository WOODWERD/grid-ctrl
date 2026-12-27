// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
//
// Reads a tool outline from an SVG file. The browser does the curve math.

import { ringArea } from './core.js';

const SVG = 'http://www.w3.org/2000/svg';
const MM_PER_UNIT = { mm: 1, cm: 10, in: 25.4 };
const SHAPES = 'path,polygon,rect,circle,ellipse';
const SHAPE_ATTRIBUTES = ['points', 'x', 'y', 'width', 'height', 'r', 'cx', 'cy', 'rx', 'ry'];
const POINT_SPACING = 0.4; // mm

/** How many mm one drawing unit is, or null if the file doesn't say. */
function readScale(svg) {
  const width = /^([\d.]+)\s*(mm|cm|in)$/.exec((svg.getAttribute('width') || '').trim());
  const viewBox = (svg.getAttribute('viewBox') || '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (!width || viewBox.length !== 4 || !(viewBox[2] > 0)) return null;
  return (width[1] * MM_PER_UNIT[width[2]]) / viewBox[2];
}

/** One path can hold several outlines. They can only be split apart when every start is absolute ("M"). */
function splitPath(data) {
  const hasRelativeStart = /m/.test(data.slice(1));
  return hasRelativeStart ? [data] : data.split(/(?=M)/).filter((part) => part.trim());
}

/** Clean copies of a shape, one for each outline in it, with nothing else from the file. */
function copyShapes(source) {
  const data = source.getAttribute('d');
  return (data ? splitPath(data) : [null]).map((part) => {
    const copy = document.createElementNS(SVG, source.nodeName);
    for (const name of SHAPE_ATTRIBUTES) {
      if (source.hasAttribute(name)) copy.setAttribute(name, source.getAttribute(name));
    }
    if (part) copy.setAttribute('d', part);
    return copy;
  });
}

function samplePoints(shape, scale) {
  let length = 0;
  try {
    length = shape.getTotalLength();
  } catch {
    return []; // not a drawable shape
  }
  if (!length) return [];
  const count = Math.min(3000, Math.max(60, Math.ceil((length * scale) / POINT_SPACING)));
  return Array.from({ length: count }, (_, i) => {
    const { x, y } = shape.getPointAtLength((length * i) / count);
    return [x, y];
  });
}

/** Gives back the largest outline in the file as a trace record. */
export function readSvg(text) {
  const file = new DOMParser().parseFromString(text, 'image/svg+xml');
  const svg = file.documentElement;
  if (svg.nodeName !== 'svg') throw Error('That SVG could not be read.');

  const knownScale = readScale(svg);
  const scale = knownScale || 1;
  let largest = null;
  let largestArea = 0;
  for (const shape of [...file.querySelectorAll(SHAPES)].flatMap(copyShapes)) {
    const points = samplePoints(shape, scale);
    const area = Math.abs(ringArea(points));
    if (area > largestArea) {
      largest = points;
      largestArea = area;
    }
  }
  if (!largest) throw Error('That SVG has no outline in it.');
  return {
    name: file.querySelector('title')?.textContent || '',
    outline: largest.map(([x, y]) => [x * scale, y * scale]),
    scale: knownScale ? 'svg' : 'unknown',
  };
}
