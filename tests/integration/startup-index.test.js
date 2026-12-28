'use strict';

// Right after a start the files on disk are still being read. Requests that depend on them wait.

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('node:http');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'psitransfer-startup-'));
process.env.PSITRANSFER_UPLOAD_DIR = tmpDir;

const { test, before, after } = require('node:test');
const assert = require('node:assert');

const Store = require('../../lib/store');
const DB = require('../../lib/db');
const tusMeta = require('../../lib/tusboy/tus-metadata');

const SID = '5a7000000001';
const keyOf = n => `00000000-0000-4000-8000-${ String(n).padStart(12, '0') }`;
const NOW = Date.now();
const AGES = [3, 1, 2, 1];

fs.mkdirSync(path.join(tmpDir, SID));
AGES.forEach((createdAt, n) => {
  const file = path.join(tmpDir, SID, keyOf(n));
  fs.writeFileSync(file, 'x');
  fs.writeFileSync(`${ file }.json`, JSON.stringify({
    uploadLength: 1,
    metadata: {
      name: `${ n }.txt`, sid: SID, key: keyOf(n), retention: '3600', uploadLength: '1',
      createdAt: String(NOW + createdAt), buckedLocked: true,
    },
  }));
});
// oldest first, then by key
const ORDER = [1, 3, 2, 0].map(keyOf);

// a disk that answers only when told to
const info = Store.prototype.info;
let spinUp;
const spinning = new Promise(resolve => { spinUp = resolve; });
Store.prototype.info = async function(fid) {
  await spinning;
  return info.call(this, fid);
};

const app = require('../../lib/endpoints');
let server;

function request(method, pathname, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: server.address().port, method, path: pathname, headers, agent: false }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.end();
  });
}

before(async () => {
  server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
});

after(async () => {
  Store.prototype.info = info;
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('requests for a bucket wait until the files are loaded, others do not', async () => {
  let answered = 0;
  const count = res => { answered++; return res; };
  const waiting = [
    request('GET', `/${ SID }.json`).then(count),
    request('POST', '/files/', {
      'Tus-Resumable': '1.0.0',
      'Upload-Length': '1',
      'Upload-Metadata': tusMeta.encode({ name: 'late.txt', sid: SID, retention: '3600' }),
    }).then(count),
  ];
  assert.strictEqual((await request('GET', '/robots.txt')).status, 200);
  assert.strictEqual((await request('GET', '/')).status, 200);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.strictEqual(answered, 0);

  spinUp();
  const [list, upload] = await Promise.all(waiting);
  assert.strictEqual(list.status, 200);
  assert.deepStrictEqual(JSON.parse(list.body).items.map(item => item.key), ORDER);
  assert.strictEqual(upload.status, 400);
  assert.strictEqual(upload.body, 'Bucket locked');
});

test('a bucket has the same order however its files are read or added', async t => {
  const store = new Store(tmpDir);
  for (const delays of [[0, 10, 20, 30], [30, 20, 10, 0], [10, 0, 30, 20]]) {
    t.mock.method(store, 'info', async fid => {
      await new Promise(resolve => setTimeout(resolve, delays[Number(fid.slice(-1))]));
      return info.call(store, fid);
    });
    const db = new DB(tmpDir, store);
    db.init();
    assert.strictEqual(db.loaded, false);
    await db.ready;
    assert.strictEqual(db.loaded, true);
    assert.deepStrictEqual(db.get(SID).map(f => f.key), ORDER);
    // an upload that completes keeps its place
    db.add(SID, ORDER[1], { ...db.get(SID)[1] });
    assert.deepStrictEqual(db.get(SID).map(f => f.key), ORDER);
  }
});

test('a file that cannot be read does not hold up the others', async t => {
  const store = new Store(tmpDir);
  t.mock.method(store, 'info', async fid => {
    if (fid.endsWith(ORDER[0])) throw new Error('unreadable');
    return info.call(store, fid);
  });
  const db = new DB(tmpDir, store);
  db.init();
  await db.ready;
  assert.deepStrictEqual(db.get(SID).map(f => f.key), ORDER.slice(1));
});
