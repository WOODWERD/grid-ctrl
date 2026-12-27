// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { binsFromTree, createClient, repoError, slug, tracesFromTree } from '../site/github.js';

const TOKEN = 'SECRET';
const answer = (status, body) => ({ status, json: async () => body });
const base64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64');

/** A client whose calls are recorded and answered by `respond(url, options)`. */
function fakeClient(respond) {
  const calls = [];
  const client = createClient('me/tools', TOKEN, async (url, options) => {
    calls.push({ url, ...options });
    return respond(url, options);
  });
  return { client, calls };
}

test('reads tools with plain reads, and keeps the token out of the address', async () => {
  const tree = [
    { type: 'blob', path: 'traces/a-1/trace.json', sha: 's1' },
    { type: 'blob', path: 'traces/a-1/photo.jpg', sha: 's2' },
    { type: 'blob', path: 'other/trace.json', sha: 's3' },
  ];
  const { client, calls } = fakeClient((url) =>
    answer(200, url.includes('/git/trees/') ? { tree } : { content: base64({ name: 'Zange é' }) }),
  );
  assert.deepEqual((await client.list()).traces, [{ id: 'a-1', sha: 's1' }]);
  assert.equal((await client.readRecord('s1')).record.name, 'Zange é');
  for (const { url, method } of calls) {
    assert.ok(url.startsWith('https://api.github.com/repos/me/tools/'));
    assert.ok(!url.includes(TOKEN));
    assert.equal(method, undefined);
  }
});

test('says what went wrong', async () => {
  for (const [status, words] of [
    [401, 'refused'],
    [403, "can't read"],
    [404, 'no repo'],
    [500, '500'],
  ]) {
    const { client } = fakeClient(() => answer(status, {}));
    assert.ok((await client.list()).error.includes(words));
  }
  const { client: offline } = fakeClient(() => {
    throw Error('offline');
  });
  assert.ok((await offline.list()).error.includes("can't be reached"));
});

test('a repo with nothing in it is not a problem', async () => {
  const { client } = fakeClient(() => answer(409, {}));
  assert.deepEqual(await client.list(), { traces: [], bins: [] });
});

async function saveBin({ isPrivate = true, status = 201, replacing }) {
  const { client, calls } = fakeClient((url, { method }) =>
    method === 'PUT' ? answer(status, { content: { sha: 'new' } }) : answer(200, { private: isPrivate }),
  );
  const result = await client.saveBin('zange', { name: 'Zange é' }, replacing);
  return { result, writes: calls.filter(({ method }) => method) };
}

test('saves a bin as one file in the bins folder', async () => {
  const { result, writes } = await saveBin({});
  assert.equal(result.sha, 'new');
  assert.deepEqual(
    writes.map(({ url }) => url),
    ['https://api.github.com/repos/me/tools/contents/bins/zange.json'],
  );
  const body = JSON.parse(writes[0].body);
  assert.equal(JSON.parse(Buffer.from(body.content, 'base64')).name, 'Zange é');
  assert.ok(!('sha' in body));
});

test('names the copy it replaces, so a newer one is never overwritten', async () => {
  const { writes } = await saveBin({ status: 200, replacing: 'old' });
  assert.equal(JSON.parse(writes[0].body).sha, 'old');
  assert.ok((await saveBin({ status: 409 })).result.error.includes('Refresh'));
});

test('connects only to a private repo it can save to', async () => {
  const check = (repo) => fakeClient(() => answer(200, repo)).client.check();
  const permissions = { push: true };
  assert.deepEqual(await check({ full_name: 'Me/Tools', private: true, permissions }), { name: 'Me/Tools' });
  assert.match((await check({ private: false, permissions })).error, /is public/);
  assert.match((await check({ private: true, permissions: { push: false } })).error, /not save to it/);
});

test('refuses to save to a public repo', async () => {
  const { result, writes } = await saveBin({ isPrivate: false });
  assert.ok(result.error.includes('public'));
  assert.equal(writes.length, 0);
});

test('explains a token that can only read', async () => {
  assert.ok((await saveBin({ status: 403 })).result.error.includes('read and write'));
});

test('repo names', () => {
  assert.equal(repoError('me/tool-record'), '');
  for (const name of ['tools', 'a/b/c', 'a/..', 'https://github.com/a/b']) assert.ok(repoError(name));
});

test('only files in the right place count as tools and bins', () => {
  assert.deepEqual(tracesFromTree([{ type: 'tree', path: 'traces/x/trace.json', sha: 's' }]), []);
  const tree = ['bins/a-1.json', 'bins/x/a.json', 'notes.json'].map((path) => ({ type: 'blob', path, sha: 's' }));
  assert.deepEqual(binsFromTree(tree), [{ id: 'a-1', sha: 's' }]);
});

test('file names', () => {
  assert.equal(slug('Knipex 08 22 185 É!'), 'knipex-08-22-185-e');
  assert.equal(slug('???'), 'tool');
});
