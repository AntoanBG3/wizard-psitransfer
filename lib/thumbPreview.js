'use strict';

const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const { pipeline } = require('node:stream');
const { mediaType } = require('./media');
const { isSafeTusUploadId } = require('./utils');

// Strict allowlist of safe demuxers for thumbnail generation.
// Raster images read via pipe (no filesystem access for ffmpeg); container
// formats read the validated file path so ffmpeg can seek to moov/keyframes.
const THUMB_FORMATS = new Map([
  ['image/jpeg', { demuxer: 'jpeg_pipe', seekable: false }],
  ['image/png', { demuxer: 'png_pipe', seekable: false }],
  ['image/webp', { demuxer: 'webp_pipe', seekable: false }],
  ['image/gif', { demuxer: 'gif', seekable: false }],
  ['image/bmp', { demuxer: 'bmp_pipe', seekable: false }],
  ['image/avif', { demuxer: 'mov', seekable: true }],
  ['video/mp4', { demuxer: 'mov', seekable: true }],
  ['video/quicktime', { demuxer: 'mov', seekable: true }],
  ['video/webm', { demuxer: 'matroska', seekable: true }],
  ['video/ogg', { demuxer: 'ogg', seekable: true }],
  ['video/x-msvideo', { demuxer: 'avi', seekable: true }],
]);

const MAX_CONCURRENT = 2;
const MAX_QUEUED = 200;
const THUMB_MAX_DIM = 400;

