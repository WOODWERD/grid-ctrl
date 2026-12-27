// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
//
// Reads saved tools from the person's own repo, and saves bins to its bins folder.
// Talks only to api.github.com, and only about that repo. The token goes in a header, never in an address, a file or a log.

const MAKE_PRIVATE = 'Make it private on GitHub';
const API = 'https://api.github.com';
const TRACE_PATH = /^traces\/([a-z0-9][a-z0-9._-]*)\/trace\.json$/;
const BIN_PATH = /^bins\/([a-z0-9][a-z0-9._-]*)\.json$/;

// GitHub sends and takes file contents as base64. These two keep accents and symbols in names intact.
const toBase64 = (text) =>
  btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(''));
const fromBase64 = (base64) => {
  const bytes = Uint8Array.from(atob(String(base64).replace(/\s/g, '')), (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
};

/** Turns a name into a file name: "Knipex 08 22 185" becomes "knipex-08-22-185". */
export function slug(name) {
  const plain = String(name || '')
    .toLowerCase()
    .normalize('NFKD');
  return plain.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tool';
}

/** What is wrong with a repo name as typed, or '' when it's fine. */
export function repoError(repo) {
  const isValid = /^[\w.-]+\/[\w.-]+$/.test(repo) && !/\/\.{1,2}$/.test(repo);
  return isValid ? '' : 'Write it as owner/name, like you/tool-record.';
}

function explain(status, repo) {
  switch (status) {
    case 0:
      return "GitHub can't be reached. Check your connection, or open a saved file instead.";
    case 401:
      return `GitHub refused the token. It may have expired. Make a new one for ${repo} and connect again.`;
    case 403:
      return `The token can't read ${repo}, or GitHub is asking for a pause. Check that it has Contents read, or try again in a few minutes.`;
    case 404:
      return `There is no repo ${repo} that this token can see. Check the name, and that the token covers this repo.`;
    default:
      return `GitHub answered ${status}. Try again in a minute.`;
  }
}

function filesMatching(tree, pattern) {
  return tree.flatMap(({ type, path, sha }) => {
    const match = type === 'blob' && pattern.exec(path);
    return match ? [{ id: match[1], sha }] : [];
  });
}
export const tracesFromTree = (tree) => filesMatching(tree, TRACE_PATH);
export const binsFromTree = (tree) => filesMatching(tree, BIN_PATH);

/** A connection to one repo. Every call gives back { error } with a message for the person when it fails. */
export function createClient(repo, token, fetchFn = (...args) => fetch(...args)) {
  async function request(path, body) {
    const options = {
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    };
    if (body) Object.assign(options, { method: 'PUT', body: JSON.stringify(body) });
    let response;
    try {
      response = await fetchFn(`${API}/repos/${repo}${path}`, options);
    } catch {
      return { status: 0 };
    }
    const json = await response.json().catch(() => null); // some answers have no body
    return { status: response.status, json };
  }
  const failure = ({ status }) => ({ error: explain(status, repo) });

  /** Checks that the repo is private and can be saved to. Gives back { name }, spelled the way GitHub spells it. */
  async function check() {
    const answer = await request('');
    if (answer.status !== 200) return failure(answer);
    if (!answer.json.private) return { error: `${repo} is public. ${MAKE_PRIVATE} and connect again.` };
    if (answer.json.permissions?.push === false) return { error: `You can read ${repo} but not save to it.` };
    return { name: answer.json.full_name || repo };
  }

  /** Every saved tool and bin, as { traces, bins } with an id and a sha each. */
  async function list() {
    const empty = { traces: [], bins: [] };
    const answer = await request('/git/trees/HEAD?recursive=1');
    if (answer.status === 200) {
      return { traces: tracesFromTree(answer.json.tree), bins: binsFromTree(answer.json.tree) };
    }
    if (answer.status === 409) return empty; // a repo with nothing in it yet
    if (answer.status === 404) {
      const repoAnswer = await request('');
      return repoAnswer.status === 200 ? empty : failure(repoAnswer);
    }
    return failure(answer);
  }

  /** Reads one file from the list as { record }. */
  async function readRecord(sha) {
    const answer = await request(`/git/blobs/${sha}`);
    if (answer.status !== 200) return failure(answer);
    try {
      return { record: JSON.parse(fromBase64(answer.json.content)) };
    } catch {
      return { error: 'That file could not be read.' };
    }
  }

  /**
   * Saves one bin as one file and gives back { sha }. `replacing` is the sha of the copy it replaces, which GitHub keeps
   * in the repo's history. Refuses a public repo.
   */
  async function saveBin(id, bin, replacing) {
    const repoAnswer = await request('');
    if (repoAnswer.status !== 200) return failure(repoAnswer);
    if (!repoAnswer.json.private) {
      return { error: `${repo} is public, so anyone could see your bins. ${MAKE_PRIVATE} and save again.` };
    }
    const answer = await request(`/contents/bins/${id}.json`, {
      message: `${replacing ? 'Update' : 'Add'} bin: ${bin.name}`,
      content: toBase64(`${JSON.stringify(bin)}\n`),
      ...(replacing ? { sha: replacing } : {}),
    });
    switch (answer.status) {
      case 200:
      case 201:
        return { sha: answer.json.content.sha };
      case 409:
      case 422:
        return { error: 'That bin was saved from somewhere else in the meantime. Press Refresh, then save again.' };
      case 403:
      case 404:
        return {
          error: `The token can read ${repo} but not save to it. Give it Contents read and write, then connect again.`,
        };
      default:
        return failure(answer);
    }
  }

  return { check, list, readRecord, saveBin };
}
