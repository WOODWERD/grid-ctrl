// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
//
// The page: connects the controls to the plan (core.js), the solid (solid.js) and the preview (view.js).

import loadManifold from './vendor/manifold.js';
import {
  BIN_DEFAULTS,
  LIMITS,
  TOOL_DEFAULTS,
  bounds,
  clamp,
  lineUp,
  moveBeside,
  plan as makePlan,
  prepare,
} from './core.js';
import { byId, button, el } from './dom.js';
import { slug } from './github.js';
import { createLibrary } from './library.js';
import { ACCESS_HELP, boxSize, depthHelp, layoutHelp, lengthHelp, mm, planNotes, settings, sizeHelp } from './notes.js';
import { DEFAULT_PRINTER, PRINTERS, describeArea, placeOnPlate, settingsFor } from './printers.js';
import { MAX_TOOLS, binRecord, parseBin, parseTrace, positiveNumber } from './records.js';
import { saveFile } from './save-file.js';
import { buildBin, toStl } from './solid.js';
import { toBambuProject } from './bambu.js';
import { getSetup, read, saveSetup, write } from './store.js';
import { readSvg } from './svg.js';
import { createView } from './view.js';

const STATE_KEY = 'gridctrl.v1';
const TWO_THIRDS = 0.67;
const TOOL_SLIDERS = ['angle', 'depth', 'position', 'fingerWidth'];
const CHECKBOXES = ['lip', 'magnets'];
const ACCESS_CHOICES = ['access', 'position', 'side', 'fingerWidth', 'end'];
const USUAL = { offset: 'usualOffset', lip: 'usualLip', magnets: 'usualMagnets' }; // the controls in Setup
const AUTO_SIZE = { unitsWide: 0, unitsLong: 0, unitsHigh: 0 };

// Everything you chose. It is saved on this device after each change, in the same form as a saved bin.
// Each tool is { name, length, thickness, trace, options }. `picked` is the one the controls are for.
const state = { name: '', tools: [], options: { ...BIN_DEFAULTS }, picked: 0, showTool: true };

// What was chosen in Setup: the printer, and what new bins start with. It stays on this device, not in a saved bin.
const { offset, lip, magnets } = BIN_DEFAULTS;
const setup = { printer: DEFAULT_PRINTER, offset, lip, magnets };

let plan = null; // worked out from the state on every change
let mesh = null; // the finished bin, or null while there is none to save
let manifold = null; // the shape engine, once it has loaded
let bambuSettings = null; // the print settings for the chosen printer, once they have loaded
let library = null;
let repoName = null; // the connected repo
let libraryMessage = ''; // stays up until a tool opens or it is dismissed
let isAdding = false; // the next tool opened goes beside the others
let isSaving = false;
let replaceNext = false; // the name was taken, and pressing again means replace

/* ---------- opening a tool or a bin ---------- */

const printer = () => PRINTERS[setup.printer];
const usualOptions = () => ({ offset: setup.offset, lip: setup.lip, magnets: setup.magnets });

const pickedTool = () => state.tools[state.picked];
const startPosition = (access) => (access === 'ends' ? 0.2 : 0.5);

/** Pocket depth for a share of a tool's thickness, to the nearest half mm. */
const depthFor = (thickness, share) => clamp(Math.round(thickness * share * 2) / 2, ...LIMITS.depth);

/** What the plan needs to know about each tool: its outline at true size, and its choices. */
const toolsToPlan = (tools) =>
  tools.map((tool) => ({
    ...tool,
    ring: prepare(tool.trace.outline, tool.length ? tool.length / tool.trace.drawnLength : 1),
  }));

/** Opens a traced tool, or a set. It takes the place of what was open, unless you are adding. */
function openTool(record, fallbackName) {
  const opened = parseTrace(record, fallbackName);
  const before = pickedTool()?.options || TOOL_DEFAULTS;
  const added = opened.tools.map(({ place, ...tool }) => {
    const depth = tool.thickness ? depthFor(tool.thickness, TWO_THIRDS) : before.depth;
    return { ...tool, options: { ...before, ...place, depth, position: startPosition(before.access) } };
  });
  const kept = isAdding ? state.tools : [];
  if (kept.length + added.length > MAX_TOOLS) throw Error(`A bin can hold up to ${MAX_TOOLS} tools.`);
  if (kept.length) {
    const { x, y } = moveBeside(toolsToPlan(kept), toolsToPlan(added), state.options.offset);
    for (const { options } of added) Object.assign(options, { x: options.x + x, y: options.y + y });
  } else {
    state.name = opened.name;
    Object.assign(state.options, usualOptions());
  }
  state.tools = [...kept, ...added];
  state.picked = kept.length;
  Object.assign(state.options, AUTO_SIZE);
  showOpened();
}

