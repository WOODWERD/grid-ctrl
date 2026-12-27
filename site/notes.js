// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
//
// What the page tells you about a bin: things to fix, things to know, and suggestions.
// A note is { kind, lead, text, action }. The kind is 'bad' (stops the STL), 'warning' (stands out), 'tip' or ''
// (worth knowing). The lead is a bold start.
// An action is { label, options, depths }, where options are the choices its button makes and depths has one for each
// tool, or { label, lineUp: true }.

import { FINGER_ROOM, GRID, GRID_GAP, LIMITS, MIN_WALL } from './core.js';
import { describeArea, placeOnPlate, printersThatFit } from './printers.js';

const NOTICEABLE = 0.05; // mm
const MIN_OFFSET = 0.2; // mm, below this a printed pocket tends to grip the tool

/** One decimal, and none when it would be a zero. */
export const mm = (value) => String(Math.round(value * 10) / 10);
export const boxSize = (box) => `${box.unitsWide} × ${box.unitsLong}`;

const AUTO_SIZE = { unitsWide: 0, unitsLong: 0 };
const LIST = new Intl.ListFormat('en-US');
const LINE_UP = { label: 'Line them up', lineUp: true };

const hasSeveral = (plan) => plan.tools.length > 1;
const isTooThin = ({ overlaps, wall }) => !overlaps && wall < MIN_WALL - 0.01;
const isShortOfRoom = ({ fingerRoom }) => fingerRoom !== null && fingerRoom < FINGER_ROOM - NOTICEABLE;
const lowest = (tools, key) => tools.reduce((least, tool) => (tool[key] < least[key] ? tool : least));

/** How the tools sit beside each other. One note for each kind of problem, however many tools have it. */
function layoutNotes({ tools, pairs, blocked }) {
  const notes = [];
  const andMore = (list) => (list.length > 1 ? ` The same goes for ${list.length - 1} more.` : '');
  const overlapping = pairs.filter((pair) => pair.overlaps);
  const thin = pairs.filter(isTooThin);
  if (overlapping.length) {
    const [{ first, second }] = overlapping;
    notes.push({
      kind: 'bad',
      text: `${tools[first].name} and ${tools[second].name} are on top of each other.${andMore(overlapping)}`,
      action: LINE_UP,
    });
  }
  if (thin.length) {
    const [{ first, second, wall }] = thin;
    const needed = Math.ceil((MIN_WALL - wall) * 10 - 1e-6) / 10;
    notes.push({
      text:
        `The wall between ${tools[first].name} and ${tools[second].name} is too thin to print, so it is left out. ` +
        `Move them ${mm(needed)} mm apart to keep it.${andMore(thin)}`,
      action: LINE_UP,
    });
  }
  if (blocked.length && !overlapping.length) {
    const [{ tool, by }] = blocked;
    notes.push({
      text: `${tools[by].name} is in the way of a finger beside ${tools[tool].name}.${andMore(blocked)}`,
      action: LINE_UP,
    });
  }
  return notes;
}

function sizeNotes(plan) {
  const notes = [];
  const suggested = boxSize(plan.suggested);
  const useSuggested = { label: `Use ${suggested}`, options: AUTO_SIZE };

  if (!plan.fits) {
    const { x, y } = plan.overflow;
    const tooBig = [x > 0.01 && `${mm(x)} mm too wide`, y > 0.01 && `${mm(y)} mm too long`].filter(Boolean);
    notes.push({
      kind: 'bad',
      text: `${hasSeveral(plan) ? 'The tools are' : 'The tool is'} ${tooBig.join(' and ')} for a ${boxSize(plan)} box.`,
      action: useSuggested,
    });
  }
  if (!plan.depthFits) {
    const { options, deepest } = plan.tools.find((tool) => !tool.depthFits);
    notes.push({
      kind: 'bad',
      text: `${mm(options.depth)} mm is too deep for ${plan.unitsHigh} high. The most it can take is ${mm(deepest)} mm.`,
      action: { label: `Use ${plan.autoHigh} high`, options: { unitsHigh: 0 } },
    });
  }
  const cramped = plan.tools.filter(isShortOfRoom);
  if (plan.fits && cramped.length) {
    const tool = lowest(cramped, 'fingerRoom');
    const beside = hasSeveral(plan) ? tool.name : 'the tool';
    const biggerHelps = plan.suggested.unitsWide > plan.unitsWide || plan.suggested.unitsLong > plan.unitsLong;
    notes.push({
      text: `Only ${mm(tool.fingerRoom)} mm of finger room beside ${beside}. ${FINGER_ROOM} mm or more is easier.`,
      action: biggerHelps ? useSuggested : null,
    });
  }
  return notes;
}

