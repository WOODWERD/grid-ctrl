// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
//
// What stays on this device: your setup, the connection to your repo, and a tool on its way over from Trace Ctrl.
//
// Trace Ctrl lives on the same site, and both use the one connection. Connecting or disconnecting in either does it for
// both.

export const CONNECTION_KEY = 'tracectrl.conn'; // { repo, token }, the same in Trace Ctrl
const SETUP = 'gridctrl.setup';
const INBOX = 'gridctrl.inbox';

/** Reads a saved value. Gives back null when there is none, it is damaged or storage is off. */
export function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

/** Saves a value, or removes it when there is none. Without storage the page still works, it just forgets. */
export function write(key, value) {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage is off or full
  }
}

export function getConnection() {
  const saved = read(CONNECTION_KEY);
  const isUsable = typeof saved?.repo === 'string' && typeof saved?.token === 'string';
  return isUsable ? { repo: saved.repo, token: saved.token } : null;
}
export const saveConnection = ({ repo, token }) => write(CONNECTION_KEY, { repo, token });
export const forgetConnection = () => write(CONNECTION_KEY, undefined);

/** What was chosen in Setup, or null on a first visit. */
export const getSetup = () => read(SETUP);
export const saveSetup = (setup) => write(SETUP, setup);

/** A tool Trace Ctrl is passing over without saving it. It can be read once. */
export function takeInbox() {
  const tool = read(INBOX);
  write(INBOX, undefined);
  return tool;
}