function openBin(record) {
  Object.assign(state, parseBin(record), { picked: 0 });
  isAdding = false;
  showOpened();
}

function removeTool() {
  state.tools.splice(state.picked, 1);
  state.picked = Math.max(0, state.picked - 1);
  Object.assign(state.options, AUTO_SIZE);
  showOpened();
}

/** A bin with one tool is named after it. */
const binName = () => (state.tools.length > 1 ? state.name : pickedTool().name);

function showOpened() {
  libraryMessage = '';
  fillControls();
  update({ refit: true });
}

/** Runs something that opens a file, and shows what went wrong if it can't. */
async function tryToOpen(open) {
  try {
    await open();
  } catch (error) {
    byId('saveHelp').textContent = '';
    drawNotes([{ kind: 'bad', text: error.message }]);
  }
}

/** Opens the files that were picked. Several at once go in the same bin. */
const openFiles = (files) =>
  tryToOpen(async () => {
    const wasAdding = isAdding;
    const picked = [...files];
    byId('file').value = ''; // so the same file can be picked again
    try {
      for (const file of picked) {
        await openFile(file);
        library?.clearPicked();
        isAdding = true;
      }
    } finally {
      isAdding = wasAdding;
    }
    if (picked.length) drawControls();
  });

async function openFile(file) {
  const text = await file.text();
  const baseName = file.name.replace(/\.[^.]+$/, '');
  const isSvg = /\.svg$/i.test(file.name) || /^\s*(<\?xml|<svg)/.test(text);
  if (isSvg) return openTool(readSvg(text), baseName);
  let record;
  try {
    record = JSON.parse(text);
  } catch {
    throw Error('That file could not be read. Open the Gridfinity file or SVG from Trace Ctrl.');
  }
  openTool(record, baseName);
}

/* ---------- preview ---------- */

const view = createView(byId('canvas'), {
  onPick: pickTool,
  onMove: (index, x, y) => {
    state.picked = index;
    moveTool(x, y);
  },
});
if (!view) {
  const text = 'The 3D preview needs WebGL, which is off in this browser. The STL still works.';
  byId('canvas').replaceWith(el('p', { className: 'help', textContent: text }));
}

/* ---------- drawing the page ---------- */

function fillControls() {
  const { name, length, thickness, options } = pickedTool();
  byId('name').value = name;
  byId('binName').value = state.name;
  byId('length').value = length ?? '';
  byId('thickness').value = thickness ?? '';
  // With two grips, the slider sets how far in from each end, so it stops before they meet.
  byId('position').max = options.access === 'ends' ? 0.45 : LIMITS.position[1];
  for (const key of TOOL_SLIDERS) byId(key).value = options[key];
  byId('offset').value = state.options.offset;
  for (const key of CHECKBOXES) byId(key).checked = state.options[key];
}

function pickTool(index) {
  state.picked = index;
  fillControls();
  update();
}

/** Buttons to choose which tool a section is for. There are none while there is one tool. */
function drawToolPickers() {
  const hasSeveral = state.tools.length > 1;
  for (const picker of document.querySelectorAll('.tool-picker')) {
    const buttons = state.tools.map(({ name }, i) =>
      el('button', {
        type: 'button',
        className: 'button',
        textContent: `${i + 1} ${name}`,
        'aria-pressed': String(i === state.picked),
        onclick: () => {
          pickTool(i);
          picker.children[i].focus(); // the buttons were just drawn again
        },
      }),
    );
    picker.replaceChildren(...(hasSeveral ? buttons : []));
  }
  for (const part of document.querySelectorAll('[data-several]')) part.hidden = !hasSeveral;
  byId('remove').hidden = !hasSeveral;
  byId('add').textContent = isAdding ? 'Done adding' : 'Add another tool';
  byId('add').setAttribute('aria-pressed', String(isAdding));
  byId('dropTitle').textContent = isAdding ? 'Add a traced tool' : 'Open a traced tool';
  byId('addHelp').textContent = isAdding ? 'Now each tool you open goes beside the others.' : '';
}

