// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
// The page in a real browser, from opening a tool to saving a bin.
// Needs `npm install` and `npx playwright install chromium` once.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { rectangle, setRecord, traceRecord } from '../helpers.mjs';
import { REPO, TOKEN, fakeGitHub, startBrowser, startSite } from './helpers.mjs';

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const COMPUTER = { viewport: { width: 1280, height: 900 } };
const TRACE_CTRL_CONNECTION = { 'tracectrl.conn': { repo: REPO, token: TOKEN } };

const wrench = traceRecord({ name: 'Wrench <i>10', length: 120.02, home: 'Drawer 2' });
const savedTools = {
  'traces/wrench/trace.json': wrench,
  'traces/broken/trace.json': '{not json',
  ...Object.fromEntries(
    [1, 2, 3, 4, 5, 6].map((n) => [
      `traces/driver-${n}/trace.json`,
      traceRecord({ name: `Driver ${n}`, thickness: 10.5 }),
    ]),
  ),
};

let site;
let browser;
before(async () => {
  [site, browser] = await Promise.all([startSite(), startBrowser()]);
});
after(async () => {
  await browser?.close();
  site?.stop();
});

/** Opens a page. `storage` is what earlier visits left there, or null on a first visit. */
async function openPage(t, { github = fakeGitHub(savedTools), storage = {}, link = '', ...device } = {}) {
  const context = await browser.newContext({ ...COMPUTER, serviceWorkers: 'block', ...device });
  await context.route('https://api.github.com/**', github.handle);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, []);
  });
  if (storage) {
    await page.goto(site.otherPage);
    await page.evaluate(
      (items) => {
        for (const [key, value] of Object.entries(items)) localStorage.setItem(key, JSON.stringify(value));
      },
      { 'gridctrl.setup': {}, ...storage },
    );
  }
  await page.goto(site.url + link);
  await waitForBin(page);
  return page;
}

const waitForText = (page, selector, text) =>
  page.waitForFunction(
    ([where, wanted]) => document.querySelector(where)?.textContent.includes(wanted),
    [selector, text],
    { timeout: 15000 },
  );
const waitForBin = (page) => waitForText(page, '#status', 'Ready');
const waitForTool = (page, name) =>
  page.waitForFunction((start) => document.getElementById('name').value.startsWith(start), name);
const tool = (page, name) => page.locator('.saved-list:not(.bins) button', { hasText: name });

const openSection = (page, title) => page.locator('summary.band', { hasText: title }).click();

async function connect(page, repo = REPO, token = TOKEN) {
  await page.fill('#repo', repo);
  await page.fill('#token', token);
  await page.click('.connect [type=submit]');
}

test('a link to a saved tool asks for the repo, then opens the tool', async (t) => {
  const page = await openPage(t, { link: '#wrench' });
  await waitForText(page, '#notes', 'Connect your repo');

  await connect(page, 'tools');
  await waitForText(page, '.err', 'owner/name');
  await connect(page, REPO, 'wrong');
  await waitForText(page, '.err', 'refused');
  await connect(page);
  await waitForTool(page, 'Wrench');
  assert.equal(await page.inputValue('#name'), wrench.name, 'markup in a name stays text');
  assert.equal(await page.inputValue('#length'), '120.02');
  assert.ok(!page.url().includes('#'));
});

test('the list shows what can be opened, and can be searched', async (t) => {
  const page = await openPage(t, { storage: TRACE_CTRL_CONNECTION });
  await waitForText(page, '.saved-list', "Can't be read");
  await page.waitForFunction(() => !document.querySelector('.saved-list').textContent.includes('Reading'));
  await page.fill('[type=search]', 'driver 3');
  assert.equal(await page.locator('.saved-list button').count(), 1);
  await tool(page, 'Driver 3').click();
  await waitForBin(page);
  assert.equal(await page.inputValue('#name'), 'Driver 3');
  assert.equal(await page.inputValue('#thickness'), '10.5');
});

