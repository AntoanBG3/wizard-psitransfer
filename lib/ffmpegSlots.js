'use strict';

// Shared FFmpeg process budget across thumbnail generation and AVI preview conversion
// so media endpoints cannot oversubscribe the host's CPU/memory concurrently.
const MAX_CONCURRENT = 2;

let running = 0;
const waiters = [];

function tryAcquire() {
  if (running >= MAX_CONCURRENT) return false;
  running++;
  return true;
}

function acquire() {
  if (running < MAX_CONCURRENT) {
    running++;
    return { promise: Promise.resolve(true), cancel: () => {} };
  }
  let entry;
  const promise = new Promise(resolve => {
    entry = { resolve, cancelled: false };
    waiters.push(entry);
  });
  const cancel = () => {
    if (!entry || entry.cancelled) return;
    entry.cancelled = true;
    const idx = waiters.indexOf(entry);
    if (idx !== -1) waiters.splice(idx, 1);
    entry.resolve(false);
  };
  return { promise, cancel };
}

function release() {
  while (waiters.length > 0) {
    const next = waiters.shift();
    if (!next.cancelled) {
      next.resolve(true);
      return;
    }
  }
  if (running > 0) running--;
}

module.exports = { tryAcquire, acquire, release, MAX_CONCURRENT };