function drawControls() {
  const { options, trace, length, thickness } = pickedTool();
  const { access } = options;
  drawToolPickers();
  byId('angleOut').textContent = `${mm(options.angle)}°`;
  byId('depthOut').textContent = `${mm(options.depth)} mm`;
  byId('offsetOut').textContent = `${state.options.offset.toFixed(1)} mm`;
  byId('fingerWidthOut').textContent = `${options.fingerWidth} mm`;
  byId('positionOut').textContent = `${Math.round(options.position * 100)}%`;
  byId('positionLabel').textContent =
    access === 'ends' ? 'How far in from each end' : 'Where along the tool, from the top';

  const press = (groupId, isOn) => {
    for (const choice of byId(groupId).children)
      choice.setAttribute('aria-pressed', String(isOn(choice.dataset.value)));
  };
  press('depthPick', (share) => Boolean(thickness) && depthFor(thickness, Number(share)) === options.depth);
  press('offsetPick', (offset) => Number(offset) === state.options.offset);
  for (const key of ['access', 'side', 'end']) press(key, (value) => value === options[key]);
  for (const choice of byId('depthPick').children) choice.disabled = !thickness;
  for (const field of document.querySelectorAll('[data-for]')) {
    field.hidden = !field.dataset.for.split(' ').includes(access);
  }

  for (const stepper of document.querySelectorAll('.stepper')) {
    const { unit } = stepper.dataset;
    stepper.querySelector('output').textContent = plan[unit];
    stepper.querySelector('button').disabled = plan[unit] <= LIMITS[unit][0];
  }

  byId('length').classList.toggle('needs-answer', !length);
  byId('showTool').setAttribute('aria-pressed', String(state.showTool));
  byId('lengthHelp').textContent = lengthHelp(length, trace);
  byId('layoutHelp').textContent = layoutHelp(plan, state.picked);
  byId('sizeHelp').textContent = sizeHelp(plan);
  byId('depthHelp').textContent = depthHelp(plan.tools[state.picked]);
  byId('accessHelp').textContent = ACCESS_HELP[access];
}

/** The headings say what each section is set to, so a closed one still tells you what you need. */
function drawHeadings() {
  for (const [key, { text, kind }] of Object.entries(settings(plan, printer()))) {
    byId(`${key}Setting`).textContent = text;
    byId(`${key}Setting`).className = `setting ${kind}`;
  }
}

function drawFacts() {
  const { width: toolWidth, height: toolLength } = bounds(plan.tools[state.picked].ring);
  const facts = {
    Squares: boxSize(plan),
    Footprint: `${mm(plan.width)} × ${mm(plan.length)} mm`,
    Height: `${mm(plan.fullHeight)} mm`,
    [state.tools.length > 1 ? `Tool ${state.picked + 1}` : 'Tool']: `${mm(toolWidth)} × ${mm(toolLength)} mm`,
  };
  const items = Object.entries(facts).map(([name, value]) =>
    el('div', {}, el('dt', { textContent: name }), el('dd', { textContent: value })),
  );
  byId('facts').replaceChildren(...items);
}

/** What a note's button does. The actions come from notes.js, or have their own `run`. */
function runAction({ run, lineUp: isLineUp, depths, options }) {
  if (run) return run();
  if (isLineUp) return lineUpTools();
  depths?.forEach((depth, i) => {
    state.tools[i].options.depth = depth;
  });
  setOptions(options);
}

/** Shows notes from notes.js. */
function drawNotes(notes) {
  const items = notes.map(({ kind = '', lead, text, action }) => {
    const words = el('span', {}, ...(lead ? [el('b', { textContent: lead }), ' '] : []), text);
    const note = el('div', { className: `note ${kind}` }, words);
    if (action) note.append(button(action.label, () => runAction(action)));
    return note;
  });
  byId('notes').replaceChildren(...items);
}

function currentNotes() {
  const dismiss = () => {
    libraryMessage = '';
    update();
  };
  const message = { kind: 'bad', text: libraryMessage, action: { label: 'Dismiss', run: dismiss } };
  return [...(libraryMessage ? [message] : []), ...planNotes(plan, printer())];
}

function setStatus(kind, text) {
  byId('status').className = `led on-${kind}`;
  byId('status').lastElementChild.textContent = text;
}

/* ---------- after every change ---------- */

