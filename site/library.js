// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
//
// Your repo: the connection, in Setup, and the saved tools and bins, in the Tool section.

import { button, el, outlinePicture } from './dom.js';
import { createClient, repoError, slug } from './github.js';
import { binPicture, tracePicture } from './records.js';
import { CONNECTION_KEY, forgetConnection, getConnection, saveConnection, takeInbox } from './store.js';

const READ_AT_ONCE = 6;
const SEARCH_FROM = 7; // tools, before a search box is worth the space
const NOT_SAVED = { error: 'Not saved.' };

/**
 * Draws the connection into `repoPlace` and the saved tools into `listPlace`, and keeps both up to date.
 * onTool(record, id) and onBin(record) open what was picked. onMessage(text) shows a problem at the top of the page.
 * onRepo(name) tells which repo is connected, or null.
 */
export function createLibrary({ repoPlace, listPlace }, { onTool, onBin, onMessage, onRepo }) {
  let connection = getConnection();
  let github = connection && createClient(connection.repo, connection.token);
  let tools = null; // null while they are being read. Each is { id, sha }, then also a record and picture, or isUnreadable
  let bins = [];
  let selected = null;
  let problem = '';
  let search = '';
  let form = null; // the connect form when it's open: { repo, error, isChecking }
  let finishForm = null; // a save that is waiting for the form
  let wantedId = null; // a tool named in the link that opened the page
  let loadCount = 0;

  /* ---------- drawing ---------- */

  // Drawn on its own while tools are read, so a form being typed in is left alone.
  const drawList = () => listPlace.replaceChildren(...listParts());

  function draw() {
    drawList();
    repoPlace.replaceChildren(...repoParts());
    onRepo(connection?.repo ?? null);
  }

  const help = (text) => el('p', { className: 'help', textContent: text });
  const error = (text) => el('p', { className: 'help err', textContent: text });
  const row = (...children) => el('div', { className: 'row' }, ...children);

  function connectForm() {
    const repo = el('input', {
      className: 'input mono',
      id: 'repo',
      placeholder: 'you/tool-record',
      required: true,
      value: form.repo || '',
      autocomplete: 'off',
      spellcheck: false,
    });
    const token = el('input', {
      className: 'input',
      id: 'token',
      type: 'password',
      required: true,
      autocomplete: 'off',
    });
    const field = (input, label) =>
      el('div', { className: 'field' }, el('label', { htmlFor: input.id, textContent: label }), input);
    const submit = el('button', {
      type: 'submit',
      className: 'button',
      disabled: Boolean(form.isChecking),
      textContent: form.isChecking ? 'Checking' : 'Connect',
    });
    return el(
      'form',
      {
        className: 'connect',
        onsubmit: (event) => {
          event.preventDefault();
          connect(repo.value.trim(), token.value.trim());
        },
      },
      field(repo, 'Your private repo'),
      field(token, 'Token, with Contents read and write'),
      ...(form.error ? [error(form.error)] : []),
      row(
        submit,
        button('Cancel', () => closeForm(NOT_SAVED)),
        el('a', {
          className: 'help',
          href: 'https://woodwerd.github.io/github.html',
          textContent: 'Making the repo and token',
        }),
      ),
      help('The token stays on this device. Grid Ctrl reads your saved tools, and saves bins only to the bins folder.'),
    );
  }

  /** The connection, for Setup. */
  function repoParts() {
    if (form) return [connectForm()];
    if (!connection) {
      const why = 'To pick from your saved tools, and to save bins. Trace Ctrl uses the same one.';
      return [row(button('Connect my repo', () => openForm())), help(why)];
    }
    return [
      row(el('span', { className: 'mono', textContent: connection.repo }), button('Disconnect', disconnect)),
      help('Trace Ctrl uses the same connection. Disconnecting here disconnects it there too.'),
    ];
  }

  /** The saved tools and bins, for the Tool section. */
  function listParts() {
    if (!connection) {
      const why = el('span', { className: 'help', textContent: 'To pick from your saved tools.' });
      return [
        row(
          button('Connect my repo', () => showForm()),
          why,
        ),
      ];
    }
    const parts = [
      el(
        'div',
        { className: 'row list-header' },
        el('b', { textContent: 'Saved tools' }),
        el('span', { className: 'help mono', textContent: connection.repo }),
        button('Refresh', load, 'link-button'),
      ),
    ];
    if (problem) {
      parts.push(error(problem), row(button('Connect again', () => showForm({ repo: connection.repo }))));
    } else if (!tools) {
      parts.push(help('Reading your tools.'));
    } else {
      parts.push(...binParts(), ...toolParts());
    }
    return parts;
  }

  function binParts() {
    if (!bins.length) return [];
    const heading = (text) => el('b', { className: 'list-heading', textContent: text });
    const items = bins.map((bin) =>
      listItem(bin, {
        detail: bin.record?.size?.join?.(' × '),
        onPick: () => pickBin(bin),
      }),
    );
    return [heading('Bins'), el('div', { className: 'saved-list bins' }, ...items), heading('Tools')];
  }

  function toolParts() {
    if (!tools.length) {
      const link = el('a', { href: '../trace-ctrl/', textContent: 'Trace Ctrl' });
      return [el('p', { className: 'help' }, 'No saved tools here yet. Trace one in ', link, '.')];
    }
    const list = el('div', { className: 'saved-list' });
    const drawMatches = () => {
      const matches = tools.filter(matchesSearch);
      const items = matches.map((tool) =>
        listItem(tool, { detail: countOf(tool.record), onPick: () => pickTool(tool) }),
      );
      list.replaceChildren(...(items.length ? items : [help('No tool matches.')]));
    };
    drawMatches();
    if (tools.length < SEARCH_FROM) return [list];

    const box = el('input', {
      className: 'input',
      type: 'search',
      placeholder: 'Find a tool',
      value: search,
      'aria-label': 'Find a saved tool',
      oninput: () => {
        search = box.value;
        drawMatches(); // only the list, so the search box keeps the cursor
      },
    });
    return [box, list];
  }

  const matchesSearch = ({ id, record }) =>
    [id, record?.name, record?.home].filter(Boolean).join(' ').toLowerCase().includes(search.toLowerCase());

  const countOf = (record) => (record?.tools?.length > 1 ? `${record.tools.length} tools` : '');

  function listItem(entry, { detail, onPick }) {
    const { id, record, picture, isUnreadable } = entry;
    const status = record ? detail : isUnreadable ? "Can't be read" : 'Reading';
    return el(
      'button',
      { type: 'button', disabled: !record, onclick: onPick, 'aria-pressed': String(selected === entry) },
      ...(record ? [outlinePicture(picture)] : []),
      el('span', { textContent: String(record?.name || id) }),
      ...(status ? [el('small', { textContent: status })] : []),
    );
  }

  function pickTool(tool) {
    selected = tool;
    onTool(tool.record, tool.id);
    draw();
  }

  function pickBin(bin) {
    selected = bin;
    onBin(bin.record);
    draw();
  }

  /** For when what is open no longer comes from this list. Saving over a bin then asks first. */
  function clearPicked() {
    if (!selected) return;
    selected = null;
    drawList();
  }

  /* ---------- connecting ---------- */

  function openForm(start = {}) {
    form = start;
    draw();
  }

  /** Opens the form from outside Setup, and brings it into view. */
  function showForm(start) {
    openForm(start);
    repoPlace.closest('details').open = true;
    repoPlace.scrollIntoView({ block: 'center' });
    repoPlace.querySelector('input').focus({ preventScroll: true });
  }

  /** Closes the form. `result` is passed to a save that was waiting for it; null lets that save go on. */
  function closeForm(result) {
    form = null;
    draw();
    finishForm?.(result);
    finishForm = null;
  }

  async function connect(repo, token) {
    const typo = repoError(repo);
    if (typo) return openForm({ repo, error: typo });
    openForm({ repo, isChecking: true });
    const result = await createClient(repo, token).check();
    if (result.error) return openForm({ repo, error: result.error });

    saveConnection({ repo: result.name, token });
    await useConnection(getConnection() || { repo: result.name, token }); // without storage it lasts for this visit
  }

  function disconnect() {
    forgetConnection();
    useConnection(null);
  }

  /** Switches to a connection, or to none, and reads what is in it. */
  async function useConnection(next) {
    connection = next;
    github = next && createClient(next.repo, next.token);
    tools = null;
    bins = [];
    selected = null;
    problem = '';
    if (!next) return draw();
    form = null;
    await load();
    closeForm(null);
  }

  // Connecting or disconnecting in Trace Ctrl, or in another tab, counts here too.
  addEventListener('storage', ({ key }) => {
    if (key !== null && key !== CONNECTION_KEY) return;
    const next = getConnection();
    if (next?.repo !== connection?.repo || next?.token !== connection?.token) useConnection(next);
  });

  /* ---------- reading ---------- */

  async function load() {
    if (!github) return;
    const client = github;
    const count = ++loadCount;
    const isOutdated = () => client !== github || count !== loadCount; // a newer load or repo took over
    problem = '';
    tools = null;
    draw();

    const found = await client.list();
    if (isOutdated()) return;
    if (found.error) {
      problem = found.error;
      draw();
      return;
    }
    tools = found.traces;
    bins = found.bins;
    selected = null;
    draw();
    if (wantedId && !tools.some(({ id }) => id === wantedId)) {
      onMessage(`There is no saved tool called ${wantedId} in ${connection.repo}.`);
      wantedId = null;
    }

    // The tool from the link comes first, so it opens without waiting for the rest.
    const waiting = [
      ...tools.filter(({ id }) => id === wantedId).map((entry) => [entry, tracePicture]),
      ...tools.filter(({ id }) => id !== wantedId).map((entry) => [entry, tracePicture]),
      ...found.bins.map((entry) => [entry, binPicture]),
    ];
    const readNext = async () => {
      while (waiting.length) {
        const [entry, makePicture] = waiting.shift();
        const { record, error: readError } = await client.readRecord(entry.sha);
        if (isOutdated()) return;
        try {
          Object.assign(entry, { picture: makePicture(record), record });
        } catch {
          entry.isUnreadable = true;
        }
        if (makePicture === tracePicture && entry.id === wantedId) openWanted(entry, readError);
      }
    };
    await Promise.all(Array.from({ length: READ_AT_ONCE }, readNext));
    if (!isOutdated()) drawList();
  }

  function openWanted(tool, readError) {
    wantedId = null;
    if (tool.record) pickTool(tool);
    else onMessage(readError || 'That tool could not be read.');
  }

  /**
   * Trace Ctrl sends people here with #<id> for a tool saved in the repo, or #inbox for one handed over unsaved.
   * Gives back true when there is a saved tool to look for.
   */
  function readLink() {
    let target = '';
    try {
      target = decodeURIComponent(location.hash.slice(1));
    } catch {
      return false; // a damaged link
    }
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(target)) return false;
    history.replaceState(null, '', location.pathname);

    if (target === 'inbox') {
      const tool = takeInbox();
      if (tool) {
        onTool(tool, tool.id);
        clearPicked();
      } else onMessage('Trace Ctrl did not pass a tool over. Save its tool file there and open it here.');
      return false;
    }
    wantedId = target;
    if (!connection) {
      form = {};
      onMessage('Connect your repo in Setup to open that saved tool.');
      repoPlace.closest('details').open = true;
    }
    return true;
  }

  /* ---------- saving ---------- */

  /** Shows the form for a save that needs it. Gives back null once connected, or why the save should stop. */
  function askToConnect() {
    showForm(form || {});
    finishForm?.(NOT_SAVED); // an earlier save that was still waiting
    return new Promise((resolve) => {
      finishForm = resolve;
    });
  }

  /**
   * Saves a bin to the repo. Gives back { ok }, { error }, or { nameTaken } when a different bin has that name.
   * Call it again with replace to save over that one.
   */
  async function saveBin(record, { replace = false } = {}) {
    if (!connection || form) {
      const stopped = await askToConnect();
      if (stopped) return stopped;
    }
    if (!tools) return { error: problem || 'Your repo is still being read. Try again in a moment.' };

    const id = slug(record.name);
    const existing = bins.find((bin) => bin.id === id);
    if (existing && existing !== selected && !replace) return { nameTaken: true };
    const client = github;
    const result = await client.saveBin(id, record, existing?.sha);
    if (result.error) return result;
    if (client === github) {
      const saved = { id, sha: result.sha, record, picture: binPicture(record) };
      bins = [saved, ...bins.filter((bin) => bin.id !== id)];
      selected = saved;
      drawList();
    }
    return { ok: true };
  }

  addEventListener('hashchange', () => {
    if (!readLink()) return;
    draw();
    load();
  });
  readLink();
  draw();
  load();
  return { saveBin, clearPicked };
}
