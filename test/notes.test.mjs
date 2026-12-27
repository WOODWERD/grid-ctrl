// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as notes from '../site/notes.js';
import { PRINTERS, placeOnPlate } from '../site/printers.js';
import { planTool, planTools, rectangle } from './helpers.mjs';

const { layoutHelp } = notes;
const planNotes = (plan, printer = PRINTERS.x1c) => notes.planNotes(plan, printer);
const settings = (plan, printer = PRINTERS.x1c) => notes.settings(plan, printer);
const bar = rectangle(20, 100);
const notesFor = (options, thickness = null, trace = {}) => planNotes(planTool(bar, options, { thickness, trace }));

test('a good bin has nothing to say', () => {
  assert.deepEqual(notesFor({ depth: 12 }, 12), []);
});

test('the button on a size problem fixes it', () => {
  const tooSmall = { unitsWide: 1, unitsLong: 1 };
  const [note] = notesFor(tooSmall);
  assert.equal(note.kind, 'bad');
  assert.match(note.text, /too long for a 1 × 1 box/);
  assert.ok(planTool(bar, { ...tooSmall, ...note.action.options }).fits);
});

test('the button on a depth problem fixes it', () => {
  const tooDeep = { depth: 30, unitsHigh: 2 };
  const note = notesFor(tooDeep).find(({ text }) => text.includes('too deep'));
  assert.ok(planTool(bar, { ...tooDeep, ...note.action.options }).depthFits);
});

const stackingNote = (binPlan) => planNotes(binPlan).find(({ lead }) => lead === 'ATTENTION:');

test('the button on the stacking warning clears it, for any thickness and access', () => {
  for (const access of ['none', 'middle', 'ends', 'tip']) {
    for (const unitsHigh of [0, 2, 3, 9]) {
      for (const thickness of [12.1, 18, 19.5, 33.3, 60]) {
        const before = planTool(bar, { depth: 12, access, unitsHigh }, { thickness });
        const { kind, action } = stackingNote(before);
        assert.equal(kind, 'warning');
        const [depth] = action.depths;
        const after = planTool(bar, { access, ...action.options, depth }, { thickness });
        assert.ok(after.depthFits && after.unitsHigh >= before.unitsHigh);
        assert.ok(after.tools[0].standsProud <= 0 && after.tools[0].standsProud > -0.5);
        assert.equal(stackingNote(after), undefined);
      }
    }
  }
});

test('the stacking warning names the exact change', () => {
  const one = stackingNote(planTool(bar, { depth: 12 }, { thickness: 19.5 }));
  assert.equal(
    one.text,
    "Another bin can't stack on top while the tool stands 7.5 mm above it. " +
      'To make it stackable, set the depth to 19.5 mm and make the box 4 high instead of 3.',
  );
  const roomy = stackingNote(planTool(bar, { depth: 12, unitsHigh: 5 }, { thickness: 19.5 }));
  assert.match(roomy.text, /set the depth to 19\.5 mm\.$/);
  const thick = stackingNote(planTool(bar, { depth: 12 }, { thickness: 70 }));
  assert.match(thick.text, /70 mm is too thick/);
  assert.equal(thick.action, undefined);
  assert.equal(stackingNote(planTool(bar, { depth: 12, lip: false }, { thickness: 19.5 })), undefined);
});

test('the stacking warning covers every tool in a set', () => {
  const tools = [
    [{ x: -40, depth: 10 }, 24],
    [{ x: 0, depth: 20 }, 18],
    [{ x: 40, depth: 10, access: 'tip' }, 30.2],
    [{ x: 80, depth: 8 }, null],
  ];
  const makeSet = (change = () => ({})) =>
    planTools(...tools.map(([options, thickness], i) => [bar, { ...options, ...change(i) }, { thickness }]));
  const { text, action } = stackingNote(makeSet());
  assert.match(text, /while Tool 3 stands 20\.2 mm above it\. To make it stackable, sink 2 tools level with the top/);
  assert.match(text, /missing thickness for 1 more/);
  assert.deepEqual(action.depths, [24, 20, 30.5, 8]);
  const after = makeSet((i) => ({ ...action.options, depth: action.depths[i] }));
  assert.ok(after.depthFits);
  assert.equal(stackingNote(after), undefined);
});

test('warns about things in the trace that affect the fit', () => {
  const text = notesFor({}, null, { clearance: 0.5, stretched: true }).map((note) => note.text);
  assert.ok(text.some((line) => line.includes('already has 0.5 mm of gap')));
  assert.ok(text.some((line) => line.includes('stretched')));
});

