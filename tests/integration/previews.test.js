'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'transfer-previews-'));
process.env.PSITRANSFER_UPLOAD_DIR = dir;
process.env.PSITRANSFER_DAILY_TOTALS = 'false';
process.env.PSITRANSFER_BASE_URL = '/share/';
process.env.PSITRANSFER_TRUST_PROXY = 'loopback';
const app = require('../../lib/endpoints');
const Store = require('../../lib/store');
const config = require('../../config');

let server, base;
before(async () => {
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/share/`;
});
after(async () => {
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(dir, { recursive: true, force: true });
});

async function upload(name, body, headers = {}) {
  const result = await fetch(base + name, {
    method: 'PUT', body, headers: { Accept: 'application/json', ...headers },
  });
  assert.equal(result.status, 201);
  return result.json();
}

test('chat tags on share and invite links point only to the public card', async () => {
  const file = await upload('private.AVI', 'original', { 'X-Retention': 'one-time' });
  const locked = await upload('private.JPG', 'original', { 'X-Bucket-Password': 'secret' });
  for (const url of [base + '?invite=private-token', file.url, locked.url]) {
    const page = await fetch(url, { headers: { 'X-Forwarded-Proto': 'https' } });
    const head = (await page.text()).split('</head>')[0];
    assert.match(head, /name="robots" content="noindex,nofollow"/);
    assert.match(head, /name="description" content="[^"]+"/);
    assert.match(head, /property="og:title" content="[^"]+"/);
    assert.match(head, /property="og:description" content="[^"]+"/);
    assert.match(head, /name="twitter:card" content="summary_large_image"/);
    assert.doesNotMatch(head, /private|og:url|canonical|\/files\//);
    for (const id of [file.sid, file.key, locked.sid, locked.key]) assert.ok(!head.includes(id));
    const image = new URL(head.match(/property="og:image" content="([^"]+)"/)[1]);
    assert.equal(image.protocol, 'https:');
    assert.equal(image.host, new URL(base).host);
    assert.match(image.pathname, /^\/share\/assets\/~[a-f0-9]{12}\/transfer\.png$/);
    const card = await fetch(new URL(image.pathname, base));
    assert.equal(card.headers.get('content-type'), 'image/png');
    const bytes = Buffer.from(await card.arrayBuffer());
    assert.equal(bytes.readUInt32BE(16), 1200);
    assert.equal(bytes.readUInt32BE(20), 630);
  }
  assert.equal((await fetch(file.fileUrl + '/preview.mp4')).status, 404);
  assert.equal(await (await fetch(file.fileUrl)).text(), 'original');
});

test('generic uploads get media types from filenames and keep attachment downloads', async () => {
  for (const [name, type] of [['photo.JPG', 'image/jpeg'], ['movie.mp4', 'video/mp4']]) {
    const file = await upload(name, Buffer.from('original'));
    const res = await fetch(file.fileUrl, { headers: { Range: 'bytes=0-2' } });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get('content-type'), type);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('content-disposition'), /^attachment/);
    assert.equal(await res.text(), 'ori');
    assert.equal((await fetch(file.fileUrl + '/preview.mp4')).status, 404);
  }
});

test('AVI previews require a valid file key and enforce the configured limit', async t => {
  const file = await upload('camera.AVI', 'original');
  const url = file.fileUrl + '/preview.mp4';
  assert.equal((await fetch(url.replace(file.key, 'bad-key'))).status, 404);
  assert.equal((await fetch(url, { method: 'HEAD' })).status, 200);
  const oldLimit = config.maxPreviewSize;
  t.after(() => { config.maxPreviewSize = oldLimit; });
  config.maxPreviewSize = 2;
  assert.equal((await fetch(url)).status, 404);
});

test('AVI preview requests share a per-client limit across files before storage access', async t => {
  const first = await upload('one.avi', 'first');
  const second = await upload('two.avi', 'second');
  const headers = { 'X-Forwarded-For': '192.0.2.1' };
  for (let i = 0; i < 20; i++) {
    const res = await fetch(first.fileUrl + '/preview.mp4', { method: 'HEAD', headers });
    assert.equal(res.status, 200);
  }

  const lookup = t.mock.method(Store.prototype, 'info');
  const blocked = await fetch(second.fileUrl + '/preview.mp4', { headers });
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.match(blocked.headers.get('cache-control'), /no-store/);
  assert.equal(lookup.mock.callCount(), 0);

  const other = await fetch(second.fileUrl + '/preview.mp4', {
    method: 'HEAD', headers: { 'X-Forwarded-For': '192.0.2.2' },
  });
  assert.equal(other.status, 200);
  assert.equal(lookup.mock.callCount(), 1);
  assert.equal(await (await fetch(second.fileUrl, { headers })).text(), 'second');
});

test('a camera AVI plays as MP4 and the original stays intact', async t => {
  if (spawnSync('ffmpeg', ['-version']).error?.code === 'ENOENT') return t.skip('requires ffmpeg');
  const avi = execFileSync('ffmpeg', [
    '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=5',
    '-t', '1', '-threads', '1', '-c:v', 'mjpeg', '-f', 'avi', 'pipe:1',
  ]);
  const file = await upload('camera.AVI', avi);
  const res = await fetch(file.fileUrl + '/preview.mp4');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'video/mp4');
  assert.match(res.headers.get('cache-control'), /no-store/);
  const mp4 = Buffer.from(await res.arrayBuffer());
  assert.equal(mp4.toString('ascii', 4, 8), 'ftyp');
  execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', 'pipe:0', '-f', 'null', '-'], { input: mp4 });
  assert.deepEqual(Buffer.from(await (await fetch(file.fileUrl)).arrayBuffer()), avi);
  const bad = await upload('broken.avi', 'invalid');
  assert.equal((await fetch(bad.fileUrl + '/preview.mp4')).status, 422);
});
