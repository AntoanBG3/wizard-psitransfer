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

test('thumbnail endpoint validates keys, limits, one-time files and non-media types', async t => {
  const photo = await upload('sample.JPG', 'not-yet-decoded');
  const oneTime = await upload('secret.jpg', 'secret-bytes', { 'X-Retention': 'one-time' });
  const svg = await upload('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const text = await upload('notes.txt', 'hello');

  assert.equal((await fetch(photo.fileUrl.replace(photo.key, 'bad-key') + '/thumb.jpg')).status, 404);
  assert.equal((await fetch(photo.fileUrl + '/thumb.jpg', { method: 'HEAD' })).status, 200);
  assert.equal((await fetch(oneTime.fileUrl + '/thumb.jpg')).status, 404);
  assert.equal((await fetch(svg.fileUrl + '/thumb.jpg')).status, 404);
  assert.equal((await fetch(text.fileUrl + '/thumb.jpg')).status, 404);
  // One-time photo was not consumed by the rejected thumbnail request
  assert.equal(await (await fetch(oneTime.fileUrl)).text(), 'secret-bytes');

  const oldLimit = config.maxPreviewSize;
  t.after(() => { config.maxPreviewSize = oldLimit; });
  config.maxPreviewSize = 4;
  assert.equal((await fetch(photo.fileUrl + '/thumb.jpg')).status, 404);
});

test('thumbnails resize photos and videos, apply EXIF rotation, cache and clean up', async t => {
  if (spawnSync('ffmpeg', ['-version']).error?.code === 'ENOENT') return t.skip('requires ffmpeg');
  const rawJpg = execFileSync('ffmpeg', [
    '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=600x200:d=1',
    '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'mjpeg', 'pipe:1',
  ]);
  // Inject EXIF Orientation=6 (90 CW) so 600x200 landscape becomes portrait
  const exif = Buffer.from([
    0xFF, 0xE1, 0x00, 0x22,
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
    0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00,
    0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
  ]);
  const orientedJpg = Buffer.concat([rawJpg.subarray(0, 2), exif, rawJpg.subarray(2)]);
  const photo = await upload('portrait.JPG', orientedJpg);

  const res1 = await fetch(photo.fileUrl + '/thumb.jpg');
  assert.equal(res1.status, 200);
  assert.equal(res1.headers.get('content-type'), 'image/jpeg');
  assert.match(res1.headers.get('cache-control'), /private.*max-age=300/);
  const thumbBytes = Buffer.from(await res1.arrayBuffer());
  assert.equal(thumbBytes[0], 0xff);
  assert.equal(thumbBytes[1], 0xd8);
  const dims = execFileSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height', '-of', 'csv=p=0', 'pipe:0',
  ], { input: thumbBytes }).toString().trim();
  const [w, h] = dims.split(',').map(Number);
  assert.ok(h > w && h <= 400, `expected portrait thumbnail <= 400px, got ${dims}`);

  // Cached on disk and reused
  const thumbPath = path.join(dir, photo.sid, photo.key + '.thumb.jpg');
  assert.equal(fs.existsSync(thumbPath), true);
  const res2 = await fetch(photo.fileUrl + '/thumb.jpg');
  assert.equal(res2.status, 200);
  assert.deepEqual(Buffer.from(await res2.arrayBuffer()), thumbBytes);

  // Deleting via store cleans up the thumbnail file too
  const store = new Store(dir);
  await store.del(`${photo.sid}++${photo.key}`);
  assert.equal(fs.existsSync(thumbPath), false);

  // Corrupt image returns 422 with no-store, and repeat requests hit the failure cache
  const bad = await upload('broken.jpg', 'not-a-jpeg');
  const badRes = await fetch(bad.fileUrl + '/thumb.jpg');
  assert.equal(badRes.status, 422);
  assert.match(badRes.headers.get('cache-control'), /no-store/);
  const cacheReads = t.mock.method(fs.promises, 'readFile');
  const badRes2 = await fetch(bad.fileUrl + '/thumb.jpg');
  assert.equal(badRes2.status, 422);
  // Cached failure short-circuits before checking .thumb.jpg on disk or invoking ffmpeg
  assert.equal(cacheReads.mock.callCount(), 1, 'only store.info metadata read should run');
});