test('headings show each setting, and point at the section with the problem', () => {
  const headings = (options, more) => settings(planTool(bar, options, { name: 'Wrench', ...more }));
  const good = headings({ depth: 12 });
  assert.deepEqual(good.tool, { text: 'Wrench', kind: '' });
  assert.deepEqual(good.layout, { text: 'Straight', kind: '' });
  assert.deepEqual(good.box, { text: '2 × 3 × 3', kind: '' });
  assert.deepEqual(good.access, { text: 'One grip', kind: '' });
  assert.equal(headings({}, { length: null }).tool.kind, 'warn');
  assert.equal(headings({ depth: 30, unitsHigh: 2 }).depth.kind, 'bad');
});

const pair = (gap, options = {}) => planTools([bar, options], [bar, { ...options, x: 20 + gap }]);

test('tools on top of each other stop the bin, a thin wall is only a warning', () => {
  const [overlap] = planNotes(pair(-5));
  assert.equal(overlap.kind, 'bad');
  assert.match(overlap.text, /Tool 1 and Tool 2 are on top of each other/);
  assert.ok(overlap.action.lineUp);
  assert.deepEqual(settings(pair(-5)).layout, { text: 'Overlapping', kind: 'bad' });

  const [thin] = planNotes(pair(2, { access: 'none' })); // leaves 1 mm of wall
  assert.notEqual(thin.kind, 'bad');
  assert.match(thin.text, /too thin to print.*Move them 0.6 mm apart/);
  assert.match(layoutHelp(pair(2), 0), /Too close to Tool 2/);

  assert.deepEqual(planNotes(pair(13, { depth: 12 })), []);
  assert.deepEqual(settings(pair(13)).layout, { text: '12 mm apart', kind: '' });
  assert.equal(layoutHelp(pair(13), 1), 'The wall to Tool 1 is 12 mm.');
});

test('headings sum up a set', () => {
  const set = settings(planTools([bar, { depth: 10 }], [bar, { x: 40, depth: 14, access: 'none' }]));
  assert.equal(set.tool.text, '2 tools');
  assert.equal(set.depth.text, '10 to 14 mm');
  assert.equal(set.access.text, 'Mixed');
});

const tooBig = (binPlan, printer) => planNotes(binPlan, printer).find(({ text }) => text.includes('too big for the'));

test('a bin too big for the printer says which ones it fits', () => {
  const long = planTool(rectangle(20, 300), { access: 'none' });
  const note = tooBig(long);
  assert.equal(note.kind, 'warning');
  assert.equal(note.lead, 'ATTENTION:');
  assert.equal(
    note.text,
    "This bin is too big for the X1 Carbon. It is 41.5 × 335.5 mm, and the printer's plate is 256 × 256 mm, " +
      'less the 18 × 28 mm front left corner it keeps for itself. ' +
      'It fits the A2L, H2S, H2D, H2D Pro, H2C, and H3C.',
  );
  assert.equal(note.action, undefined);
  assert.equal(settings(long).box.kind, 'warn');
  assert.equal(tooBig(long, PRINTERS.h2s), undefined);
  assert.equal(settings(long, PRINTERS.h2s).box.kind, '');
  assert.match(tooBig(planTool(bar, { unitsWide: 12, unitsLong: 12 })).text, /too big for every printer/);
});

test('the button on the too big warning makes it fit', () => {
  const cases = [
    [bar, { unitsLong: 9, unitsWide: 3 }, 'x1c', /^Use 2 × 3$/],
    [rectangle(79, 246), { access: 'none', offset: 0.5 }, 'x1c', /^Remove the lip$/],
  ];
  for (const [outline, options, id, label] of cases) {
    const note = tooBig(planTool(outline, options), PRINTERS[id]);
    assert.match(note.action.label, label);
    const after = planTool(outline, { ...options, ...note.action.options });
    assert.ok(after.fits && placeOnPlate(PRINTERS[id], after.width, after.length));
  }
});

test('a set too big for the printer can be split', () => {
  const set = planTools(...[0, 80, 160, 240, 320].map((x) => [bar, { x }]));
  assert.match(tooBig(set).text, /move some of the tools to another bin/);
});

test('says how the bin has to go on the plate', () => {
  const text = (unitsWide, unitsLong, id) =>
    planNotes(planTool(bar, { unitsWide, unitsLong }), PRINTERS[id])
      .map((note) => note.text)
      .join(' ');
  assert.match(text(1, 7, 'x1c'), /only fits the X1 Carbon turned 45° on the plate/);
  assert.match(text(2, 6, 'x1c'), /about 2\.3 mm to spare at the edge\. Keep the brim off/);
  assert.match(text(7, 8, 'h2s'), /only fits the H2S turned 90°/);
});
