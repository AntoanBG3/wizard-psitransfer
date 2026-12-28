import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Upload } from 'tus-js-client';

globalThis.window = {};
globalThis.document = { location: { search: '' } };
const { default: store } = await import('../src/Upload/store/upload.js');

function setup(names) {
  const state = { ...store.state, files: [] };
  const commits = [];
  const commit = (type, payload) => {
    commits.push(type);
    if (store.mutations[type]) store.mutations[type](state, payload);
  };
  const add = names => store.actions.addFiles({ commit, state, rootState: { config: {} } },
    names.map(name => ({ name, size: 1000 })));
  add(names);
  return { state, commit, commits, add };
}

test('files are added in one go, the last one first', () => {
  const { state, commits, add } = setup(['a', 'b', 'c']);
  add(['d', 'e']);
  assert.deepEqual(state.files.map(f => f.name), ['e', 'd', 'c', 'b', 'a']);
  assert.equal(new Set(state.files.map(f => f.id)).size, 5);
  assert.deepEqual(commits, ['ADD_FILES', 'ADD_FILES']);
});

test('progress of all files is shown together and never after the end or a cancel', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { state, commit, commits } = setup(['a', 'b', 'c']);
  const uploads = [];
  t.mock.method(Upload.prototype, 'start', function () { uploads.push(this.options); });
  t.mock.method(Upload.prototype, 'abort', () => {});
  store.actions.upload({ state, commit, getters: {}, rootState: { config: {} } });
  const sent = () => state.files.map(f => f.progress.bytesUploaded);
  commits.length = 0;

  for (let bytes = 10; bytes <= 500; bytes += 10) uploads.forEach(u => u.onProgress(bytes, 1000));
  assert.deepEqual(sent(), [0, 0, 0]);
  t.mock.timers.tick(200);
  assert.deepEqual(sent(), [500, 500, 500]);
  assert.deepEqual(commits, ['PROGRESS']);

  uploads[0].onProgress(900, 1000);
  uploads[1].onProgress(900, 1000);
  uploads[0].onSuccess();
  t.mock.timers.tick(200);
  assert.deepEqual(sent(), [1000, 900, 500]);

  uploads[1].onProgress(950, 1000);
  store.actions.cancel({ state, commit });
  t.mock.timers.tick(200);
  assert.deepEqual(sent(), [1000, 0, 0]);
});
