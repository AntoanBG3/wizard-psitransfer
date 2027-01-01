'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const { pipeline } = require('node:stream');
const { mediaType } = require('./media');
const { isSafeTusUploadId } = require('./utils');
const ffmpegSlots = require('./ffmpegSlots');

// Camera AVIs rarely play in a browser. Decode just the requested clip from
// stdin, without giving the demuxer access to paths or network protocols.
const args = [
  '-loglevel', 'error', '-max_alloc', '67108864', '-protocol_whitelist', 'pipe',
  '-f', 'avi', '-threads', '1', '-max_pixels', '16777216', '-i', 'pipe:0',
  '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1', '-t', '60',
  '-vf', "scale=w='min(iw,1280)':h='min(ih,720)':force_original_aspect_ratio=decrease:force_divisible_by=2",
  '-c:v', 'libx264', '-threads', '1', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
  '-crf', '24', '-maxrate', '1500k', '-bufsize', '3000k', '-c:a', 'aac', '-ac', '2', '-b:a', '96k',
  '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1',
];

module.exports = function aviPreview(store, config) {
  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store, no-transform');
    const { fid } = req.params;
    if (!isSafeTusUploadId(fid)) return res.sendStatus(404);
    const info = await store.info(fid);
    if (res.closed) return;
    if (info.isPartial || info.metadata.retention === 'one-time' ||
        info.size > config.maxPreviewSize || mediaType(info.metadata) !== 'video/x-msvideo') {
      return res.sendStatus(404);
    }
    if (req.method === 'HEAD') return res.type('video/mp4').end();
    if (!ffmpegSlots.tryAcquire()) return res.set('Retry-After', '5').sendStatus(503);

    const child = execFile('ffmpeg', args, {
      encoding: 'buffer', timeout: 30000, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024,
    }, (err, data) => {
      ffmpegSlots.release();
      if (res.closed) return;
      if (err || !data.length) return res.sendStatus(err?.code === 'ENOENT' ? 503 : 422);
      res.set('X-Content-Type-Options', 'nosniff').type('video/mp4').send(data);
    });
    res.on('close', () => {
      if (!res.writableFinished) child.kill('SIGKILL');
    });
    // The encoder closes stdin early for clips longer than a minute.
    pipeline(fs.createReadStream(store.getFilename(fid)), child.stdin, err => {
      if (err && err.code !== 'EPIPE') child.kill('SIGKILL');
    });
  };
};
