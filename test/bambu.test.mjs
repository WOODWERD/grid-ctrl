// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
// The Bambu Studio file: what is in it and the zip around it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectFiles, toBambuProject } from '../site/bambu.js';
import { crc32 } from '../site/zip.js';
import { readSite } from './helpers.mjs';

const settings = JSON.parse(readSite('bambu-settings.json'));
const MESH = {
  vertices: new Float32Array([0, 0, 0, 10.1, 0, 0, 0, 20.3, 0, 0, 0, 1 / 3]),
  triangles: new Uint32Array([0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3]),
};
const PLACE = { x: 128, y: 130, angle: 0 };

test('the mesh goes in exactly as it is', () => {
  const text = projectFiles(MESH, PLACE, 'Test', settings)['3D/Objects/object_1.model'];
  const read = (pattern) => [...text.matchAll(pattern)].flatMap((match) => match.slice(1).map(Number));
  assert.deepEqual(new Float32Array(read(/<vertex x="(.+?)" y="(.+?)" z="(.+?)"/g)), MESH.vertices);
  assert.deepEqual(new Uint32Array(read(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)), MESH.triangles);
});

test('any name is safe in the file', () => {
  const files = projectFiles(MESH, PLACE, 'Pliers <7"> & \u0007cutters é', settings);
  const safe = 'Pliers &lt;7&quot;&gt; &amp; cutters é';
  assert.ok(files['3D/3dmodel.model'].includes(`<metadata name="Title">${safe}</metadata>`));
  assert.equal(files['Metadata/model_settings.config'].split(`value="${safe}"`).length - 1, 2);
});

test('the settings are complete, and the file says which version they are from', () => {
  const files = projectFiles(MESH, PLACE, 'Test', settings);
  assert.deepEqual(JSON.parse(files['Metadata/project_settings.config']), settings);
  assert.ok(files['3D/3dmodel.model'].includes(`>BambuStudio-${settings.version}<`));
  assert.ok(Object.keys(settings).length > 600);
  assert.equal(settings.printer_settings_id, 'Bambu Lab X1 Carbon 0.4 nozzle');
  assert.equal(settings.brim_type, 'no_brim');
});

test('the bin goes where it was placed', () => {
  const transform = (place) =>
    /<item .*transform="(.+?)"/.exec(projectFiles(MESH, place, 'Test', settings)['3D/3dmodel.model'])[1];
  assert.equal(transform(PLACE), '1 0 0 0 1 0 0 0 1 128 130 0');
  assert.equal(transform({ x: 90, y: 91.5, angle: 90 }), '0 1 0 -1 0 0 0 0 1 90 91.5 0');
});

test('the zip holds every file, with the right checksums', async () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926); // the standard check value
  const files = projectFiles(MESH, PLACE, 'Test é', settings);
  const zip = new DataView(await toBambuProject(MESH, PLACE, 'Test é', settings).arrayBuffer());
  const text = (start, length) => new TextDecoder().decode(new Uint8Array(zip.buffer, start, length));
  const end = zip.byteLength - 22;
  assert.equal(zip.getUint32(end, true), 0x06054b50);
  assert.equal(zip.getUint16(end + 10, true), Object.keys(files).length);

  let entry = zip.getUint32(end + 16, true);
  for (const [path, content] of Object.entries(files)) {
    const [size, nameLength] = [zip.getUint32(entry + 24, true), zip.getUint16(entry + 28, true)];
    const start = zip.getUint32(entry + 42, true);
    assert.equal(text(entry + 46, nameLength), path);
    assert.equal(text(start + 30, nameLength), path);
    assert.equal(text(start + 30 + nameLength, size), content);
    assert.equal(zip.getUint32(entry + 16, true), crc32(new TextEncoder().encode(content)));
    entry += 46 + nameLength;
  }
  assert.equal(entry, end);
});
