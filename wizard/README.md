# Technical notes

How [wizard-psitransfer](https://github.com/AntoanBG3/wizard-psitransfer) is put together. It is based on [PsiTransfer](https://github.com/psi-4ward/psitransfer) by Christoph Wiechert, called upstream below, but is developed separately. Nothing is merged from upstream automatically.

## Features and Fixes

### Core Additions

- **Admin bucket and file management** (upstream [#391](https://github.com/psi-4ward/psitransfer/pull/391)): Adds `DELETE /admin/:sid` and `DELETE /admin/:sid/:key`, open/copy share-link buttons, and per-file/per-bucket download counters persisted in metadata. The routes added here (`PUT` uploads, self-delete, invites, and admin deletion) live in `lib/wizardRoutes.js`, apart from upstream's `lib/endpoints.js`.
- **Direct HTTP `PUT` upload API** (upstream [#392](https://github.com/psi-4ward/psitransfer/pull/392)): Streams `PUT /:filename` and `PUT /files/:filename` directly to storage with live byte-limit enforcement, `X-Retention`, `X-Bucket-Password`, `X-Comment`, `X-Sid`, `X-Lock`, `X-Passwd`, `X-Invite-Token`, and JSON/plain-text output.
- **Uploader self-delete links** (upstream [#392](https://github.com/psi-4ward/psitransfer/pull/392)): Issues a 24-byte random delete token on bucket creation (storing only its SHA-256 hash). `GET /delete/:sid/:token` renders a confirmation page (`public/pug/delete.pug`) so link previewers cannot trigger deletion; `POST` and `DELETE` execute removal.
- **Upload invite links** (upstream [#392](https://github.com/psi-4ward/psitransfer/pull/392)): `lib/invites.js` persists revocable invite tokens in `<uploadDir>/.invites.json` with expiration, use limits, and optional per-invite `maxFileSize`, `maxBucketSize`, and `retention` caps.
- **Spoken-friendly link names**: The upload page includes an optional Link Name field (`snimki-more` is canonicalized and stored as `/snimkimore`, and visiting `/snimki-more` redirects to `/snimkimore`). Canonical bucket IDs strip hyphens, underscores, spaces, and case. Because human-chosen names can be guessed, the server requires a download password, caps retention at `one-time` or `<= 86400` seconds, reserves system routes (`admin`, `files`, `app`, `assets`, `config`, `lang`, `invites`, `delete`), and requires matching the existing bucket password to join a taken name.
- **Unicode download passwords**: Non-ASCII passwords are sent UTF-8 base64-encoded in `x-download-pass-b64` so browser header restrictions never break decryption while keeping stored hashes backward-compatible.
- **Preview and UI bug fixes** (upstream [#390](https://github.com/psi-4ward/psitransfer/pull/390), [#392](https://github.com/psi-4ward/psitransfer/pull/392)): Restricts text previews to real text/XML/JSON MIME types (fixing Office OpenXML `.docx`/`.xlsx`/`.pptx` misdetection), serves safe sandboxed `image/svg+xml` previews, parses bucket IDs from `document.location.pathname` (fixing query parameters and trailing slashes), hides archive buttons on single-file buckets, prevents password-manager autofill on `#bucketPassword`, fixes `baseUrl`/`uploadAppPath` path joining, fixes `/admin` `NaN` size totals, disambiguates duplicate folder-drop filenames, displays configured size limits, adds a `beforeunload` guard during active uploads, and adds an upload cancel button.
- **Event log and daily totals**: `lib/logger.js` writes one safe line per event, `lib/totals.js` keeps anonymous counts per day, and `lib/events.js` is the one place the routes, store, and db report to. Ids appear only as keyed hashes. See [docs/configuration.md](../docs/configuration.md#event-log).
- **Native `fs.promises`** (upstream [#389](https://github.com/psi-4ward/psitransfer/pull/389)): Removes the deprecated `fs-promise` package.

### Security Hardening

Tracked in upstream PRs [#381](https://github.com/psi-4ward/psitransfer/pull/381), [#385](https://github.com/psi-4ward/psitransfer/pull/385), [#386](https://github.com/psi-4ward/psitransfer/pull/386), [#387](https://github.com/psi-4ward/psitransfer/pull/387), and [#388](https://github.com/psi-4ward/psitransfer/pull/388):

- Argon2id bucket password hashing with bounded concurrent verifications (`PasswordBusyError` -> `429`) and per-IP failed-attempt rate limiting.
- Strict `Upload-Length` validation, flat-archive safe basename enforcement, Tus metadata key allowlisting, password-hash stripping from `HEAD`/JSON responses, and `Object.create(null)` bucket maps to prevent prototype collisions.
- Atomic one-time file claiming (`db.claim`/`db.release`) with non-consuming `HEAD` support and safe cleanup on aborted archive downloads.
- Strict parsing for boolean, `false`-disabling, and `trustProxy` environment variables, plus `method-override` ordering ahead of auth/security checks.

## Performance Optimizations

Measured against the stock upstream build (see `tests/integration/wizard-perf.test.js`):

- **Versioned immutable assets** (`lib/assetVersion.js`): Serves static files under `app/~<hash>/` and `assets/~<hash>/` with `Cache-Control: public, max-age=31536000, immutable` so browsers and CDNs cache them across visits instead of revalidating on every request.
- **Inlined initial page state (`PSITRANSFER_PRELOAD`)**: Upload and download HTML responses embed translations, configuration, or public bucket file lists directly, eliminating the initial XHR round-trips for `lang.json`, `config.json`, and `<sid>.json`. At 80 ms RTT (medians of 5 loads): upload page improved from 386 ms to 297 ms (first visit) and 190 ms to 118 ms (repeat) in Chromium, and 904 ms to 298 ms / 308 ms to 124 ms in WebKit.
- **In-memory pre-compressed static files**: Static assets are compressed once at startup (Brotli 11, Gzip 9) instead of per request, and webpack targets ES2020 with lazy-loaded QR generation (reducing upload wire size from 83.3 KB to 62.9 KB and download from 54.7 KB to 45.2 KB).
- **Early Hints**: Emits `Link` preload headers on HTML pages so reverse proxies and CDNs supporting HTTP `103` can push assets before the HTML arrives.
- **Instant password prompts**: Skips brute-force delays and Argon2 hashing when no password header is sent (~3 ms vs ~530 ms to show the password prompt) and verifies multi-file buckets once per unique hash.
- **Smart archive compression** (`lib/compressible.js`): ZIP downloads store known compressed media/archives and sample-tested incompressible files (`>= 1 MB`) without re-deflating; `.tar.gz` downloads drop to gzip level 0 when most bytes are incompressible and use gzip level 4 with 1 MB zlib chunks otherwise. On a 256 MB incompressible `.bin`, ZIP time dropped from 25.6 s to 0.65 s and `.tar.gz` from 6.8 s to 0.5 s.
- **Adaptive Tus upload chunks**: Scales chunk sizes dynamically from 5 MB up to 50 MB based on measured throughput (~20 s per chunk), backing off automatically if an upstream proxy returns `413`.
- **Many small files**: The upload page draws each file in its own component and shows progress five times a second instead of on every event, `passwordHash.js` checks a bucket's password once per upload instead of once per file, and archives read small files with small buffers. In headless Chromium at 50 Mbit/s and 40 ms RTT, uploading 500 files of 100 KB went from 32.4 s to 9.1 s. On loopback, 200 files of 20 KB with a password went from 4.0 s to 0.3 s, and a ZIP of 2000 files of 10 KB from 2.6 s to about 1.7 s.
- **Storage disk wake-up** (`lib/wakeStorage.js`): Performs a small debounced write+fsync (at most once per minute) when upload or download pages are opened so sleeping HDDs spin up before the file transfer begins.

## Win98 Theme

- `public/assets/styles.css` maps the Bootstrap 3 classes used by the original Vue components onto vendored [98.css](https://github.com/jdan/98.css) (`public/assets/98/`). Layout and typography use `rem` sizing with Tahoma (`0.875rem`) for crisp scaling on large and high-DPI displays.
- `public/pug/` wraps each page in a single window (`partials/window.pug`) with a status bar and Help dialog (`partials/footer.pug`).
- Icons are inline SVG from `app/src/common/Icon.js`. Their paths are Font Awesome Free 5 shapes in `icons.js`, and the `fa-*` classes are in `styles.css`.

## Docker Image and CI Workflow

`.github/workflows/wizard.yml` runs on pull requests, on every push to `main`, weekly on Monday, and via `workflow_dispatch`. The weekly run rebuilds the same code on the newest build of its Node image. A pull request, or a manual run on another branch, stops after step 1, so it checks a branch without deploying it.

A push to `main` skips the backend tests when a pull request's run passed in the last 3 days with exactly the same files. The image is still built.

1. Runs the backend unit and integration test suite (`npm test`) on the runner, then builds the multi-stage `Dockerfile` (which runs `npm test && npm run build` for the Vue frontend).
2. Publishes `ghcr.io/antoanbg3/wizard-psitransfer:wizard` alongside an immutable rollback tag `ghcr.io/antoanbg3/wizard-psitransfer:<sha7>`.
3. Runs a `deploy` job on the self-hosted `wizard` runner to update `transfer.peychev.uk`, tagging the previous image as `rollback/psitransfer:pre-<tag>`, verifying `/robots.txt`, and rolling back automatically on failure.

### Taking a change from upstream

The last upstream commit merged here is `99a6b85`. To see what came after it and take one commit, on a branch:

```bash
git fetch --no-tags https://github.com/psi-4ward/psitransfer.git master
git log --oneline 99a6b85..FETCH_HEAD
git cherry-pick -x <sha>
```

`-x` notes the original commit in the message. Upstream's own workflows were removed here, so leave out any changes to them. Then open a pull request as usual.

## Local development

Use Node.js 24.11+ or 26.15.1 or later and FFmpeg for media previews. From the repository root, build the Vue bundles and start a local server.

```sh
npm ci --prefix app
npm run build --prefix app
npm ci
PSITRANSFER_IFACE=127.0.0.1 npm start
```

Open [localhost:3000](http://localhost:3000/). Run `npm test` for the backend and `npm test --prefix app` for the frontend. The [static demo](../demo/README.md) has a separate build.

## Changes Offered to PsiTransfer

Fixes and features that don't depend on the theme were also submitted to the original project, [psi-4ward/psitransfer](https://github.com/psi-4ward/psitransfer):

- Performance: [#377](https://github.com/psi-4ward/psitransfer/pull/377), [#378](https://github.com/psi-4ward/psitransfer/pull/378), [#379](https://github.com/psi-4ward/psitransfer/pull/379), [#380](https://github.com/psi-4ward/psitransfer/pull/380)
- Security and hardening: [#381](https://github.com/psi-4ward/psitransfer/pull/381), [#385](https://github.com/psi-4ward/psitransfer/pull/385), [#386](https://github.com/psi-4ward/psitransfer/pull/386), [#387](https://github.com/psi-4ward/psitransfer/pull/387), [#388](https://github.com/psi-4ward/psitransfer/pull/388)
- Features and bug fixes: [#389](https://github.com/psi-4ward/psitransfer/pull/389), [#390](https://github.com/psi-4ward/psitransfer/pull/390), [#391](https://github.com/psi-4ward/psitransfer/pull/391), [#392](https://github.com/psi-4ward/psitransfer/pull/392)

## License

PsiTransfer and the changes made here are licensed under BSD-2-Clause ([LICENSE](../LICENSE)). Vendored `98.css` is licensed under MIT ([public/assets/98/LICENSE](../public/assets/98/LICENSE)). Icons in `app/src/common/icons.js` are from Font Awesome Free 5 by Fonticons, Inc., licensed under CC BY 4.0.
