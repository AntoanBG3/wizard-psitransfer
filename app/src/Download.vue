<template lang="pug">
  .download-app(:class="{ 'has-selection': selectedCount > 0 }")
    a.btn.btn-sm.btn-info.btn-new-session(@click='newSession()', :title='$root.lang.newUpload')
      icon.fa-fw(name="cloud-upload-alt")
      span.hidden-xs  {{ $root.lang.newUpload }}
    .alert.alert-danger(v-show="error", role="alert")
      strong
        icon.fa-fw(name="exclamation-triangle")
        |  {{ error }}
    .well(v-if='needsPassword')
      h3 {{ $root.lang.password }}
      .form-group
        input.form-control(type='password', v-model='password', @keyup.enter='password.length && fetchBucket()' autofocus)
      p.text-danger(v-show='passwordWrong')
        strong {{ $root.lang.accessDenied }}
      |
      button.decrypt.btn.btn-primary(:disabled='password.length<1', @click='fetchBucket()')
        icon.fa-fw(name="key")
        |  {{ $root.lang.decrypt }}
    .panel.panel-primary(v-if='!needsPassword && !loading')
      .panel-heading
        strong {{ $root.lang.files }}
        span.files-summary(v-if="files.length")  ({{ files.length }} &middot; {{ humanFileSize(totalSize) }})
      .panel-body
        .download-toolbar(v-if="files.length > 1")
          .download-toolbar-actions(v-if="downloadsAvailable")
            button.btn.btn-sm.btn-default.btn-download-all(
              type="button"
              @click="downloadAll('zip')"
              :title="$root.lang.zipDownload"
            )
              icon.fa-fw(name="download")
              span  {{ $root.lang.downloadAll }} (ZIP)
            button.btn.btn-sm.btn-default.btn-download-targz(
              type="button"
              @click="downloadAll('tar.gz')"
              :title="$root.lang.tarGzDownload"
            )
              span tar.gz
          .download-toolbar-select(v-if="selectableFiles.length > 1")
            button.btn.btn-sm.btn-default(
              type="button"
              @click="toggleSelectAll()"
            )
              icon.fa-fw(name="check", v-if="allSelected")
              span {{ allSelected ? $root.lang.clearSelection : $root.lang.selectAll }}

        .file-grid-wrap
          .file-grid
            .file-card(
              v-for='file in files',
              :key='file.key || file.url',
              :class="{ 'is-selected': file.selected, 'is-downloaded': file.downloaded, 'is-unavailable': !isSelectable(file), 'is-previewable': !!file.previewType }"
            )
              .file-thumb
                button.file-thumb-hit(
                  type="button"
                  :disabled="!isSelectable(file)"
                  :aria-label="cardLabel(file)"
                  @click="onCardClick(file)"
                )
                  img.file-thumb-img(
                    v-if="file.thumbSrc && !file.thumbFailed"
                    :src="file.thumbSrc"
                    :alt="file.metadata.name"
                    loading="lazy"
                    decoding="async"
                    @error="onThumbError(file)"
                  )
                  file-icon.file-thumb-icon(v-else, :file="file")
                  span.file-video-badge(
                    v-if="file.previewType === 'video' || file.previewType === 'avi'"
                    aria-hidden="true"
                  )
                    icon(name="play")
                button.file-select-btn(
                  v-if="files.length > 1 && isSelectable(file)"
                  type="button"
                  :class="{ checked: file.selected }"
                  :aria-pressed="file.selected ? 'true' : 'false'"
                  :aria-label="selectLabel(file)"
                  @click.stop="toggleSelect(file)"
                )
                  span.file-select-box(aria-hidden="true")
                    icon(name="check", v-if="file.selected")
                span.file-done-badge(
                  v-if="file.downloaded"
                  :title="$root.lang.downloaded"
                  aria-hidden="true"
                )
                  icon(name="check")

              .file-meta
                .file-info(@click="isSelectable(file) && onCardClick(file)")
                  .file-name(:title="file.metadata.name") {{ file.metadata.name }}
                  .file-sub
                    span.file-status(v-if="file.isPartial") {{ $root.lang.uploadInProgress || 'Uploading…' }}
                    span.file-size(v-else-if="isFinite(file.size)") {{ humanFileSize(file.size) }}
                    span.file-comment(v-if="file.metadata.comment", :title="file.metadata.comment")  &middot; {{ file.metadata.comment }}
                button.btn.btn-sm.btn-default.file-dl-btn(
                  type="button"
                  :disabled="file.downloading || !isSelectable(file)"
                  :title="file.downloaded ? $root.lang.downloaded : $root.lang.download"
                  :aria-label="downloadLabel(file)"
                  @click.stop="download(file)"
                )
                  icon(name="spinner", spin, v-if="file.downloading")
                  icon.text-success(name="check", v-else-if="file.downloaded")
                  icon(name="download", v-else)

    .selection-bar.window(v-if="!needsPassword && !loading && selectedCount > 0", role="region", aria-label="Selected files")
      .selection-bar-inner
        .selection-count
          strong {{ selectedCount }} {{ $root.lang.selected }}
          span.selection-size(v-if="selectedTotalSize > 0")  ({{ humanFileSize(selectedTotalSize) }})
        .selection-actions.btn-group
          button.btn.btn-sm.btn-default(
            type="button"
            v-if="canShareSelection"
            :disabled="sharing"
            @click="shareSelected()"
          )
            icon.fa-fw(name="spinner", spin, v-if="sharing")
            icon.fa-fw(name="share-square", v-else)
            span  {{ pendingShareReady ? $root.lang.tapToSave : $root.lang.shareOrSave }}
          button.btn.btn-sm.btn-primary.btn-download-selected(
            type="button"
            :disabled="bulkDownloading"
            @click="downloadSelected('zip')"
          )
            icon.fa-fw(name="spinner", spin, v-if="bulkDownloading")
            icon.fa-fw(name="download", v-else)
            span  {{ selectedCount === 1 ? $root.lang.download : $root.lang.download + ' ZIP' }}
          button.btn.btn-sm.btn-default(
            type="button"
            :title="$root.lang.clearSelection"
            @click="clearSelection()"
          )
            icon(name="times")

    iframe.hidden-download-frame(ref="downloadFrame", name="psitransfer-dl-frame", aria-hidden="true", tabindex="-1")

    preview-modal(
      :preview="preview"
      :files="previewFiles"
      :selectable="selectableFiles.length > 1"
      :can-share-files="canShareFiles"
      :sharing="sharing"
      :pending-share-key="pendingShareKey"
      :error="error"
      @close="preview=false"
      @download="download"
      @toggle-select="toggleSelect"
      @share="shareSingle"
    )

