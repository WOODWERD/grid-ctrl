// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
//
// Small helpers for building page elements.

export const byId = (id) => document.getElementById(id);

/** Makes an element. Names with a dash, like aria-pressed, become attributes; the rest are properties. */
export function el(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name.includes('-')) element.setAttribute(name, value);
    else element[name] = value;
  }
  element.append(...children);
  return element;
}

export const button = (text, onclick, className = 'button') =>
  el('button', { type: 'button', className, textContent: text, onclick });

/** A small filled picture of one or more outlines. */
export function outlinePicture(outlines) {
  const SVG = 'http://www.w3.org/2000/svg';
  const margin = 2;
  const points = outlines.flat();
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const width = Math.max(...xs) - left;
  const height = Math.max(...ys) - top;

  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', [left - margin, top - margin, width + 2 * margin, height + 2 * margin].join(' '));
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  const drawn = outlines.map((outline) => `M${outline.map((point) => point.join(' ')).join('L')}Z`);
  path.setAttribute('d', drawn.join(''));
  svg.append(path);
  return svg;
}