const sizeInMm = ({ unitsWide, unitsLong }) => [unitsWide, unitsLong].map((units) => units * GRID - GRID_GAP);

/** What would make a bin small enough for the printer, as { text, action }. */
function wayToFit(plan, printer) {
  const { suggested, turned, withoutLip } = plan;
  const ways = [
    [suggested, `Use ${boxSize(suggested)}`, {}],
    [turned, 'Turn the tool', { angle: turned?.angle }],
    [withoutLip, 'Remove the lip', { lip: false }],
  ];
  const way = ways.find(([box]) => box && placeOnPlate(printer, ...sizeInMm(box)));
  if (way) {
    const [box, label, options] = way;
    const result = box === suggested ? '' : ` That gives a ${boxSize(box)} box.`;
    const text = `${label} to make it fit.${result}`;
    return { text, action: { label, options: { ...options, ...AUTO_SIZE } } };
  }
  return { text: hasSeveral(plan) ? 'To make it fit, move some of the tools to another bin.' : '' };
}

function tooBigNote(plan, printer) {
  const { width, length } = plan;
  const others = printersThatFit(width, length);
  const { text, action } = wayToFit(plan, printer);
  const parts = [
    `This bin is too big for the ${printer.name}. It is ${mm(width)} × ${mm(length)} mm, and the printer's plate is ` +
      `${describeArea(printer)}.`,
    others.length ? `It fits the ${LIST.format(others)}.` : 'It is too big for every printer in Setup.',
    text,
  ];
  return { kind: 'warning', lead: 'ATTENTION:', text: parts.filter(Boolean).join(' '), action };
}

/** How the bin goes on the plate, when that needs care. */
function printerNotes(plan, printer) {
  const place = placeOnPlate(printer, plan.width, plan.length);
  if (!place) return [tooBigNote(plan, printer)];
  const notes = [];
  if (place.angle) {
    const turn = `${Math.abs(place.angle)}°`;
    notes.push({
      text: `This only fits the ${printer.name} turned ${turn} on the plate. The Bambu Studio file has it that way.`,
    });
  }
  if (place.isTight) {
    notes.push({
      text: `This fills the ${printer.name} plate, with about ${mm(place.spare)} mm to spare at the edge. Keep the brim off.`,
    });
  }
  return notes;
}