test('POST selected-files archive downloads only requested keys and enforces tokens', async () => {
  const first = await upload('one.txt', 'alpha', { 'X-Lock': 'false' });
  const second = await upload('two.txt', 'beta', { 'X-Sid': first.sid, 'X-Lock': 'false' });
  const third = await upload('three.txt', 'gamma', { 'X-Sid': first.sid });

  const meta = await (await fetch(`${base}${first.sid}.json`)).json();
  assert.equal(meta.items.length, 3);
  const archiveUrl = `${base}files/${first.sid}++${meta.archiveToken}.zip`;

  // JSON body selects two files
  const res = await fetch(archiveUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keys: [first.key, third.key] }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/zip');
  assert.match(res.headers.get('content-disposition'), new RegExp(`${first.sid}-selected\\.zip`));
  const zipText = Buffer.from(await res.arrayBuffer()).toString('latin1');
  assert.ok(zipText.includes('one.txt'));
  assert.ok(zipText.includes('three.txt'));
  assert.ok(!zipText.includes('two.txt'));

  // Form-encoded body works too
  const formRes = await fetch(archiveUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `keys=${encodeURIComponent(second.key)}`,
  });
  assert.equal(formRes.status, 200);
  const formZip = Buffer.from(await formRes.arrayBuffer()).toString('latin1');
  assert.ok(formZip.includes('two.txt'));
  assert.ok(!formZip.includes('one.txt'));

  // Invalid token -> 404, empty / unmatched keys -> 400
  const badToken = await fetch(`${base}files/${first.sid}++deadbeef.zip`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keys: [first.key] }),
  });
  assert.equal(badToken.status, 404);

  const emptyKeys = await fetch(archiveUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keys: [] }),
  });
  assert.equal(emptyKeys.status, 400);

  const unknownKeys = await fetch(archiveUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keys: ['00000000-0000-4000-8000-000000000000'] }),
  });
  assert.equal(unknownKeys.status, 400);
});

test('selected archives reject incomplete uploads and refresh cleanly across one-time subsets', async () => {
  // Create a completed one-time file and an unfinished Tus upload in the same bucket
  const done1 = await upload('keep1.txt', 'one', { 'X-Retention': 'one-time', 'X-Lock': 'false' });
  const done2 = await upload('keep2.txt', 'two', { 'X-Sid': done1.sid, 'X-Retention': 'one-time', 'X-Lock': 'false' });
  const done3 = await upload('keep3.txt', 'three', { 'X-Sid': done1.sid, 'X-Retention': 'one-time', 'X-Lock': 'false' });

  const b64 = s => Buffer.from(String(s)).toString('base64');
  const metaHeader = `name ${b64('unfinished.txt')},sid ${b64(done1.sid)},retention ${b64('one-time')}`;
  const createPartial = await fetch(`${base}files/`, {
    method: 'POST',
    headers: {
      'Tus-Resumable': '1.0.0',
      'Upload-Length': '100',
      'Upload-Metadata': metaHeader,
    },
  });
  assert.equal(createPartial.status, 201);
  const partialLoc = createPartial.headers.get('location');
  const partialKey = partialLoc.split('++').pop();

  const meta1 = await (await fetch(`${base}${done1.sid}.json`)).json();
  const archiveUrl1 = `${base}files/${done1.sid}++${meta1.archiveToken}.zip`;

  // Attempting to include the unfinished upload is rejected with 409 and consumes nothing
  const partialRes = await fetch(archiveUrl1, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keys: [done1.key, partialKey] }),
  });
  assert.equal(partialRes.status, 409);

  // Full archive is also rejected while a file is incomplete
  const fullWhilePartial = await fetch(archiveUrl1);
  assert.equal(fullWhilePartial.status, 409);

  // Selecting a mix of a valid one-time file and a missing key returns 404 without consuming the valid file
  const mixedMissing = await fetch(archiveUrl1, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keys: [done1.key, '00000000-0000-4000-8000-000000000000'] }),
  });
  assert.equal(mixedMissing.status, 404);

  // Selecting only completed one-time files succeeds and consumes just those files
  const subset1 = await fetch(archiveUrl1, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keys: [done1.key, done2.key] }),
  });
  assert.equal(subset1.status, 200);
  const zip1 = Buffer.from(await subset1.arrayBuffer()).toString('latin1');
  assert.ok(zip1.includes('keep1.txt'));
  assert.ok(zip1.includes('keep2.txt'));
  assert.ok(!zip1.includes('keep3.txt'));

  // Wait for the server's async post-finish removal of the consumed one-time files
  let meta2;
  for (let i = 0; i < 20; i++) {
    meta2 = await (await fetch(`${base}${done1.sid}.json`)).json();
    if (meta2.archiveToken !== meta1.archiveToken) break;
    await new Promise(r => setTimeout(r, 15));
  }
  assert.notEqual(meta2.archiveToken, meta1.archiveToken);

  // Old archive token is now stale (404), refreshed token downloads the remaining completed file
  const stale = await fetch(archiveUrl1, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keys: [done3.key] }),
  });
  assert.equal(stale.status, 404);

  const archiveUrl2 = `${base}files/${done1.sid}++${meta2.archiveToken}.zip`;
  const subset2 = await fetch(archiveUrl2, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keys: [done3.key] }),
  });
  assert.equal(subset2.status, 200);
  const zip2 = Buffer.from(await subset2.arrayBuffer()).toString('latin1');
  assert.ok(zip2.includes('keep3.txt'));
});