test('a tool from elsewhere clears the highlight in the saved list', async (t) => {
  const page = await openPage(t, { storage: TRACE_CTRL_CONNECTION, link: '#driver-1' });
  const highlighted = page.locator('.saved-list [aria-pressed=true]');
  await waitForTool(page, 'Driver 1');
  await waitForBin(page);
  assert.equal(await highlighted.count(), 1);
  const file = { mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(wrench)) };
  await page.setInputFiles('#file', { name: 'a.json', ...file });
  await waitForTool(page, wrench.name);
  assert.equal(await highlighted.count(), 0);

  await tool(page, 'Driver 1').click();
  await waitForTool(page, 'Driver 1');
  assert.equal(await highlighted.count(), 1);
  await page.evaluate((record) => {
    localStorage.setItem('gridctrl.inbox', JSON.stringify(record));
    location.hash = 'inbox';
  }, setRecord());
  await page.waitForFunction(() => !document.querySelector('.saved-list [aria-pressed=true]'));
});

test('one press makes a whole set stackable', async (t) => {
  const page = await openPage(t);
  const { tools, ...rest } = setRecord();
  const thick = { ...rest, tools: tools.map((one, i) => ({ ...one, thickness: 20 + 5 * i })) };
  await page.setInputFiles('#file', {
    name: 'set.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(thick)),
  });
  await waitForText(page, '.note.warning', 'ATTENTION: Another bin');
  await page.click('.note.warning button');
  await waitForBin(page);
  assert.equal(await page.locator('.note.warning').count(), 0);
  assert.ok(await page.isEnabled('#saveBambu'));
});