async function sniffImageFormat(filePath, fallback) {
  let handle;
  try {
    handle = await fsp.open(filePath, 'r');
    const buf = Buffer.alloc(12);
    const { bytesRead } = await handle.read(buf, 0, 12, 0);
    if (bytesRead >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return { demuxer: 'jpeg_pipe', seekable: false };
    }
    if (bytesRead >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
      return { demuxer: 'png_pipe', seekable: false };
    }
    if (bytesRead >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      return { demuxer: 'webp_pipe', seekable: false };
    }
    if (bytesRead >= 6 && (buf.toString('ascii', 0, 6) === 'GIF87a' || buf.toString('ascii', 0, 6) === 'GIF89a')) {
      return { demuxer: 'gif', seekable: false };
    }
    if (bytesRead >= 2 && buf[0] === 0x42 && buf[1] === 0x4d) {
      return { demuxer: 'bmp_pipe', seekable: false };
    }
  } catch {
    // Fall through to metadata-based format.
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
  return fallback;
}

function buildFfmpegArgs(format, filePath) {
  const protocol = format.seekable ? 'file' : 'pipe';
  const input = format.seekable ? filePath : 'pipe:0';
  return [
    '-loglevel', 'error',
    '-max_alloc', '67108864',
    '-protocol_whitelist', protocol,
    '-f', format.demuxer,
    '-threads', '1',
    '-max_pixels', '67108864',
    '-i', input,
    '-map', '0:v:0',
    '-frames:v', '1',
    '-map_metadata', '-1',
    '-vf', `scale=w='min(iw,${THUMB_MAX_DIM})':h='min(ih,${THUMB_MAX_DIM})':force_original_aspect_ratio=decrease,format=yuvj420p`,
    '-f', 'image2pipe',
    '-vcodec', 'mjpeg',
    '-q:v', '5',
    'pipe:1',
  ];
}

async function writeCache(filePath, thumbPath, data) {
  const tmp = `${thumbPath}.${randomUUID()}.tmp`;
  try {
    await fsp.writeFile(tmp, data);
    // Avoid leaving an orphan thumbnail if the source file was removed while encoding.
    await fsp.access(filePath);
    await fsp.rename(tmp, thumbPath);
  } catch {
    await fsp.unlink(tmp).catch(() => {});
  }
}

function supportsThumbnail(metadata) {
  const media = mediaType(metadata);
  return Boolean(media && THUMB_FORMATS.has(media));
}

function thumbPreview(store, config) {
  let running = 0;
  const queue = [];
  const inFlight = new Map();

  function drain() {
    while (running < MAX_CONCURRENT && queue.length > 0) {
      const job = queue.shift();
      if (job.listeners.size === 0) {
        inFlight.delete(job.fid);
        job.resolve({ status: 499 });
        continue;
      }
      running++;
      runJob(job).finally(() => {
        running--;
        inFlight.delete(job.fid);
        drain();
      });
    }
  }

  async function runJob(job) {
    const { filePath, thumbPath, media, baseFormat } = job;
    const format = media.startsWith('image/') && media !== 'image/avif'
      ? await sniffImageFormat(filePath, baseFormat)
      : baseFormat;
    if (job.listeners.size === 0) {
      job.resolve({ status: 499 });
      return;
    }
    const args = buildFfmpegArgs(format, filePath);
    await new Promise(done => {
      let settled = false;
      const finish = result => {
        if (settled) return;
        settled = true;
        job.kill = null;
        job.resolve(result);
        done();
      };
      const child = execFile('ffmpeg', args, {
        encoding: 'buffer',
        timeout: 15000,
        killSignal: 'SIGKILL',
        maxBuffer: 2 * 1024 * 1024,
      }, (err, data) => {
        if (job.listeners.size === 0) return finish({ status: 499 });
        if (err || !data || !data.length) {
          return finish({ status: err?.code === 'ENOENT' ? 503 : 422 });
        }
        writeCache(filePath, thumbPath, data).finally(() => {
          finish({ status: 200, data });
        });
      });
      job.kill = () => {
        try { child.kill('SIGKILL'); } catch {}
      };
      if (!format.seekable) {
        pipeline(fs.createReadStream(filePath), child.stdin, err => {
          if (err && err.code !== 'EPIPE') {
            try { child.kill('SIGKILL'); } catch {}
          }
        });
      }
    });
  }

  function enqueue(fid, filePath, thumbPath, media, baseFormat, res) {
    let job = inFlight.get(fid);
    if (!job) {
      if (queue.length >= MAX_QUEUED) {
        return null;
      }
      let resolve;
      const promise = new Promise(r => { resolve = r; });
      job = { fid, filePath, thumbPath, media, baseFormat, listeners: new Set(), resolve, promise, kill: null };
      inFlight.set(fid, job);
      queue.push(job);
    }
    job.listeners.add(res);
    res.on('close', () => {
      if (res.writableFinished) return;
      job.listeners.delete(res);
      if (job.listeners.size === 0 && job.kill) {
        job.kill();
      }
    });
    drain();
    return job.promise;
  }

  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store, no-transform');
    const { fid } = req.params;
    if (!isSafeTusUploadId(fid)) return res.sendStatus(404);

    let info;
    try {
      info = await store.info(fid);
    } catch (e) {
      if (e && e.status === 404) return res.sendStatus(404);
      throw e;
    }
    if (res.closed) return;

    const media = mediaType(info.metadata);
    const baseFormat = media && THUMB_FORMATS.get(media);
    if (info.isPartial || info.metadata.retention === 'one-time' ||
        info.size > config.maxPreviewSize || !baseFormat) {
      return res.sendStatus(404);
    }
    if (req.method === 'HEAD') {
      return res.set('Cache-Control', 'private, max-age=86400, no-transform')
        .set('X-Content-Type-Options', 'nosniff')
        .type('image/jpeg')
        .end();
    }

    const filePath = store.getFilename(fid);
    const thumbPath = filePath + '.thumb.jpg';

    try {
      const cached = await fsp.readFile(thumbPath);
      if (res.closed) return;
      if (cached.length > 0) {
        return res.set('Cache-Control', 'private, max-age=86400, no-transform')
          .set('X-Content-Type-Options', 'nosniff')
          .type('image/jpeg')
          .send(cached);
      }
    } catch (e) {
      if (e.code !== 'ENOENT') {
        // Ignore corrupt/unreadable cache and regenerate.
      }
    }

    const pending = enqueue(fid, filePath, thumbPath, media, baseFormat, res);
    if (!pending) {
      return res.set('Retry-After', '2').sendStatus(503);
    }

    const result = await pending;
    if (res.closed) return;
    if (result.status !== 200) {
      return res.sendStatus(result.status === 499 ? 503 : result.status);
    }
    return res.set('Cache-Control', 'private, max-age=86400, no-transform')
      .set('X-Content-Type-Options', 'nosniff')
      .type('image/jpeg')
      .send(result.data);
  };
}

thumbPreview.supportsThumbnail = supportsThumbnail;
module.exports = thumbPreview;
