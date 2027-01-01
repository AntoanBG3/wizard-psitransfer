'use strict';

const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const { pipeline } = require('node:stream');
const { mediaType } = require('./media');
const { isSafeTusUploadId } = require('./utils');
const ffmpegSlots = require('./ffmpegSlots');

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

const MAX_QUEUED = 200;
const MAX_LISTENERS = 32;
const THUMB_MAX_DIM = 400;
const THUMB_CACHE_HEADER = 'private, max-age=300, no-transform';
const FAILURE_TTL_MS = 60_000;
const MAX_FAILED_CACHE = 500;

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
    // Re-check after publication in case deletion raced between access() and rename().
    try {
      await fsp.access(filePath);
    } catch {
      await fsp.unlink(thumbPath).catch(() => {});
    }
  } catch {
    await fsp.unlink(tmp).catch(() => {});
  }
}

function supportsThumbnail(metadata) {
  const media = mediaType(metadata);
  return Boolean(media && THUMB_FORMATS.has(media));
}

function thumbPreview(store, config) {
  const inFlight = new Map();
  const failedCache = new Map();
  let pendingJobs = 0;

  function hasRecentFailure(fid) {
    const expiresAt = failedCache.get(fid);
    if (!expiresAt) return false;
    if (expiresAt <= Date.now()) {
      failedCache.delete(fid);
      return false;
    }
    return true;
  }

  function recordFailure(fid) {
    if (failedCache.size >= MAX_FAILED_CACHE) {
      const now = Date.now();
      for (const [k, exp] of failedCache) {
        if (exp <= now) failedCache.delete(k);
      }
      if (failedCache.size >= MAX_FAILED_CACHE) {
        const oldest = failedCache.keys().next().value;
        if (oldest !== undefined) failedCache.delete(oldest);
      }
    }
    failedCache.set(fid, Date.now() + FAILURE_TTL_MS);
  }

  function cancelJob(job) {
    if (job.cancelled) return;
    job.cancelled = true;
    // Evict immediately so a fresh request never joins a dying conversion.
    if (inFlight.get(job.fid) === job) {
      inFlight.delete(job.fid);
    }
    if (job.cancelSlot) {
      job.cancelSlot();
      job.cancelSlot = null;
    }
    if (job.kill) {
      job.kill();
      job.kill = null;
    }
  }

  async function runJob(job) {
    const { filePath, thumbPath, media, baseFormat } = job;
    const slot = ffmpegSlots.acquire();
    job.cancelSlot = slot.cancel;
    const acquired = await slot.promise;
    job.cancelSlot = null;
    if (!acquired || job.cancelled || job.listeners.size === 0) {
      if (acquired) ffmpegSlots.release();
      return { status: 499 };
    }

    try {
      const format = media.startsWith('image/') && media !== 'image/avif'
        ? await sniffImageFormat(filePath, baseFormat)
        : baseFormat;
      if (job.cancelled || job.listeners.size === 0) {
        return { status: 499 };
      }

      const args = buildFfmpegArgs(format, filePath);
      return await new Promise(done => {
        let settled = false;
        const finish = result => {
          if (settled) return;
          settled = true;
          job.kill = null;
          done(result);
        };
        const child = execFile('ffmpeg', args, {
          encoding: 'buffer',
          timeout: 15000,
          killSignal: 'SIGKILL',
          maxBuffer: 2 * 1024 * 1024,
        }, (err, data) => {
          if (job.cancelled || job.listeners.size === 0) return finish({ status: 499 });
          if (err || !data || !data.length) {
            const status = err?.code === 'ENOENT' ? 503 : 422;
            if (status === 422) recordFailure(job.fid);
            return finish({ status });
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
    } finally {
      ffmpegSlots.release();
    }
  }

  function enqueue(fid, filePath, thumbPath, media, baseFormat, res) {
    if (res.closed) return null;
    let job = inFlight.get(fid);
    if (job && !job.cancelled) {
      if (job.listeners.size >= MAX_LISTENERS) return { busy: true };
    } else {
      if (pendingJobs >= MAX_QUEUED) return { busy: true };
      pendingJobs++;
      job = {
        fid,
        filePath,
        thumbPath,
        media,
        baseFormat,
        listeners: new Set(),
        cancelled: false,
        cancelSlot: null,
        kill: null,
        promise: null,
      };
      inFlight.set(fid, job);
      job.listeners.add(res);
      job.promise = runJob(job).finally(() => {
        pendingJobs--;
        if (inFlight.get(fid) === job) {
          inFlight.delete(fid);
        }
      });
    }

    job.listeners.add(res);
    res.on('close', () => {
      if (res.writableFinished) return;
      job.listeners.delete(res);
      if (job.listeners.size === 0) {
        cancelJob(job);
      }
    });
    return { promise: job.promise };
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
      return res.set('Cache-Control', THUMB_CACHE_HEADER)
        .set('X-Content-Type-Options', 'nosniff')
        .type('image/jpeg')
        .end();
    }

    if (hasRecentFailure(fid)) {
      return res.sendStatus(422);
    }

    const filePath = store.getFilename(fid);
    const thumbPath = filePath + '.thumb.jpg';

    try {
      const cached = await fsp.readFile(thumbPath);
      if (res.closed) return;
      if (cached.length > 0) {
        return res.set('Cache-Control', THUMB_CACHE_HEADER)
          .set('X-Content-Type-Options', 'nosniff')
          .type('image/jpeg')
          .send(cached);
      }
    } catch (e) {
      if (e.code !== 'ENOENT') {
        // Ignore corrupt/unreadable cache and regenerate.
      }
    }
    if (res.closed) return;

    const enqueued = enqueue(fid, filePath, thumbPath, media, baseFormat, res);
    if (!enqueued) return;
    if (enqueued.busy) {
      return res.set('Retry-After', '2').sendStatus(503);
    }

    const result = await enqueued.promise;
    if (res.closed) return;
    if (result.status !== 200) {
      return res.sendStatus(result.status === 499 ? 503 : result.status);
    }
    return res.set('Cache-Control', THUMB_CACHE_HEADER)
      .set('X-Content-Type-Options', 'nosniff')
      .type('image/jpeg')
      .send(result.data);
  };
}

thumbPreview.supportsThumbnail = supportsThumbnail;
module.exports = thumbPreview;
