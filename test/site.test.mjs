// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
// Checks on the files themselves, for slips that are easy to make and hard to see.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readSite, site } from './helpers.mjs';

const version = /x\d+\.\d+\.\d+/;
const offlineFiles = [...readSite('sw.js').matchAll(/^ {2}'(.+)',$/gm)].map((match) => match[1]);

test('the version is the same everywhere', () => {
  const changelog = fs.readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  const [current] = version.exec(changelog);
  assert.equal(version.exec(readSite('sw.js'))[0], current);
  for (const page of ['index.html', 'guide.html']) {
    const found = readSite(page).match(new RegExp(version, 'g'));
    assert.ok(found.length > 0);
    assert.ok(found.every((text) => text === current));
  }
});

test('everything the page needs is kept for offline use, and exists', () => {
  for (const file of offlineFiles) assert.ok(fs.existsSync(new URL(file, site)), file);
  const scripts = fs.readdirSync(site).filter((name) => /\.(js|css|html)$/.test(name) && name !== 'sw.js');
  for (const name of scripts) assert.ok(offlineFiles.includes(name), `${name} is missing from sw.js`);
  for (const name of fs.readdirSync(new URL('printers/', site)))
    assert.ok(offlineFiles.includes(`printers/${name}`), name);
  for (const [, name] of readSite('app.js').matchAll(/fetch\('(.+?)'\)/g)) assert.ok(offlineFiles.includes(name), name);
});

test('the page has every element the script looks for', () => {
  const page = readSite('index.html');
  const ids = [...readSite('app.js').matchAll(/byId\('(\w+)'\)/g)].map((match) => match[1]);
  for (const id of ids) assert.ok(page.includes(`id="${id}"`), id);
});
