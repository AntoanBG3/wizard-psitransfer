'use strict';

// Shared by the download page and the file handler. A camera upload or a PUT
// may have only a filename. Only return known media types in response headers.
const formats = new Map([
  ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'],
  ['gif', 'image/gif'], ['webp', 'image/webp'], ['avif', 'image/avif'],
  ['bmp', 'image/bmp'], ['ico', 'image/x-icon'], ['svg', 'image/svg+xml'],
  ['mp4', 'video/mp4'], ['m4v', 'video/mp4'], ['mov', 'video/quicktime'],
  ['webm', 'video/webm'], ['ogv', 'video/ogg'], ['avi', 'video/x-msvideo'],
]);
const known = new Set(formats.values());

function mediaType({ type, name }) {
  const mime = typeof type === 'string' ? type.split(';')[0].trim().toLowerCase() : '';
  if (known.has(mime)) return mime;
  if (mime === 'video/avi' || mime === 'video/msvideo' || mime === 'application/x-troff-msvideo') {
    return 'video/x-msvideo';
  }
  const extension = /\.([a-z0-9]+)$/i.exec(name);
  return extension && formats.get(extension[1].toLowerCase());
}

module.exports = { mediaType };