/** Says when a tool is in the way of a bin on top, and what to change. */
function stackingNotes(plan) {
  const { options, tools, stackable } = plan;
  const proud = tools.filter((tool) => tool.standsProud > NOTICEABLE).sort((a, b) => b.standsProud - a.standsProud);
  if (!options.lip || !proud.length) return [];

  const nameOf = (tool) => (hasSeveral(plan) ? tool.name : 'the tool');
  const [tallest] = proud;
  const problem = `Another bin can't stack on top while ${nameOf(tallest)} stands ${mm(tallest.standsProud)} mm above it.`;
  const note = { kind: 'warning', lead: 'ATTENTION:' };
  if (!stackable) {
    const thickest = proud.reduce((most, tool) => (tool.thickness > most.thickness ? tool : most));
    const [, deepest] = LIMITS.depth;
    const why = `${mm(thickest.thickness)} mm is too thick for ${nameOf(thickest)} to sit level, as a pocket can only be ${deepest} mm deep.`;
    return [{ ...note, text: `${problem} ${why}` }];
  }

  const { depths, unitsHigh } = stackable;
  const owner = hasSeveral(plan) ? ` of ${tallest.name}` : '';
  const sink =
    proud.length > 1
      ? `sink ${proud.length} tools level with the top`
      : `set the depth${owner} to ${mm(depths[tools.indexOf(tallest)])} mm`;
  const raise = unitsHigh > plan.unitsHigh ? ` and make the box ${unitsHigh} high instead of ${plan.unitsHigh}` : '';
  const unknown = tools.filter((tool) => tool.standsProud === null).length;
  const alsoCheck = unknown ? ` Add the missing thickness for ${unknown} more to check the whole bin.` : '';
  const isAutoHigh = !options.unitsHigh;
  return [
    {
      ...note,
      text: `${problem} To make it stackable, ${sink}${raise}.${alsoCheck}`,
      action: { label: 'Make it stackable', depths, options: { unitsHigh: isAutoHigh ? 0 : unitsHigh } },
    },
  ];
}

function suggestions(plan, printer) {
  if (!placeOnPlate(printer, plan.width, plan.length)) return []; // the warning already says what helps
  const notes = [];
  const { options, turned, withoutLip } = plan;
  const isAutoSize = !options.unitsWide && !options.unitsLong;

  if (turned && isAutoSize) {
    notes.push({
      kind: 'tip',
      text: `Turned ${turned.angle}°, it would fit ${boxSize(turned)} instead of ${boxSize(plan.suggested)}.`,
      action: { label: 'Turn it', options: { angle: turned.angle, ...AUTO_SIZE } },
    });
  }
  if (withoutLip && isAutoSize) {
    notes.push({
      kind: 'tip',
      text: `Without the stacking lip it would fit ${boxSize(withoutLip)}.`,
      action: { label: 'Remove the lip', options: { lip: false } },
    });
  }
  return notes;
}

function fitNotes({ options: { offset }, tools }) {
  const notes = [];
  const traces = tools.map((tool) => tool.trace);
  const withGap = traces.find((trace) => trace.clearance);
  if (offset < MIN_OFFSET) {
    notes.push({ text: 'With almost no offset the tool will likely jam. Prints come out slightly tight.' });
  }
  if (withGap) {
    notes.push({ text: `This trace already has ${mm(withGap.clearance)} mm of gap in it. The offset adds to that.` });
  }
  if (traces.some((trace) => trace.stretched)) {
    notes.push({
      kind: 'tip',
      text: 'This trace was stretched sideways to match a measured width. Test fit it first.',
    });
  }
  return notes;
}

/** Each tool in the plan also needs its name and trace. The printer is one from printers.js. */
export const planNotes = (plan, printer) => [
  ...layoutNotes(plan),
  ...sizeNotes(plan),
  ...printerNotes(plan, printer),
  ...stackingNotes(plan),
  ...suggestions(plan, printer),
  ...fitNotes(plan),
];

export function sizeHelp(plan) {
  const { suggested, tools } = plan;
  const isSmallest = plan.unitsWide === suggested.unitsWide && plan.unitsLong === suggested.unitsLong;
  const hasSlots = tools.some(({ options }) => options.access === 'middle' || options.access === 'ends');
  const size = isSmallest
    ? `${boxSize(suggested)} is the smallest that fits${hasSlots ? ' with finger room' : ''}.`
    : `Smallest that fits is ${boxSize(suggested)}.`;
  return `${size} Height is in 7 mm steps.`;
}

/** How close the picked tool is to the others. */
export function layoutHelp({ tools, pairs }, picked) {
  if (tools.length < 2) return 'Zero is the way it was traced.';
  const own = pairs.filter(({ first, second }) => first === picked || second === picked);
  const { first, second, overlaps, wall } = lowest(own, 'wall');
  const neighbor = tools[first === picked ? second : first].name;
  if (overlaps) return `${tools[picked].name} is on top of ${neighbor}.`;
  if (wall < MIN_WALL - 0.01) return `Too close to ${neighbor} for a wall between them.`;
  return `The wall to ${neighbor} is ${mm(wall)} mm.`;
}

