import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOB_DOWNLOAD_LIMIT,
  getPreviewType,
  hasThumbnail,
  shouldFetchAsBlob,
  extractSidFromPathname,
} from '../src/common/previewType.js';
import { disambiguateFileNames } from '../src/common/fileNames.js';

test('getPreviewType does not treat OpenXML Office files as text', () => {
  const max = 2 * 1024 * 1024;
  assert.equal(getPreviewType({
    size: 10000,
    metadata: {
      name: 'deck.pptx',
      type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    },
  }, max), false);
  assert.equal(getPreviewType({
    size: 10000,
    metadata: {
      name: 'doc.docx',
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    },
  }, max), false);
  assert.equal(getPreviewType({
    size: 10000,
    metadata: {
      name: 'sheet.xlsx',
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
  }, max), false);

  // Genuine text/xml/json/svg still preview properly
  assert.equal(getPreviewType({
    size: 1024,
    metadata: { name: 'logo.svg', type: 'image/svg+xml' },
  }, max), 'image');
  assert.equal(getPreviewType({
    size: 1024,
    metadata: { name: 'feed.xml', type: 'application/xml' },
  }, max), 'text');
  assert.equal(getPreviewType({
    size: 1024,
    metadata: { name: 'config.json', type: 'application/json' },
  }, max), 'text');
  assert.equal(getPreviewType({
    size: 1024,
    metadata: { name: 'notes.md', type: 'application/octet-stream' },
  }, max), 'text');
  assert.equal(getPreviewType({
    size: 1024,
    metadata: { name: 'secret.txt', type: 'text/plain', retention: 'one-time' },
  }, max), false);
});

test('extractSidFromPathname handles trailing slashes and subpaths', () => {
  assert.equal(extractSidFromPathname('/abc123def456'), 'abc123def456');
  assert.equal(extractSidFromPathname('/abc123def456/'), 'abc123def456');
  assert.equal(extractSidFromPathname('/psi/abc123def456///'), 'abc123def456');
  assert.equal(extractSidFromPathname('/'), '');
});

test('disambiguateFileNames resolves duplicate filenames from dropped folders into safe flat names', () => {
  // Unique files keep their original names
  assert.deepEqual(
    disambiguateFileNames([], [
      { name: 'a.txt', fullPath: '/folder/a.txt' },
      { name: 'b.txt', fullPath: '/folder/b.txt' },
    ]),
    ['a.txt', 'b.txt']
  );

  // Duplicate filenames across subfolders get flattened folder prefixes without slashes
  assert.deepEqual(
    disambiguateFileNames([], [
      { name: 'report.pdf', fullPath: '/2025/q1/report.pdf' },
      { name: 'report.pdf', fullPath: '/2025/q2/report.pdf' },
    ]),
    ['2025 - q1 - report.pdf', '2025 - q2 - report.pdf']
  );

  // Same name without folder path gets numeric suffix
  assert.deepEqual(
    disambiguateFileNames(['photo.jpg'], [
      { name: 'photo.jpg' },
      { name: 'photo.jpg' },
    ]),
    ['photo (2).jpg', 'photo (3).jpg']
  );
});

test('photo and video previews use the media limit and skip one-time files', () => {
  const preview = (name, type, size = 3 << 20, retention = '3600') =>
    getPreviewType({ size, metadata: { name, type, retention } }, 128 << 20, 2 << 20);
  assert.equal(preview('large.JPG', 'image/jpeg'), 'image');
  assert.equal(preview('large.JPG', 'application/octet-stream'), 'image');
  assert.equal(preview('clip.AVI'), 'avi');
  assert.equal(preview('clip', 'Video/X-Msvideo; codecs=MJPG'), 'avi');
  assert.equal(preview('clip.mov', 'video/quicktime'), 'video');
  assert.equal(preview('clip.mp4', 'application/octet-stream'), 'video');
  assert.equal(preview('clip', 'video/webm'), 'video');
  assert.equal(preview('clip.AVI', 'video/x-msvideo', 129 << 20), false);
  assert.equal(preview('large.JPG', 'image/jpeg', 129 << 20), false);
  assert.equal(preview('clip.AVI', 'video/x-msvideo', 1024, 'one-time'), false);
  assert.equal(preview('photo.jpg', 'image/jpeg', 1024, 'one-time'), false);
  assert.equal(preview('notes', 'text/plain; charset=utf-8', 512), 'text');
  assert.equal(preview('notes.md', 'text/markdown'), false);
  assert.equal(preview('notes.md', 'text/markdown', 2 << 20), 'text');
});

test('hasThumbnail enables server thumbnails for raster photos and videos only', () => {
  const thumb = (name, type, size = 3 << 20, retention = '3600') =>
    hasThumbnail({ size, metadata: { name, type, retention } }, 128 << 20);
  assert.equal(thumb('photo.JPG', 'image/jpeg'), true);
  assert.equal(thumb('photo.png', 'application/octet-stream'), true);
  assert.equal(thumb('anim.webp', 'image/webp'), true);
  assert.equal(thumb('still.avif', 'image/avif'), true);
  assert.equal(thumb('clip.mp4', 'video/mp4'), true);
  assert.equal(thumb('clip.AVI', 'video/x-msvideo'), true);
  assert.equal(thumb('vector.svg', 'image/svg+xml'), false);
  assert.equal(thumb('fav.ico', 'image/x-icon'), false);
  assert.equal(thumb('notes.txt', 'text/plain'), false);
  assert.equal(thumb('doc.pdf', 'application/pdf'), false);
  assert.equal(thumb('huge.jpg', 'image/jpeg', 129 << 20), false);
  assert.equal(thumb('secret.jpg', 'image/jpeg', 1024, 'one-time'), false);
});

test('shouldFetchAsBlob buffers normal files and streams large ones', () => {
  assert.equal(shouldFetchAsBlob(0), true);
  assert.equal(shouldFetchAsBlob(3 * 1024 * 1024), true);
  assert.equal(shouldFetchAsBlob(BLOB_DOWNLOAD_LIMIT), true);
  assert.equal(shouldFetchAsBlob(BLOB_DOWNLOAD_LIMIT + 1), false);
  assert.equal(shouldFetchAsBlob(-1), false);
  assert.equal(shouldFetchAsBlob(NaN), false);
  assert.equal(shouldFetchAsBlob(Infinity), false);
  assert.equal(shouldFetchAsBlob(undefined), false);
});