test('downloads a Bambu Studio project', async (t) => {
  const page = await openPage(t, { storage: TRACE_CTRL_CONNECTION, link: '#driver-1' });
  await waitForTool(page, 'Driver 1');
  await waitForBin(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#saveBambu')]);
  assert.match(download.suggestedFilename(), /^driver-1-gridfinity-\dx\dx\d\.3mf$/);
  const file = fs.readFileSync(await download.path());
  assert.equal(file.toString('latin1', 0, 2), 'PK');
  assert.ok(file.includes('<metadata name="Title">Driver 1</metadata>'));
  assert.ok(file.includes('"printer_model": "Bambu Lab X1 Carbon"'));
  await waitForText(page, '#saveHelp', 'Open it in Bambu Studio');
});

test('downloads an STL, and remembers the tool', async (t) => {
  const page = await openPage(t, { storage: TRACE_CTRL_CONNECTION, link: '#driver-1' });
  await waitForTool(page, 'Driver 1');
  await waitForBin(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  assert.match(download.suggestedFilename(), /^driver-1-gridfinity-\dx\dx\d\.stl$/);
  assert.ok(fs.statSync(await download.path()).size > 9000);

  await page.reload();
  await waitForBin(page);
  assert.equal(await page.inputValue('#name'), 'Driver 1');
});

test('the practice outline can only be printed once it is measured', async (t) => {
  const page = await openPage(t);
  assert.ok(await page.isDisabled('#save'));
  assert.ok(await page.isDisabled('#saveBambu'));
  await page.fill('#length', '190');
  await waitForBin(page);
  assert.ok(await page.isEnabled('#save'));
});

test('opens an SVG at its real size', async (t) => {
  const page = await openPage(t);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="4cm" height="10cm" viewBox="0 0 80 200">
    <title>Bracket</title><path d="M0 0H80V200H0Z M10 10H20V20H10Z"/></svg>`;
  await page.setInputFiles('#file', { name: 'bracket.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await waitForTool(page, 'Bracket');
  await waitForBin(page);
  assert.ok(Math.abs(Number(await page.inputValue('#length')) - 100) < 0.5);
  assert.ok(await page.isEnabled('#save'));
});

const pickedName = (page) => page.inputValue('#name');
const jsonFile = (name, record) => ({
  name,
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(record)),
});

test('a set from one photo opens in one bin, and comes back after saving', async (t) => {
  const github = fakeGitHub({ 'traces/set/trace.json': setRecord() });
  const page = await openPage(t, { ...PHONE, github, storage: TRACE_CTRL_CONNECTION, link: '#set' });
  await waitForTool(page, 'Small');
  await waitForBin(page);
  assert.equal(await page.textContent('#toolSetting'), '3 tools');
  assert.ok(await page.isEnabled('#save'));
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= 390);

  // Each tool has its own depth, until one is used for all.
  await openSection(page, 'Depth');
  assert.equal(await page.textContent('#depthSetting'), '8 to 12 mm');
  await page.locator('[open] .tool-picker button', { hasText: 'Medium' }).click();
  assert.equal(await page.inputValue('#depth'), '12');
  await page.click('#depthForAll');
  assert.equal(await page.textContent('#depthSetting'), '12 mm');

  await openSection(page, 'Layout');
  await page.locator('[open] .tool-picker button', { hasText: 'Large' }).click();
  assert.equal(await page.textContent('#angleOut'), '-5°');
  await page.click('#lineUp');
  assert.equal(await page.textContent('#angleOut'), '0°');
  assert.equal(await page.textContent('#layoutSetting'), '12 mm apart');
  await waitForBin(page);

  await page.fill('#binName', 'My drivers');
  await page.click('#keep');
  await waitForText(page, '#keepHelp', 'Saved.');
  assert.deepEqual(github.saves(), ['bins/my-drivers.json']);
  const facts = await page.textContent('#facts');
  const computer = await openPage(t, { github, storage: TRACE_CTRL_CONNECTION });
  await computer.click('.bins button:not(:disabled)');
  await waitForText(computer, '#toolSetting', '3 tools');
  await waitForBin(computer);
  assert.equal(await computer.inputValue('#binName'), 'My drivers');
  await computer.locator('[open] .tool-picker button', { hasText: 'Large' }).click();
  assert.equal(await computer.textContent('#facts'), facts);
  const [download] = await Promise.all([computer.waitForEvent('download'), computer.click('#save')]);
  assert.match(download.suggestedFilename(), /^my-drivers-gridfinity-/);
});

test('adds tools one at a time, and removes them', async (t) => {
  const page = await openPage(t, { storage: TRACE_CTRL_CONNECTION, link: '#driver-1' });
  await waitForTool(page, 'Driver 1');
  assert.ok(await page.isHidden('#remove'));
  await page.click('#add');
  await tool(page, 'Driver 2').click();
  await tool(page, 'Driver 3').click();
  await page.click('#add');
  await waitForText(page, '#toolSetting', '3 tools');
  assert.equal(await page.textContent('#layoutSetting'), '12 mm apart');
  assert.equal(await pickedName(page), 'Driver 3');
  await page.click('#remove');
  assert.equal(await pickedName(page), 'Driver 2');
  await waitForText(page, '#toolSetting', '2 tools');

  await tool(page, 'Driver 4').click(); // no longer adding, so this one takes their place
  await waitForText(page, '#toolSetting', 'Driver 4');
  assert.equal(await page.locator('.tool-picker button').count(), 0);

  await page.setInputFiles('#file', [jsonFile('a.json', wrench), jsonFile('b.json', traceRecord({ name: 'Second' }))]);
  await waitForText(page, '#toolSetting', '2 tools');
});

test('tools can be picked and dragged in the preview, and may not overlap', async (t) => {
  const page = await openPage(t, { storage: { 'gridctrl.inbox': setRecord() }, link: '#inbox' });
  await waitForTool(page, 'Small');
  await waitForBin(page);
  await page.click('#views [data-value=top]');
  const { x, y, width, height } = await page.locator('#canvas').boundingBox();
  const middle = [x + width / 2, y + height / 2];
  await page.mouse.click(...middle);
  await waitForTool(page, 'Medium');
  await waitForBin(page);

  await page.click('#views [data-value=top]');
  await page.mouse.move(...middle);
  await page.mouse.down();
  await page.mouse.move(middle[0] + 60, middle[1], { steps: 4 });
  await page.mouse.up();
  await waitForText(page, '#notes', 'on top of each other');
  await waitForBin(page);
  assert.equal(await page.textContent('#layoutSetting'), 'Overlapping');
  assert.ok(await page.isDisabled('#save'));
  await page.locator('#notes button', { hasText: 'Line them up' }).click();
  await waitForBin(page);
  assert.ok(await page.isEnabled('#save'));

  await openSection(page, 'Layout');
  await page.click('#nudge [data-value="1 0"]');
  assert.equal(await page.textContent('#layoutSetting'), '11 mm apart');
});

test('explains a file it cannot open', async (t) => {
  const page = await openPage(t);
  await page.setInputFiles('#file', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await waitForText(page, '#notes', 'could not be read');
});

test('shares one connection with Trace Ctrl, in every open tab', async (t) => {
  const page = await openPage(t);
  const other = await page.context().newPage(); // Trace Ctrl, on the same address
  await other.goto(site.otherPage);
  const setConnection = (value) =>
    other.evaluate((next) => {
      if (next) localStorage.setItem('tracectrl.conn', JSON.stringify(next));
      else localStorage.removeItem('tracectrl.conn');
    }, value);
  const readShared = () => other.evaluate(() => JSON.parse(localStorage.getItem('tracectrl.conn')));

  await setConnection({ repo: REPO, token: TOKEN });
  await waitForText(page, '#library', 'Saved tools');
  assert.equal(await page.textContent('#setupSetting'), 'X1 Carbon, tools');
  await setConnection(null);
  await waitForText(page, '#library', 'Connect my repo');

  await openSection(page, 'Setup');
  await page.click('#repoPlace button');
  await connect(page);
  await waitForText(page, '#repoPlace', REPO);
  assert.deepEqual(await readShared(), { repo: REPO, token: TOKEN });
  assert.ok(!(await page.content()).includes(TOKEN), 'the token is never on the page');
  await page.click('text=Disconnect');
  assert.equal(await readShared(), null);
});

const bigTool = traceRecord({ outline: rectangle(20, 300), length: 300, thickness: 8 });

test('Setup is open on a first visit, and remembered', async (t) => {
  const page = await openPage(t, { ...PHONE, storage: null });
  const openSections = () => page.locator('details[open] > summary h2').allTextContents();
  assert.deepEqual(await openSections(), ['Setup']);
  await page.selectOption('#printer', 'h2d');
  await page.locator('#usualOffset').fill('0.3');
  await page.uncheck('#usualLip');
  await waitForBin(page);
  assert.equal(await page.textContent('#offsetSetting'), '0.3 mm');
  assert.equal(await page.textContent('#setupSetting'), 'H2D');

  await page.reload();
  await waitForBin(page);
  assert.deepEqual(await openSections(), ['Tool']);
  assert.equal(await page.textContent('#setupSetting'), 'H2D');

  // The next tool starts with the usual choices, whatever the last one ended with.
  await openSection(page, 'Offset');
  await page.click('#offsetPick [data-value="1"]');
  await page.setInputFiles('#file', jsonFile('wrench.json', wrench));
  await waitForTool(page, 'Wrench');
  assert.equal(await page.textContent('#offsetSetting'), '0.3 mm');
  assert.equal(await page.isChecked('#lip'), false);
});

test('a bin too big for the printer has an STL but no Bambu Studio file, until the printer fits', async (t) => {
  const page = await openPage(t, { storage: { 'gridctrl.inbox': bigTool }, link: '#inbox' });
  await waitForTool(page, 'Wrench');
  await waitForBin(page);
  await waitForText(page, '.note.warning', 'too big for the X1 Carbon');
  assert.ok(await page.isDisabled('#saveBambu'));
  assert.ok(await page.isEnabled('#save'));

  await openSection(page, 'Setup');
  await page.selectOption('#printer', 'h2s');
  await waitForBin(page);
  assert.ok(!(await page.textContent('#notes')).includes('too big'));
  assert.ok(await page.isEnabled('#saveBambu'));
  await page.waitForLoadState('networkidle');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#saveBambu')]);
  const file = fs.readFileSync(await download.path(), 'utf8');
  assert.ok(file.includes('"printer_settings_id": "Bambu Lab H2S 0.4 nozzle"'));
});

test('a link to a tool that is not there says so until dismissed', async (t) => {
  const page = await openPage(t, { storage: TRACE_CTRL_CONNECTION, link: '#nope' });
  await waitForText(page, '#notes', 'no saved tool called nope');
  await waitForBin(page);
  await page.click('text=Dismiss');
  assert.ok(!(await page.textContent('#notes')).includes('nope'));
});

test('two links in a row: the last one wins', async (t) => {
  const page = await openPage(t, { storage: TRACE_CTRL_CONNECTION });
  await page.evaluate(async () => {
    location.hash = 'nope';
    await new Promise((resolve) => setTimeout(resolve));
    location.hash = 'wrench';
  });
  await waitForTool(page, 'Wrench');
  assert.ok(!(await page.textContent('#notes')).includes('nope'));
});

test('takes an unsaved tool from Trace Ctrl once', async (t) => {
  const page = await openPage(t, { ...PHONE, storage: { 'gridctrl.inbox': wrench }, link: '#inbox' });
  await waitForTool(page, 'Wrench');
  assert.equal(await page.evaluate(() => localStorage.getItem('gridctrl.inbox')), null);
  await page.evaluate(() => {
    location.hash = 'inbox';
  });
  await waitForText(page, '#notes', 'did not pass a tool over');
});

test('fits a phone', async (t) => {
  const page = await openPage(t, PHONE);
  const pageWidth = () => page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok((await pageWidth()) <= 390);
  await page.goto(`${site.url}guide.html`);
  assert.ok((await pageWidth()) <= 390);
});

test('saves a bin on a phone and opens it on a computer', async (t) => {
  const github = fakeGitHub(savedTools);
  const isAbove = (page, first, second) =>
    page.evaluate(
      (ids) => {
        const [a, b] = ids.map((id) => document.getElementById(id).getBoundingClientRect().top);
        return a < b;
      },
      [first, second],
    );

  const phone = await openPage(t, { ...PHONE, github, storage: { 'gridctrl.inbox': wrench }, link: '#inbox' });
  assert.ok(await isAbove(phone, 'keep', 'save'), 'on a phone, saving the bin comes first');
  await phone.fill('#name', 'Shelf wrench é');
  await openSection(phone, 'Finger access');
  await phone.click('#access [data-value=ends]');
  await waitForBin(phone);
  await phone.click('#keep');
  await connect(phone); // the save waits for this, then goes on
  await waitForText(phone, '#keepHelp', 'Saved.');
  assert.deepEqual(github.saves(), ['bins/shelf-wrench-e.json']);
  const facts = await phone.textContent('#facts');

  const computer = await openPage(t, { github, storage: TRACE_CTRL_CONNECTION });
  assert.ok(await isAbove(computer, 'save', 'keep'), 'on a computer, the file to print comes first');
  await computer.click('.bins button:not(:disabled)');
  await waitForBin(computer);
  assert.equal(await computer.inputValue('#name'), 'Shelf wrench é');
  assert.equal(await computer.textContent('#facts'), facts);
  assert.equal(await computer.getAttribute('#access [data-value=ends]', 'aria-pressed'), 'true');

  // Another bin with the same name has to be confirmed.
  await tool(computer, 'Driver 1').click();
  await waitForBin(computer);
  await computer.fill('#name', 'Shelf wrench é');
  await computer.click('#keep');
  await waitForText(computer, '#keepHelp', 'already a saved bin');
  assert.equal(github.saves().length, 1);
  await computer.click('#keep');
  await waitForText(computer, '#keepHelp', 'Saved.');

  // The phone still has the older copy, so it can't overwrite the newer one.
  await phone.click('#keep');
  await waitForText(phone, '#keepHelp', 'Press Refresh');

  assert.ok(github.saves().every((name) => name.startsWith('bins/')));
  assert.ok(github.calls.every(({ url }) => !url.includes(TOKEN)));
});

test('works offline after the first visit', async (t) => {
  const page = await openPage(t, { serviceWorkers: 'allow' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.context().setOffline(true);
  await page.reload();
  await waitForBin(page);
});

test('a tool too long for its box offers one that fits', async (t) => {
  const page = await openPage(t, {
    storage: { 'gridctrl.inbox': traceRecord({ outline: rectangle(20, 200), length: 200 }) },
    link: '#inbox',
  });
  await openSection(page, 'Box size');
  await page.click('[data-unit=unitsLong] button:first-child');
  await waitForText(page, '#notes', 'too long');
  assert.ok(await page.isDisabled('#save'));
  await page.click('#notes button');
  await waitForBin(page);
  assert.ok(await page.isEnabled('#save'));
});

test('one section is open at a time, and lands below the preview on a phone', async (t) => {
  const page = await openPage(t, PHONE);
  for (const title of ['Finger access', 'Setup', 'Tool', 'Offset']) {
    await openSection(page, title);
    await page.waitForTimeout(100); // the scroll happens on the next frame
    assert.deepEqual(await page.locator('details[open] > summary h2').allTextContents(), [title]);
    const [heading, preview] = await Promise.all([
      page.locator('details[open] > summary').boundingBox(),
      page.locator('.stage').boundingBox(),
    ]);
    assert.ok(heading.y >= preview.y + preview.height, `${title} is hidden behind the preview`);
    assert.ok(heading.y < PHONE.viewport.height, `${title} is off the screen`);
  }
});