export function depthHelp({ standsProud }) {
  if (standsProud === null) return 'Add the thickness above to see how far the tool stands out of the bin.';
  if (standsProud > NOTICEABLE) return `The tool stands ${mm(standsProud)} mm above the top.`;
  if (standsProud < -NOTICEABLE) return `The tool sits ${mm(-standsProud)} mm below the top.`;
  return 'The tool sits level with the top.';
}

const WHERE_THE_SIZE_CAME_FROM = {
  'typed length': 'The size comes from the length typed when it was traced.',
  'typed width': 'The size comes from the width typed when it was traced.',
  reference: 'The size comes from the flat sheet in the photo.',
};

export function lengthHelp(length, trace) {
  if (trace.scale === 'practice') {
    return 'This is a practice outline and its real size is not confirmed. Measure the pliers end to end and type it here to unlock the STL.';
  }
  if (!length) return 'This file does not say how big the tool is. Type its length to unlock the STL.';
  const source =
    Math.abs(length - trace.drawnLength) > NOTICEABLE
      ? `Resized from ${mm(trace.drawnLength)} mm in the file.`
      : WHERE_THE_SIZE_CAME_FROM[trace.scale] || '';
  return `${source} Check it against a ruler before you print.`.trim();
}

const ACCESS_NAMES = { none: 'None', middle: 'One grip', ends: 'Two grips', tip: 'Press to tip' };

function layoutSetting({ tools, pairs, overlaps }) {
  const [{ options }] = tools;
  if (tools.length < 2) return { text: options.angle ? `Turned ${mm(options.angle)}°` : 'Straight', kind: '' };
  if (overlaps) return { text: 'Overlapping', kind: 'bad' };
  if (pairs.some(isTooThin)) return { text: 'Too close', kind: 'warn' };
  return { text: `${mm(lowest(pairs, 'wall').wall)} mm apart`, kind: '' };
}

function depthSetting(tools) {
  const depths = tools.map(({ options }) => options.depth);
  const [least, most] = [Math.min(...depths), Math.max(...depths)];
  return least === most ? `${mm(least)} mm` : `${mm(least)} to ${mm(most)} mm`;
}

/** What each section is set to, shown in its heading as { text, kind }. The kind is 'bad', 'warn' or ''. */
export function settings(plan, printer) {
  const { options, tools } = plan;
  const [{ name, options: own }] = tools;
  const isMeasured = tools.every((tool) => tool.length);
  const isSameAccess = tools.every((tool) => tool.options.access === own.access);
  const isTooBig = !placeOnPlate(printer, plan.width, plan.length);
  const boxKind = plan.fits && plan.depthFits ? (isTooBig ? 'warn' : '') : 'bad';
  return {
    tool: isMeasured
      ? { text: hasSeveral(plan) ? `${tools.length} tools` : name, kind: '' }
      : { text: 'Type its length', kind: 'warn' },
    layout: layoutSetting(plan),
    box: { text: `${boxSize(plan)} × ${plan.unitsHigh}`, kind: boxKind },
    depth: { text: depthSetting(tools), kind: plan.depthFits ? '' : 'bad' },
    offset: { text: `${mm(options.offset)} mm`, kind: options.offset < MIN_OFFSET ? 'warn' : '' },
    access: {
      text: isSameAccess ? ACCESS_NAMES[own.access] : 'Mixed',
      kind: tools.some(isShortOfRoom) || plan.blocked.length ? 'warn' : '',
    },
  };
}

export const ACCESS_HELP = {
  none: 'Just the tool shape. Best when the tool stands well above the top.',
  middle: 'A finger slot across the tool.',
  ends: 'Two finger slots, for long tools you lift with both hands.',
  tip: 'Press one end and the other lifts. The pocket floor drops 6 mm under the end you press.',
};