/** Changes the bin's options and the picked tool's. */
function setOptions(changes) {
  for (const [key, value] of Object.entries(changes)) {
    const owner = key in TOOL_DEFAULTS ? pickedTool() : state;
    owner.options[key] = value;
  }
  fillControls();
  update();
}

function moveTool(x, y) {
  const { options } = pickedTool();
  setOptions({ x: options.x + x, y: options.y + y });
}

function lineUpTools() {
  const places = lineUp(plan.tools, plan.options.offset);
  state.tools.forEach(({ options }, i) => Object.assign(options, places[i]));
  setOptions(AUTO_SIZE);
}

/** Copies some of the picked tool's options to the others. */
function useForAll(keys) {
  const { options } = pickedTool();
  for (const tool of state.tools) for (const key of keys) tool.options[key] = options[key];
  update();
}

const saveState = () => write(STATE_KEY, state);

function update({ refit = false } = {}) {
  if (!state.tools.length) return;
  const before = plan;
  plan = makePlan(toolsToPlan(state.tools), state.options);

  drawControls();
  drawHeadings();
  drawNotes(currentNotes());
  drawFacts();
  byId('saveBambu').disabled = true;
  byId('save').disabled = true;
  byId('keep').disabled = true;
  byId('saveHelp').textContent = '';
  byId('keepHelp').textContent = '';
  replaceNext = false;
  saveState();

  const footprintChanged = before?.unitsWide !== plan.unitsWide || before?.unitsLong !== plan.unitsLong;
  queueBuild(refit || footprintChanged);
}

let buildTimer = 0;
let refitNext = false;

/** Waits for a short pause, so dragging a slider doesn't build a solid for every step. */
function queueBuild(refit) {
  if (!manifold) return;
  mesh = null;
  refitNext ||= refit;
  clearTimeout(buildTimer);
  setStatus('busy', 'Shaping');
  buildTimer = setTimeout(build, 60);
}

function build() {
  try {
    mesh = buildBin(manifold, plan);
  } catch (error) {
    setStatus('fault', 'Problem');
    drawNotes([
      { kind: 'bad', text: error.message || 'That shape could not be made. Try a different offset or size.' },
    ]);
    return;
  }
  view?.show(mesh, plan, { picked: state.picked, refit: refitNext });
  refitNext = false;
  setStatus('ok', 'Ready');

  const isMeasured = state.tools.every(({ length }) => length);
  const isPrintable = Boolean(plan.fits && plan.depthFits && !plan.overlaps && isMeasured && mesh.pieces === 1);
  const { name: printerName, isUntried } = printer();
  const fitsPrinter = Boolean(placeOnPlate(printer(), plan.width, plan.length));
  byId('saveBambu').disabled = !isPrintable || !fitsPrinter;
  byId('save').disabled = !isPrintable;
  byId('keep').disabled = !isPrintable || isSaving;
  let help = `The Bambu Studio file is set up for the ${printerName} with a 0.4 mm nozzle and PLA Basic. No supports needed.`;
  if (isUntried)
    help += ` We have not tried a full ${printerName} file yet, so check it in Bambu Studio before you print.`;
  if (!isMeasured) help = 'Type the measured length first.';
  else if (plan.overlaps) help = 'Move the tools apart first.';
  else if (!isPrintable) help = 'Fix the size first.';
  else if (!fitsPrinter)
    help = `Too big for the ${printerName}, so there is no Bambu Studio file. The STL still works for a bigger printer.`;
  byId('saveHelp').textContent = help;
}

/* ---------- saving ---------- */

/** Saves the bin to print. */
async function download(extension, makeFile, message) {
  if (!mesh) return;
  const size = [plan.unitsWide, plan.unitsLong, plan.unitsHigh].join('x');
  try {
    await saveFile(`${slug(binName())}-gridfinity-${size}.${extension}`, makeFile());
    byId('saveHelp').textContent = message;
  } catch (error) {
    byId('saveHelp').textContent = error.message;
  }
}

const downloadStl = () => download('stl', () => new Blob([toStl(mesh, binName())]), 'Saved. Open it in your slicer.');

function downloadBambu() {
  const makeFile = () => {
    if (!bambuSettings) throw Error('The Bambu Studio settings did not load. Reload the page, or use the STL.');
    return toBambuProject(mesh, placeOnPlate(printer(), plan.width, plan.length), binName(), bambuSettings);
  };
  return download(
    '3mf',
    makeFile,
    'Saved. Open it in Bambu Studio. To use another filament or nozzle, change it there.',
  );
}

