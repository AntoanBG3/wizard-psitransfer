'use strict';

// Clients that leave while a request waits for the disk must not leave anything reserved.

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('node:http');
const { createHash } = require('node:crypto');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'psitransfer-disconnect-'));
process.env.PSITRANSFER_UPLOAD_DIR = tmpDir;

const { test, before, after } = require('node:test');
const assert = require('node:assert');

const Store = require('../../lib/store');
const tusMeta = require('../../lib/tusboy/tus-metadata');

const KEY = '00000000-0000-4000-8000-000000000001';
const DURING_LOAD = 'd15c00000001';
const DURING_STAT = 'd15c00000002';
const PARTIAL = 'd15c00000003';
const SINGLE = 'd15c00000005';

function put(sid, content, uploadLength, retention) {
  const file = path.join(tmpDir, sid, KEY);
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, content);
  fs.writeFileSync(`${ file }.json`, JSON.stringify({
    uploadLength,
    isPartial: content.length < uploadLength,
    metadata: { name: 'a.txt', sid, key: KEY, retention, uploadLength: String(uploadLength), createdAt: String(Date.now()) },
  }));
}
put(DURING_LOAD, 'x', 1, 'one-time');
put(DURING_STAT, 'x', 1, 'one-time');
put(PARTIAL, '', 5, '3600');
put(SINGLE, 'x', 1, 'one-time');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// makes object[name] answer only after release()
function hold(object, name) {
  const original = object[name];
  let release;
  const held = new Promise(resolve => { release = resolve; });
  object[name] = async function(...args) {
    const result = await original.apply(this, args);
    await held;
    return result;
  };
  return async () => {
    object[name] = original;
    release();
    await sleep(100);
  };
}

const finishLoading = hold(Store.prototype, 'info');
const app = require('../../lib/endpoints');
let server;

function request(method, pathname, { headers = {}, body, leave = false } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: server.address().port, method, path: pathname, headers, agent: false }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', err => leave ? resolve('left') : reject(err));
    if (body) req.write(body);
    if (!body || !leave) req.end();
    if (leave) setTimeout(() => req.destroy(), 100);
  });
}

const archive = sid => `/files/${ sid }++${ createHash('sha256').update(KEY).digest('hex').slice(0, 32) }.zip`;

before(async () => {
  server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
});

after(async () => {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('a one-time archive given up while the files are loaded can still be downloaded', async () => {
  assert.strictEqual(await request('GET', archive(DURING_LOAD), { leave: true }), 'left');
  await sleep(50);
  await finishLoading();
  assert.strictEqual(await request('GET', archive(DURING_LOAD)), 200);
});

test('a one-time archive given up while its files are looked up can still be downloaded', async () => {
  const release = hold(fs.promises, 'stat');
  assert.strictEqual(await request('GET', archive(DURING_STAT), { leave: true }), 'left');
  await sleep(50);
  await release();
  assert.strictEqual(await request('GET', archive(DURING_STAT)), 200);
});

test('an upload can go on after a chunk was given up before it was written', async () => {
  const headers = {
    'Tus-Resumable': '1.0.0', 'Upload-Offset': '0', 'Content-Type': 'application/offset+octet-stream', 'Content-Length': '5',
  };
  const chunk = `/files/${ PARTIAL }++${ KEY }`;
  const release = hold(Store.prototype, 'info');
  assert.strictEqual(await request('PATCH', chunk, { headers, body: 'he', leave: true }), 'left');
  await sleep(50);
  await release();
  assert.strictEqual(await request('PATCH', chunk, { headers, body: 'hello' }), 204);
});

test('a PUT upload given up before it was written is removed', async () => {
  const release = hold(Store.prototype, 'create');
  assert.strictEqual(await request('PUT', '/a.txt', { headers: { 'Content-Length': '5', 'X-Sid': 'd15c00000004' }, body: 'he', leave: true }), 'left');
  await sleep(50);
  assert.ok(fs.existsSync(path.join(tmpDir, 'd15c00000004')));
  await release();
  assert.ok(!fs.existsSync(path.join(tmpDir, 'd15c00000004')));
});

test('a one-time file given up while it is looked up can still be downloaded', async () => {
  const headers = { 'If-Modified-Since': new Date(Date.now() + 60000).toUTCString() };
  const release = hold(Store.prototype, 'info');
  assert.strictEqual(await request('GET', `/files/${ SINGLE }++${ KEY }`, { headers, leave: true }), 'left');
  await sleep(50);
  await release();
  assert.strictEqual(await request('GET', `/files/${ SINGLE }++${ KEY }`), 200);
});

test('an upload given up before it was created is not listed', async () => {
  const sid = 'd15c00000006';
  // the first file of the bucket makes the second one wait
  const release = hold(Store.prototype, 'create');
  const first = request('PUT', '/first.txt', { headers: { 'X-Sid': sid, 'X-Lock': 'no', 'Content-Length': '5' }, body: 'hello' });
  await sleep(50);
  assert.strictEqual(await request('POST', '/files/', {
    headers: {
      'Tus-Resumable': '1.0.0', 'Upload-Length': '5',
      'Upload-Metadata': tusMeta.encode({ name: 'second.txt', sid, retention: '3600' }),
    },
    leave: true,
  }), 'left');
  await release();
  assert.strictEqual(await first, 201);
  assert.strictEqual(fs.readdirSync(path.join(tmpDir, sid)).length, 2);
  const res = await fetch(`http://127.0.0.1:${ server.address().port }/${ sid }.json`);
  assert.deepStrictEqual((await res.json()).items.map(item => item.metadata.name), ['first.txt']);
});
