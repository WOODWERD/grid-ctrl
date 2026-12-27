// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
// A local copy of the site, a browser, and a stand-in for GitHub, so no test ever touches a real repo.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { site } from '../helpers.mjs';

const CONTENT_TYPES = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
  wasm: 'application/wasm',
  svg: 'image/svg+xml',
};
const BASE = '/grid-ctrl/'; // the same folder as on the live site, next to the other tools

export const REPO = 'me/tools';
export const TOKEN = 'good-token';

/** Serves the site. Anything outside its folder is an empty page on the same address, like another Ctrl tool. */
export async function startSite() {
  const root = fileURLToPath(site);
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    if (!pathname.startsWith(BASE)) return response.end('<title>Another tool</title>');
    const file = path.join(root, pathname.slice(BASE.length) || 'index.html');
    if (!file.startsWith(root) || !fs.existsSync(file)) return response.writeHead(404).end();
    const type = CONTENT_TYPES[file.split('.').pop()] || 'application/octet-stream';
    response.writeHead(200, { 'content-type': type }).end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, resolve));
  const origin = `http://localhost:${server.address().port}`;
  return { url: origin + BASE, otherPage: `${origin}/other/`, stop: () => server.close() };
}

// Software rendering, so the 3D preview works on machines without a graphics card.
export const startBrowser = () =>
  chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

/** A private repo with `files` in it, as { path: record }. A record can be plain text, for a damaged file. */
export function fakeGitHub(files = {}) {
  const stored = new Map();
  const calls = [];
  let count = 0;
  const store = (name, text) => {
    const file = { sha: `sha${++count}`, text };
    stored.set(name, file);
    return file;
  };
  for (const [name, record] of Object.entries(files)) {
    store(name, typeof record === 'string' ? record : JSON.stringify(record));
  }

  function save(name, { content, sha }) {
    const isStale = stored.has(name) && stored.get(name).sha !== sha;
    if (isStale) return [409, {}];
    return [201, { content: { sha: store(name, Buffer.from(content, 'base64').toString()).sha } }];
  }

  function respond(request) {
    const { pathname } = new URL(request.url());
    if (request.headers().authorization !== `Bearer ${TOKEN}`) return [401, {}];
    if (request.method() === 'PUT') return save(pathname.split('/contents/')[1], request.postDataJSON());
    if (pathname.includes('/git/trees/')) {
      return [200, { tree: [...stored].map(([name, { sha }]) => ({ type: 'blob', path: name, sha })) }];
    }
    const blob = /\/git\/blobs\/(\w+)$/.exec(pathname);
    if (blob) {
      const { text } = [...stored.values()].find(({ sha }) => sha === blob[1]);
      return [200, { content: Buffer.from(text).toString('base64') }];
    }
    return [200, { full_name: REPO, private: true }];
  }

  /** Answers the page's calls to GitHub. */
  async function handle(route) {
    const request = route.request();
    calls.push({ method: request.method(), url: request.url() });
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': '*',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const [status, body] = respond(request);
    return route.fulfill({ status, headers, json: body });
  }

  const saves = () => calls.filter(({ method }) => method === 'PUT').map(({ url }) => url.split('/contents/')[1]);
  return { handle, calls, saves };
}