async function keepBin() {
  if (!mesh || !library || isSaving) return;
  const record = binRecord({ ...state, name: binName() }, plan);
  const replace = replaceNext;
  const say = (text) => {
    byId('keepHelp').textContent = text;
  };
  isSaving = true;
  replaceNext = false;
  byId('keep').disabled = true;
  say('Saving.');
  const result = await library
    .saveBin(record, { replace })
    .catch(() => ({ error: 'The bin could not be saved. Try again.' }));
  isSaving = false;
  byId('keep').disabled = false;

  if (result.nameTaken) {
    replaceNext = true;
    say(`There is already a saved bin called ${record.name}. Press again to replace it, or change the name above.`);
  } else {
    say(result.error || 'Saved. Open Grid Ctrl on your computer and pick it under Bins to print it.');
  }
}

/* ---------- controls ---------- */

/** Setup's own controls, and the line in its heading that says what is chosen. */
function drawSetup() {
  byId('printer').value = setup.printer;
  byId('printerHelp').textContent =
    `Prints up to ${describeArea(printer())}. The size warnings and the Bambu Studio file are for this printer.`;
  byId('usualOffset').value = setup.offset;
  byId('usualOffsetOut').textContent = `${setup.offset.toFixed(1)} mm`;
  byId('usualLip').checked = setup.lip;
  byId('usualMagnets').checked = setup.magnets;
  byId('setupSetting').textContent = [printer().name, repoName?.split('/').pop()].filter(Boolean).join(', ');
}

function readSetup() {
  const saved = getSetup();
  if (Object.hasOwn(PRINTERS, saved?.printer)) setup.printer = saved.printer;
  if (typeof saved?.offset === 'number') setup.offset = clamp(saved.offset, ...LIMITS.offset);
  for (const key of CHECKBOXES) if (typeof saved?.[key] === 'boolean') setup[key] = saved[key];
  // Setup is open on a first visit, and the tool from then on.
  byId(saved ? 'toolSection' : 'setup').open = true;
  saveSetup(setup);
}

function connectSetup() {
  const choices = Object.entries(PRINTERS).map(([id, { name }]) => el('option', { value: id, textContent: name }));
  byId('printer').replaceChildren(...choices);
  byId('printer').onchange = (event) => {
    setup.printer = event.target.value;
    saveSetup(setup);
    drawSetup();
    loadBambuSettings();
    update();
  };
  for (const [key, id] of Object.entries(USUAL)) {
    byId(id).oninput = ({ target }) => {
      setup[key] = target.type === 'checkbox' ? target.checked : Number(target.value);
      saveSetup(setup);
      drawSetup();
      setOptions({ [key]: setup[key] });
    };
  }
}

