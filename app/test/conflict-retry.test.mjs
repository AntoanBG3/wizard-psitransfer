import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Upload } from 'tus-js-client';

test('a PATCH the server is not ready for is retried, but not for ever', async t => {
  globalThis.window = {};
  globalThis.document = { location: { search: '' } };
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  const { default: store } = await import('../src/Upload/store/upload.js');
  const file = { _File: { size: 100000000 }, name: 'large.bin' };
  const state = { ...store.state, files: [file] };
  let options, retry;
  const commit = (type, payload) => {
    if (type === 'UPDATE_FILE') store.mutations.UPDATE_FILE(state, payload);
  };
  t.mock.method(Upload.prototype, 'start', function () { options = this.options; });
  t.mock.method(console, 'log', () => {});
  const delays = [];
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => { delays.push(ms); retry = fn; });
  store.actions.upload({ state, commit, getters: {}, rootState: { config: {} } });
  const conflict = method => ({
    message: 'Concurrent write detected',
    originalResponse: { getStatus: () => 409, getBody: () => '' },
    originalRequest: { getMethod: () => method },
  });

  options.onChunkComplete(options.chunkSize);
  const { chunkSize } = options;
  let tries = 0;
  const refuse = () => {
    retry = undefined;
    // the refused chunk was partly sent
    options.onProgress(1, 100000000);
    options.onError(conflict('PATCH'));
    if (retry) { tries++; retry(); }
    return !!retry;
  };
  assert.ok(refuse());
  assert.equal(file.error, '');
  assert.equal(options.chunkSize, chunkSize, 'says nothing about the link, so the chunks stay as large');
  options.onChunkComplete(options.chunkSize);

  tries = 0;
  while (refuse() && tries < 100);
  assert.equal(tries, 31);
  assert.equal(delays.at(-1), 10000);
  assert.equal(file.error, 'Concurrent write detected');

  retry = undefined;
  options.onError(conflict('POST'));
  assert.equal(retry, undefined);
});