</template>


<script>
  "use strict";

  import FileIcon from './common/FileIcon.vue';
  import PreviewModal from './Download/PreviewModal.vue';
  import {
    BLOB_DOWNLOAD_LIMIT,
    getPreviewType,
    hasThumbnail,
    shouldFetchAsBlob,
    extractSidFromPathname,
  } from './common/previewType.js';

  import 'vue-awesome/icons/cloud-upload-alt';
  import 'vue-awesome/icons/exclamation-triangle';
  import 'vue-awesome/icons/check';
  import 'vue-awesome/icons/download';
  import 'vue-awesome/icons/key';
  import 'vue-awesome/icons/spinner';
  import 'vue-awesome/icons/play';
  import 'vue-awesome/icons/share-square';
  import 'vue-awesome/icons/times';

  const MAX_SHARE_FILES = 25;
  const BLOB_REVOKE_MS = 15000;
  const THUMB_RETRY_MS = 1500;
  const PARTIAL_POLL_MS = 3000;

  function triggerDirectDownload(url, filename) {
    const aEl = document.createElement('a');
    aEl.href = url;
    if (filename) aEl.download = filename;
    aEl.style.display = 'none';
    document.body.appendChild(aEl);
    aEl.click();
    document.body.removeChild(aEl);
  }

  async function mapConcurrent(items, limit, controller, fn) {
    const results = new Array(items.length);
    let next = 0;
    let firstError = null;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        if (controller.signal.aborted) {
          throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
        }
        const i = next++;
        try {
          results[i] = await fn(items[i], i);
        } catch (err) {
          if (!firstError) firstError = err;
          controller.abort();
          throw err;
        }
      }
    });
    await Promise.allSettled(workers);
    if (firstError) throw firstError;
    if (controller.signal.aborted) {
      throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
    }
    return results;
  }

  function encodePasswordHeaders(password) {
    if (!password) return {};
    if (/^[\x20-\x7e]*$/.test(password)) {
      return { 'x-download-pass': password };
    }
    const bytes = new TextEncoder().encode(password);
    return { 'x-download-pass-b64': btoa(String.fromCharCode(...bytes)) };
  }

  export default {
    name: 'app',
    components: { FileIcon, PreviewModal },
    data () {
      return {
        files: [],
        sid: extractSidFromPathname(document.location.pathname),
        baseURI: this.$root.baseURI,
        passwordWrong: false,
        needsPassword: false,
        loading: true,
        password: '',
        content: '',
        error: '',
        config: {},
        archiveToken: '',
        preview: false,
        bulkDownloading: false,
        sharing: false,
        canShareFiles: false,
        inFlightBlobBytes: 0,
        pendingShareFiles: null,
        pendingShareKey: '',
        pendingShareSnapshot: null,
      };
    },

    computed: {
      hasOneTimeFiles: function() {
        return this.files.some(f => this.isOneTime(f));
      },
      selectableFiles: function() {
        return this.files.filter(f => this.isSelectable(f));
      },
      downloadsAvailable: function() {
        if (!this.archiveToken) return false;
        if (this.files.some(f => f.isPartial)) return false;
        return this.selectableFiles.length > 1;
      },
      previewFiles: function() {
        return this.files.filter(f => !!f.previewType && !f.isPartial && !f.consumed);
      },
      totalSize: function() {
        return this.files.reduce((sum, f) => sum + (this.isFinite(f.size) ? f.size : 0), 0);
      },
      selectedFiles: function() {
        return this.files.filter(f => f.selected && this.isSelectable(f));
      },
      selectedCount: function() {
        return this.selectedFiles.length;
      },
      allSelected: function() {
        return this.selectableFiles.length > 0 && this.selectedCount === this.selectableFiles.length;
      },
      selectedTotalSize: function() {
        return this.selectedFiles.reduce((sum, f) => sum + (this.isFinite(f.size) ? f.size : 0), 0);
      },
      selectionKey: function() {
        return 'multi:' + this.selectedFiles.map(f => f.key || f.url).join(',');
      },
      pendingShareReady: function() {
        return Boolean(this.pendingShareFiles && this.pendingShareKey === this.selectionKey);
      },
      canShareSelection: function() {
        if (!this.canShareFiles) return false;
        if (this.selectedCount === 0 || this.selectedCount > MAX_SHARE_FILES) return false;
        if (this.selectedTotalSize > BLOB_DOWNLOAD_LIMIT) return false;
        return this.selectedFiles.every(f =>
          !this.isOneTime(f) && (f.previewType === 'image' || f.previewType === 'video')
        );
      },
    },

    created() {
      this._blobUrls = new Set();
      this._timers = new Set();
      this._shareAbort = null;
      this._partialPollId = null;
      this._oneTimeRefreshId = null;
    },

    mounted() {
      try {
        const isTouch = Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
        if (isTouch && typeof navigator !== 'undefined' &&
            typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
          const sample = new File([''], 'photo.jpg', { type: 'image/jpeg' });
          this.canShareFiles = Boolean(navigator.canShare({ files: [sample] }));
        }
      } catch {
        this.canShareFiles = false;
      }
    },

    beforeDestroy() {
      if (this._shareAbort) this._shareAbort.abort();
      this._timers.forEach(id => clearTimeout(id));
      this._timers.clear();
      this._blobUrls.forEach(url => URL.revokeObjectURL(url));
      this._blobUrls.clear();
    },

    methods: {
      isOneTime(file) {
        return Boolean(file && file.metadata && file.metadata.retention === 'one-time');
      },

      isSelectable(file) {
        return Boolean(file && !file.isPartial && !file.consumed);
      },

      schedulePartialPoll() {
        if (this._partialPollId) return;
        if (!this.files.some(f => f.isPartial && !f.consumed)) return;
        this._partialPollId = this.scheduleTimer(async () => {
          this._partialPollId = null;
          await this.refreshBucketMetadata();
          if (this.files.some(f => f.isPartial && !f.consumed)) {
            this.schedulePartialPoll();
          }
        }, PARTIAL_POLL_MS);
      },

      scheduleOneTimeRefresh(attemptsLeft = 4) {
        if (this._oneTimeRefreshId) return;
        const prevToken = this.archiveToken;
        this._oneTimeRefreshId = this.scheduleTimer(async () => {
          this._oneTimeRefreshId = null;
          await this.refreshBucketMetadata();
          if (attemptsLeft > 1 && this.archiveToken && this.archiveToken === prevToken) {
            this.scheduleOneTimeRefresh(attemptsLeft - 1);
          }
        }, 2000);
      },

      scheduleTimer(fn, ms) {
        const id = setTimeout(() => {
          this._timers.delete(id);
          fn();
        }, ms);
        this._timers.add(id);
        return id;
      },

      triggerBlobDownload(blob, filename) {
        const blobUrl = URL.createObjectURL(blob);
        this._blobUrls.add(blobUrl);
        const aEl = document.createElement('a');
        aEl.href = blobUrl;
        aEl.download = filename;
        aEl.style.display = 'none';
        document.body.appendChild(aEl);
        aEl.click();
        document.body.removeChild(aEl);
        this.scheduleTimer(() => {
          URL.revokeObjectURL(blobUrl);
          this._blobUrls.delete(blobUrl);
        }, BLOB_REVOKE_MS);
      },

      canBufferBytes(bytes) {
        return shouldFetchAsBlob(bytes) && (this.inFlightBlobBytes + bytes <= BLOB_DOWNLOAD_LIMIT);
      },

      archiveUrl(format) {
        return this.$root.baseURI + '/files/' + this.sid + '++' + this.archiveToken + '.' + format;
      },

      cardLabel(file) {
        const name = file.metadata.name || '';
        if (file.isPartial) return `${name} (${this.$root.lang.uploadInProgress || 'Uploading'})`;
        if (this.selectedCount > 0) return `${this.$root.lang.select || 'Select'} ${name}`;
        if (file.previewType) return `${this.$root.lang.preview || 'Preview'} ${name}`;
        return `${this.$root.lang.download || 'Download'} ${name}`;
      },

      selectLabel(file) {
        return `${this.$root.lang.select || 'Select'} ${file.metadata.name || ''}`;
      },

      downloadLabel(file) {
        return `${this.$root.lang.download || 'Download'} ${file.metadata.name || ''}`;
      },

      onThumbError(file) {
        if (file.thumbRetries < 1 && file.thumbUrl) {
          file.thumbRetries += 1;
          file.thumbSrc = '';
          this.scheduleTimer(() => {
            if (!file.thumbFailed) {
              file.thumbSrc = `${file.thumbUrl}?r=${file.thumbRetries}`;
            }
          }, THUMB_RETRY_MS);
          return;
        }
        file.thumbFailed = true;
      },

      clearPendingShare(abortActive = false) {
        if (abortActive && this._shareAbort) {
          this._shareAbort.abort();
          this._shareAbort = null;
        }
        this.pendingShareFiles = null;
        this.pendingShareKey = '';
        this.pendingShareSnapshot = null;
      },

      onCardClick(file) {
        if (!this.isSelectable(file)) return;
        if (this.selectedCount > 0) {
          this.toggleSelect(file);
          return;
        }
        if (file.previewType) {
          this.preview = file;
          return;
        }
        this.download(file);
      },

      toggleSelect(file) {
        if (!this.isSelectable(file)) return;
        file.selected = !file.selected;
        this.clearPendingShare(true);
      },

      toggleSelectAll() {
        const next = !this.allSelected;
        this.files.forEach(f => {
          f.selected = next && this.isSelectable(f);
        });
        this.clearPendingShare(true);
      },

      clearSelection() {
        this.files.forEach(f => { f.selected = false; });
        this.clearPendingShare(true);
      },

      async refreshBucketMetadata() {
        try {
          const res = await fetch(this.sid + '.json', {
            headers: encodePasswordHeaders(this.password),
          });
          if (res.status === 404) {
            this.archiveToken = '';
            this.files.forEach(f => {
              f.consumed = true;
              if (this.isOneTime(f)) f.downloaded = true;
              f.selected = false;
            });
            return false;
          }
          if (!res.ok) return false;
          const data = await res.json();
          this.reconcileBucket(data);
          return true;
        } catch {
          return false;
        }
      },

      reconcileBucket(data) {
        this.config = data.config || this.config;
        this.archiveToken = data.archiveToken || '';
        const byKey = new Map((data.items || []).map(item => [item.key, item]));
        this.files.forEach(existing => {
          const updated = byKey.get(existing.key);
          if (!updated) {
            existing.consumed = true;
            if (this.isOneTime(existing)) existing.downloaded = true;
            existing.selected = false;
            return;
          }
          existing.consumed = false;
          existing.size = updated.size;
          existing.isPartial = Boolean(updated.isPartial);
          existing.url = updated.url;
          existing.metadata = updated.metadata;
          if (!existing.isPartial && !existing.previewType) {
            existing.previewType = getPreviewType(existing, this.config.maxPreviewSize, this.config.maxTextPreviewSize);
            if (!existing.thumbUrl && hasThumbnail(existing, this.config.maxPreviewSize)) {
              existing.thumbUrl = existing.url + '/thumb.jpg';
              existing.thumbSrc = existing.thumbUrl;
              existing.thumbFailed = false;
            }
          }
        });
        this.schedulePartialPoll();
      },

      async download(file) {
        if (!file || file.downloading || file.isPartial) return;
        if (this.isOneTime(file) && file.consumed) {
          alert(this.$root.lang.oneTimeDownloadExpired);
          return;
        }
        this.error = '';

        // One-time files use native attachment download so a blocked synthetic
        // Blob click never loses an already-consumed file on the server.
        if (this.isOneTime(file) || !this.canBufferBytes(file.size)) {
          triggerDirectDownload(file.url, file.metadata.name);
          if (this.isOneTime(file)) {
            this.scheduleOneTimeRefresh();
          }
          return;
        }

        const size = file.size;
        file.downloading = true;
        this.inFlightBlobBytes += size;
        try {
          const res = await fetch(file.url);
          if (!res.ok) {
            if (res.status === 404 && this.isOneTime(file)) {
              file.consumed = true;
              file.downloaded = true;
              file.selected = false;
              alert(this.$root.lang.oneTimeDownloadExpired);
              await this.refreshBucketMetadata();
              return;
            }
            throw new Error(`${res.status} ${res.statusText}`);
          }
          const blob = await res.blob();
          this.triggerBlobDownload(blob, file.metadata.name);
          file.downloaded = true;
        } catch {
          this.error = this.$root.lang.downloadFailed || 'Download failed. Please try again.';
        } finally {
          this.inFlightBlobBytes = Math.max(0, this.inFlightBlobBytes - size);
          file.downloading = false;
        }
      },

      async downloadAll(format) {
        if (!this.archiveToken) {
          console.error('Archive token not found.');
          return;
        }
        this.error = '';
        // Refresh before initiating a full archive when one-time files exist so a
        // slow earlier one-time download cannot leave a stale archive token.
        if (this.hasOneTimeFiles) {
          await this.refreshBucketMetadata();
          if (!this.downloadsAvailable) {
            this.error = this.$root.lang.downloadFailed || 'Download failed. Please try again.';
            return;
          }
        }
        triggerDirectDownload(this.archiveUrl(format), `${this.sid}.${format}`);
        if (this.hasOneTimeFiles) {
          this.scheduleOneTimeRefresh();
        }
      },

      submitArchiveForm(url, keys, hasOneTime) {
        const frame = this.$refs.downloadFrame;
        if (frame) {
          const onLoad = () => {
            frame.removeEventListener('load', onLoad);
            try {
              const text = (frame.contentDocument && frame.contentDocument.body && frame.contentDocument.body.innerText || '').trim();
              if (text) {
                this.error = this.$root.lang.downloadFailed || 'Download failed. Please try again.';
                this.refreshBucketMetadata();
              }
            } catch {
              // Ignore cross-origin or browser-managed attachment frame state.
            }
          };
          frame.addEventListener('load', onLoad);
          this.scheduleTimer(() => frame.removeEventListener('load', onLoad), 30000);
        }
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = url;
        form.target = 'psitransfer-dl-frame';
        form.style.display = 'none';
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = 'keys';
        input.value = keys.join(',');
        form.appendChild(input);
        document.body.appendChild(form);
        form.submit();
        document.body.removeChild(form);
        if (hasOneTime) {
          this.scheduleOneTimeRefresh();
        }
      },

      async downloadSelected(format, snapshot = null) {
        let picked = (snapshot ? snapshot.slice() : this.selectedFiles.slice())
          .filter(f => this.isSelectable(f));
        if (!picked.length || this.bulkDownloading) return;
        if (picked.length === 1) {
          await this.download(picked[0]);
          return;
        }
        if (!this.archiveToken) {
          this.error = this.$root.lang.downloadFailed || 'Download failed. Please try again.';
          return;
        }

        this.error = '';
        // Refresh before submitting when one-time files exist in this bucket so
        // earlier completed streams cannot leave a stale token or missing keys.
        if (this.hasOneTimeFiles) {
          await this.refreshBucketMetadata();
          picked = picked.filter(f => this.isSelectable(f));
          if (!picked.length || !this.archiveToken) {
            this.error = this.$root.lang.downloadFailed || 'Download failed. Please try again.';
            return;
          }
          if (picked.length === 1) {
            await this.download(picked[0]);
            return;
          }
        }

        const hasOneTime = picked.some(f => this.isOneTime(f));
        const totalBytes = picked.reduce((sum, f) => sum + (this.isFinite(f.size) ? f.size : 0), 0);
        const keys = picked.map(f => f.key);
        const filename = picked.length < this.files.length
          ? `${this.sid}-selected.${format}`
          : `${this.sid}.${format}`;

        // Stream via hidden iframe POST for large selections or one-time files
        // so phone RAM stays bounded and native download handling owns one-time responses.
        if (hasOneTime || !this.canBufferBytes(totalBytes)) {
          this.submitArchiveForm(this.archiveUrl(format), keys, hasOneTime);
          return;
        }

        this.bulkDownloading = true;
        this.inFlightBlobBytes += totalBytes;
        try {
          const res = await fetch(this.archiveUrl(format), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keys }),
          });
          if (res.status === 404) {
            await this.refreshBucketMetadata();
            throw new Error('404');
          }
          if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
          const blob = await res.blob();
          this.triggerBlobDownload(blob, filename);
          picked.forEach(f => { f.downloaded = true; });
        } catch {
          this.error = this.$root.lang.downloadFailed || 'Download failed. Please try again.';
        } finally {
          this.inFlightBlobBytes = Math.max(0, this.inFlightBlobBytes - totalBytes);
          this.bulkDownloading = false;
        }
      },

      async shareSingle(file) {
        if (!file || this.sharing || !this.isSelectable(file) || this.isOneTime(file)) return;
        const singleKey = 'single:' + (file.key || file.url);
        if (this.pendingShareFiles && this.pendingShareKey === singleKey) {
          await this.invokePendingShare();
          return;
        }
        await this.shareFileList([file], singleKey);
      },

      async shareSelected() {
        if (this.sharing) return;
        if (this.pendingShareReady) {
          await this.invokePendingShare();
          return;
        }
        await this.shareFileList(this.selectedFiles.slice(), this.selectionKey);
      },

      async invokePendingShare() {
        const filesToShare = this.pendingShareFiles;
        const snapshot = this.pendingShareSnapshot ? this.pendingShareSnapshot.slice() : [];
        this.clearPendingShare(false);
        if (!filesToShare || !filesToShare.length) return;
        try {
          await navigator.share({ files: filesToShare });
          snapshot.forEach(f => { f.downloaded = true; });
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          if (snapshot.length === 1) {
            this.triggerBlobDownload(filesToShare[0], snapshot[0].metadata.name);
            snapshot[0].downloaded = true;
          } else if (snapshot.length > 1) {
            await this.downloadSelected('zip', snapshot);
          }
        }
      },

      async shareFileList(list, keyForRetry) {
        const snapshot = list.filter(f => this.isSelectable(f) && !this.isOneTime(f));
        if (!snapshot.length || !this.canShareFiles) return;

        const totalBytes = snapshot.reduce((sum, f) => sum + (this.isFinite(f.size) ? f.size : 0), 0);
        if (!this.canBufferBytes(totalBytes)) {
          await this.downloadSelected('zip', snapshot);
          return;
        }

        this.error = '';
        this.clearPendingShare(true);
        const controller = new AbortController();
        this._shareAbort = controller;
        this.sharing = true;
        this.inFlightBlobBytes += totalBytes;
        try {
          const fileObjects = await mapConcurrent(snapshot, 4, controller, async file => {
            const res = await fetch(file.url, { signal: controller.signal });
            if (!res.ok) throw new Error(`${res.status}`);
            const blob = await res.blob();
            const type = blob.type || file.metadata.type || 'application/octet-stream';
            return new File([blob], file.metadata.name, { type });
          });

          if (controller.signal.aborted) return;

          if (!navigator.canShare({ files: fileObjects })) {
            if (snapshot.length === 1) {
              this.triggerBlobDownload(fileObjects[0], snapshot[0].metadata.name);
              snapshot[0].downloaded = true;
            } else {
              await this.downloadSelected('zip', snapshot);
            }
            return;
          }

          try {
            await navigator.share({ files: fileObjects });
            snapshot.forEach(f => { f.downloaded = true; });
          } catch (err) {
            if (err && err.name === 'AbortError') return;
            // Safari expires user activation if fetching took several seconds;
            // keep the fetched files so a single follow-up tap opens the share sheet.
            if (err && err.name === 'NotAllowedError' && keyForRetry) {
              this.pendingShareFiles = fileObjects;
              this.pendingShareKey = keyForRetry;
              this.pendingShareSnapshot = snapshot;
              return;
            }
            if (snapshot.length === 1) {
              this.triggerBlobDownload(fileObjects[0], snapshot[0].metadata.name);
              snapshot[0].downloaded = true;
            } else {
              await this.downloadSelected('zip', snapshot);
            }
          }
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          this.error = this.$root.lang.downloadFailed || 'Download failed. Please try again.';
        } finally {
          if (this._shareAbort === controller) this._shareAbort = null;
          this.inFlightBlobBytes = Math.max(0, this.inFlightBlobBytes - totalBytes);
          this.sharing = false;
        }
      },

      humanFileSize(fileSizeInBytes) {
        let i = -1;
        const byteUnits = [' kB', ' MB', ' GB', ' TB', 'PB', 'EB', 'ZB', 'YB'];
        let size = fileSizeInBytes;
        do {
          size = size / 1024;
          i++;
        }
        while(size > 1024);
        return Math.max(size, 0.01).toFixed(2) + byteUnits[i];
      },

      newSession() {
        document.location.href = this.$root.baseURI;
      },

      isFinite(value) {
        if(typeof value !== 'number') return false;
        return !(value !== value || value === Infinity || value === -Infinity);
      },

      showBucket(data) {
        this.config = data.config;
        this.archiveToken = data.archiveToken || '';
        this.files = data.items.map(f => {
          const isPartial = Boolean(f.isPartial);
          const thumbUrl = !isPartial && hasThumbnail(f, this.config.maxPreviewSize)
            ? f.url + '/thumb.jpg'
            : null;
          return Object.assign(f, {
            isPartial,
            consumed: false,
            downloaded: false,
            downloading: false,
            selected: false,
            previewType: isPartial
              ? false
              : getPreviewType(f, this.config.maxPreviewSize, this.config.maxTextPreviewSize),
            thumbUrl,
            thumbSrc: thumbUrl,
            thumbRetries: 0,
            thumbFailed: false,
          });
        });
        this.loading = false;
        this.needsPassword = false;
        this.schedulePartialPoll();
      },

      fetchBucket() {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', this.sid + '.json');
        const passHeaders = encodePasswordHeaders(this.password);
        Object.keys(passHeaders).forEach(k => xhr.setRequestHeader(k, passHeaders[k]));
        xhr.onload = () => {
          if (xhr.status === 200) {
            try {
              this.showBucket(JSON.parse(xhr.responseText));
            }
            catch (e) {
              this.error = e.toString();
            }
          } else if (xhr.status === 401) {
            if (this.needsPassword) {
              this.passwordWrong = true;
            } else {
              this.needsPassword = true;
            }
            this.loading = false;
          } else {
            this.error = `${ xhr.status } ${ xhr.statusText }: ${ xhr.responseText }`;
            this.loading = false;
          }
        };
        xhr.onerror = () => {
          this.error = 'Network error: failed to load files.';
          this.loading = false;
        };
        xhr.send();
      },
    },

    beforeMount() {
      // wizard: the page carries the file list, or says that the bucket needs a password
      // (download.pug); only an entered password is sent to the server
      const preload = window.PSITRANSFER_PRELOAD || {};
      if (preload.bucket) {
        this.showBucket(preload.bucket);
      } else if (preload.needsPassword) {
        this.needsPassword = true;
        this.loading = false;
      } else {
        this.fetchBucket();
      }
    }
  }
</script>