function connectControls() {
  byId('file').onchange = (event) => openFiles(event.target.files);
  const drop = byId('drop');
  for (const type of ['dragover', 'dragleave', 'drop']) {
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      drop.classList.toggle('over', type === 'dragover');
      if (type === 'drop') openFiles(event.dataTransfer.files);
    });
  }

  const rename = (owner, name) => {
    owner.name = name;
    replaceNext = false;
    byId('keepHelp').textContent = '';
    saveState();
  };
  byId('name').oninput = (event) => {
    rename(pickedTool(), event.target.value);
    plan.tools[state.picked].name = event.target.value;
    drawHeadings();
    drawToolPickers();
  };
  byId('binName').oninput = (event) => rename(state, event.target.value);
  byId('length').oninput = (event) => {
    const length = positiveNumber(event.target.value);
    pickedTool().length = length >= 10 && length <= 600 ? length : null;
    update({ refit: true });
  };
  byId('thickness').oninput = (event) => {
    const tool = pickedTool();
    const isFirst = !tool.thickness;
    const thickness = positiveNumber(event.target.value);
    tool.thickness = thickness <= 120 ? thickness : null;
    if (isFirst && tool.thickness) {
      tool.options.depth = depthFor(thickness, TWO_THIRDS);
      byId('depth').value = tool.options.depth;
    }
    update();
  };

  for (const key of [...TOOL_SLIDERS, 'offset']) {
    byId(key).oninput = (event) => {
      const { options } = key in TOOL_DEFAULTS ? pickedTool() : state;
      options[key] = Number(event.target.value);
      update();
    };
  }
  for (const key of CHECKBOXES) byId(key).onchange = (event) => setOptions({ [key]: event.target.checked });
  for (const stepper of document.querySelectorAll('.stepper')) {
    const { unit } = stepper.dataset;
    const [less, more] = stepper.querySelectorAll('button');
    less.onclick = () => setOptions({ [unit]: clamp(plan[unit] - 1, ...LIMITS[unit]) });
    more.onclick = () => setOptions({ [unit]: clamp(plan[unit] + 1, ...LIMITS[unit]) });
  }

  // Opening a section closes the one before it, which can move the new one off the screen.
  // Its heading comes last, as a section taller than the screen can't all be in view.
  for (const section of document.querySelectorAll('details.settings')) {
    const heading = section.firstElementChild;
    heading.addEventListener('click', () =>
      requestAnimationFrame(() => [section, heading].forEach((part) => part.scrollIntoView({ block: 'nearest' }))),
    );
  }

  const onPick = (groupId, pick) =>
    byId(groupId).addEventListener('click', (event) => {
      const choice = event.target.closest('button');
      if (choice && !choice.disabled) pick(choice.dataset.value);
    });
  onPick('depthPick', (share) => setOptions({ depth: depthFor(pickedTool().thickness, Number(share)) }));
  onPick('nudge', (step) => moveTool(...step.split(' ').map(Number)));
  onPick('offsetPick', (offset) => setOptions({ offset: Number(offset) }));
  onPick('access', (access) => setOptions({ access, position: startPosition(access) }));
  onPick('side', (side) => setOptions({ side }));
  onPick('end', (end) => setOptions({ end }));
  onPick('views', (name) => view?.look(name));

  byId('add').onclick = () => {
    isAdding = !isAdding;
    drawToolPickers();
  };
  byId('remove').onclick = removeTool;
  byId('lineUp').onclick = lineUpTools;
  byId('depthForAll').onclick = () => useForAll(['depth']);
  byId('accessForAll').onclick = () => useForAll(ACCESS_CHOICES);
  byId('showTool').onclick = () => {
    state.showTool = !state.showTool;
    view?.setToolsVisible(state.showTool);
    byId('showTool').setAttribute('aria-pressed', String(state.showTool));
    saveState();
  };
  byId('saveBambu').onclick = downloadBambu;
  byId('save').onclick = downloadStl;
  byId('keep').onclick = keepBin;
}

/* ---------- start ---------- */

/** Picks up where you left off, or starts with the practice outline. */
async function openLastTool() {
  const saved = read(STATE_KEY);
  try {
    if (saved) {
      const { picked } = saved;
      openBin(saved);
      if (state.tools[picked]) pickTool(picked);
      state.showTool = saved.showTool !== false;
    }
  } catch {
    // left over from an older version or damaged
  }
  if (!state.tools.length) openTool(await (await fetch('practice.json')).json());
  view?.setToolsVisible(state.showTool);
  byId('showTool').setAttribute('aria-pressed', String(state.showTool));
}

async function loadBambuSettings() {
  const id = setup.printer;
  const load = async (file) => (await fetch(file)).json();
  bambuSettings = null;
  try {
    const [base, difference] = await Promise.all([
      load('bambu-settings.json'),
      id === DEFAULT_PRINTER ? {} : load(`printers/${id}.json`),
    ]);
    if (id === setup.printer) bambuSettings = settingsFor(base, difference);
  } catch {
    // the button says so when it is pressed
  }
}

async function start() {
  readSetup();
  connectSetup();
  drawSetup();
  connectControls();
  loadBambuSettings();
  await openLastTool();
  const places = { repoPlace: byId('repoPlace'), listPlace: byId('library') };
  library = createLibrary(places, {
    onTool: (record, id) => tryToOpen(() => openTool(record, id)),
    onBin: (record) => tryToOpen(() => openBin(record)),
    onRepo: (name) => {
      repoName = name;
      drawSetup();
    },
    onMessage: (text) => {
      libraryMessage = text;
      update();
    },
  });
  try {
    manifold = await loadManifold({ locateFile: (file) => new URL(`vendor/${file}`, import.meta.url).href });
    manifold.setup();
  } catch {
    setStatus('fault', 'Problem');
    drawNotes([{ kind: 'bad', text: 'The shape engine did not load. Reload the page.' }]);
    return;
  }
  update({ refit: true });
}

start();
