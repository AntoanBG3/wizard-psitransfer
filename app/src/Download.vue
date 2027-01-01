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
          .download-toolbar-select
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
              :class="{ 'is-selected': file.selected, 'is-downloaded': file.downloaded, 'is-previewable': !!file.previewType }"
            )
              .file-thumb
                button.file-thumb-hit(
                  type="button"
                  :aria-label="cardLabel(file)"
                  @click="onCardClick(file)"
                )
                  img.file-thumb-img(
                    v-if="file.thumbUrl && !file.thumbFailed"
                    :src="file.thumbUrl"
                    :alt="file.metadata.name"
                    loading="lazy"
                    decoding="async"
                    @error="file.thumbFailed = true"
                  )
                  file-icon.file-thumb-icon(v-else, :file="file")
                  span.file-video-badge(
                    v-if="file.previewType === 'video' || file.previewType === 'avi'"
                    aria-hidden="true"
                  )
                    icon(name="play")
                button.file-select-btn(
                  v-if="files.length > 1"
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
                .file-info(@click="onCardClick(file)")
                  .file-name(:title="file.metadata.name") {{ file.metadata.name }}
                  .file-sub
                    span.file-size(v-if="isFinite(file.size)") {{ humanFileSize(file.size) }}
                    span.file-comment(v-if="file.metadata.comment", :title="file.metadata.comment")  &middot; {{ file.metadata.comment }}
                button.btn.btn-sm.btn-default.file-dl-btn(
                  type="button"
                  :disabled="file.downloading"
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

    iframe.hidden-download-frame(name="psitransfer-dl-frame", aria-hidden="true", tabindex="-1")

    preview-modal(
      :preview="preview"
      :files="previewFiles"
      :selectable="files.length > 1"
      :can-share-files="canShareFiles"
      :sharing="sharing"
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

  function triggerBlobDownload(blob, filename) {
    const blobUrl = URL.createObjectURL(blob);
    const aEl = document.createElement('a');
    aEl.href = blobUrl;
    aEl.download = filename;
    aEl.style.display = 'none';
    document.body.appendChild(aEl);
    aEl.click();
    document.body.removeChild(aEl);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  }

  function triggerDirectDownload(url, filename) {
    const aEl = document.createElement('a');
    aEl.href = url;
    if (filename) aEl.download = filename;
    aEl.style.display = 'none';
    document.body.appendChild(aEl);
    aEl.click();
    document.body.removeChild(aEl);
  }

  async function mapConcurrent(items, limit, fn) {
    const results = new Array(items.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i], i);
      }
    });
    await Promise.all(workers);
    return results;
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
        autoUnlocking: false,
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
        pendingShareFiles: null,
        pendingShareKey: '',
      };
    },

    computed: {
      downloadsAvailable: function() {
        if (!this.archiveToken) return false;
        return this.files.filter(f => !f.downloaded || f.metadata.retention !== 'one-time').length > 1;
      },
      previewFiles: function() {
        return this.files.filter(f => !!f.previewType);
      },
      totalSize: function() {
        return this.files.reduce((sum, f) => sum + (this.isFinite(f.size) ? f.size : 0), 0);
      },
      selectedFiles: function() {
        return this.files.filter(f => f.selected);
      },
      selectedCount: function() {
        return this.selectedFiles.length;
      },
      allSelected: function() {
        return this.files.length > 0 && this.selectedCount === this.files.length;
      },
      selectedTotalSize: function() {
        return this.selectedFiles.reduce((sum, f) => sum + (this.isFinite(f.size) ? f.size : 0), 0);
      },
      selectionKey: function() {
        return this.selectedFiles.map(f => f.key || f.url).join(',');
      },
      pendingShareReady: function() {
        return Boolean(this.pendingShareFiles && this.pendingShareKey === this.selectionKey);
      },
      canShareSelection: function() {
        if (!this.canShareFiles) return false;
        if (this.selectedCount === 0 || this.selectedCount > MAX_SHARE_FILES) return false;
        if (this.selectedTotalSize > BLOB_DOWNLOAD_LIMIT) return false;
        return this.selectedFiles.every(f => f.previewType === 'image' || f.previewType === 'video');
      },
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

    methods: {
      passStorageKey() {
        return 'psitransfer:pass:' + this.sid;
      },

      loadSavedPassword() {
        try {
          return sessionStorage.getItem(this.passStorageKey()) || '';
        } catch {
          return '';
        }
      },

      savePassword(pw) {
        try {
          if (pw) sessionStorage.setItem(this.passStorageKey(), pw);
        } catch {}
      },

      clearSavedPassword() {
        try {
          sessionStorage.removeItem(this.passStorageKey());
        } catch {}
      },

      archiveUrl(format) {
        return this.$root.baseURI + '/files/' + this.sid + '++' + this.archiveToken + '.' + format;
      },

      cardLabel(file) {
        const name = file.metadata.name || '';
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

      onCardClick(file) {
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
        file.selected = !file.selected;
        this.pendingShareFiles = null;
        this.pendingShareKey = '';
      },

      toggleSelectAll() {
        const next = !this.allSelected;
        this.files.forEach(f => { f.selected = next; });
        this.pendingShareFiles = null;
        this.pendingShareKey = '';
      },

      clearSelection() {
        this.files.forEach(f => { f.selected = false; });
        this.pendingShareFiles = null;
        this.pendingShareKey = '';
      },

      async download(file) {
        if (file.downloading) return;
        if (file.downloaded && file.metadata.retention === 'one-time') {
          alert(this.$root.lang.oneTimeDownloadExpired);
          return;
        }
        this.error = '';

        // Fetch normal-sized files into a Blob URL so mobile browsers never
        // initiate a top-level navigation or refresh the page on download.
        if (shouldFetchAsBlob(file.size)) {
          file.downloading = true;
          try {
            const res = await fetch(file.url);
            if (!res.ok) {
              if (res.status === 404 && file.metadata.retention === 'one-time') {
                file.downloaded = true;
                alert(this.$root.lang.oneTimeDownloadExpired);
                return;
              }
              throw new Error(`${res.status} ${res.statusText}`);
            }
            const blob = await res.blob();
            triggerBlobDownload(blob, file.metadata.name);
            file.downloaded = true;
          } catch {
            this.error = this.$root.lang.downloadFailed || 'Download failed. Please try again.';
          } finally {
            file.downloading = false;
          }
          return;
        }

        triggerDirectDownload(file.url, file.metadata.name);
        file.downloaded = true;
      },

      async downloadAll(format) {
        if (!this.archiveToken) {
          console.error('Archive token not found.');
          return;
        }
        triggerDirectDownload(this.archiveUrl(format), `${this.sid}.${format}`);
        this.files.forEach(f => { f.downloaded = true; });
      },

      async downloadSelected(format) {
        const picked = this.selectedFiles;
        if (!picked.length || this.bulkDownloading) return;
        if (picked.length === 1) {
          await this.download(picked[0]);
          return;
        }
        if (!this.archiveToken) {
          for (const file of picked) {
            await this.download(file);
          }
          return;
        }

        this.error = '';
        const url = this.archiveUrl(format);
        const keys = picked.map(f => f.key);
        const filename = picked.length < this.files.length
          ? `${this.sid}-selected.${format}`
          : `${this.sid}.${format}`;

        if (shouldFetchAsBlob(this.selectedTotalSize)) {
          this.bulkDownloading = true;
          try {
            const res = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ keys }),
            });
            if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
            const blob = await res.blob();
            triggerBlobDownload(blob, filename);
            picked.forEach(f => { f.downloaded = true; });
          } catch {
            this.error = this.$root.lang.downloadFailed || 'Download failed. Please try again.';
          } finally {
            this.bulkDownloading = false;
          }
          return;
        }

        // Large selections stream via a hidden form POST targeting the hidden iframe.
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
        picked.forEach(f => { f.downloaded = true; });
      },

      async shareSingle(file) {
        if (!file || this.sharing) return;
        await this.shareFileList([file], null);
      },

      async shareSelected() {
        if (this.sharing) return;
        if (this.pendingShareReady) {
          const filesToShare = this.pendingShareFiles;
          const picked = this.selectedFiles.slice();
          this.pendingShareFiles = null;
          this.pendingShareKey = '';
          try {
            await navigator.share({ files: filesToShare });
            picked.forEach(f => { f.downloaded = true; });
          } catch (err) {
            if (err && err.name !== 'AbortError') {
              await this.downloadSelected('zip');
            }
          }
          return;
        }
        await this.shareFileList(this.selectedFiles.slice(), this.selectionKey);
      },

      async shareFileList(list, keyForRetry) {
        if (!list.length || !this.canShareFiles) return;
        this.error = '';
        this.sharing = true;
        try {
          const fileObjects = await mapConcurrent(list, 4, async file => {
            const res = await fetch(file.url);
            if (!res.ok) throw new Error(`${res.status}`);
            const blob = await res.blob();
            const type = blob.type || file.metadata.type || 'application/octet-stream';
            return new File([blob], file.metadata.name, { type });
          });

          if (!navigator.canShare({ files: fileObjects })) {
            if (list.length === 1) {
              triggerBlobDownload(fileObjects[0], list[0].metadata.name);
              list[0].downloaded = true;
            } else {
              await this.downloadSelected('zip');
            }
            return;
          }

          try {
            await navigator.share({ files: fileObjects });
            list.forEach(f => { f.downloaded = true; });
          } catch (err) {
            if (err && err.name === 'AbortError') return;
            // Safari expires user activation if fetching took several seconds;
            // keep the fetched files so a single follow-up tap opens the share sheet.
            if (err && err.name === 'NotAllowedError' && keyForRetry) {
              this.pendingShareFiles = fileObjects;
              this.pendingShareKey = keyForRetry;
              return;
            }
            if (list.length === 1) {
              triggerBlobDownload(fileObjects[0], list[0].metadata.name);
              list[0].downloaded = true;
            } else {
              await this.downloadSelected('zip');
            }
          }
        } catch {
          this.error = this.$root.lang.downloadFailed || 'Download failed. Please try again.';
        } finally {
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
          return Object.assign(f, {
            downloaded: false,
            downloading: false,
            selected: false,
            previewType: getPreviewType(f, this.config.maxPreviewSize, this.config.maxTextPreviewSize),
            thumbUrl: hasThumbnail(f, this.config.maxPreviewSize) ? f.url + '/thumb.jpg' : null,
            thumbFailed: false,
          });
        });
        this.loading = false;
        this.needsPassword = false;
        this.autoUnlocking = false;
      },

      fetchBucket() {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', this.sid + '.json');
        if(this.password) {
          // headers only carry Latin-1, so send anything beyond ASCII base64-encoded
          if (/^[\x20-\x7e]*$/.test(this.password)) {
            xhr.setRequestHeader('x-download-pass', this.password);
          } else {
            const bytes = new TextEncoder().encode(this.password);
            xhr.setRequestHeader('x-download-pass-b64', btoa(String.fromCharCode(...bytes)));
          }
        }
        xhr.onload = () => {
          if (xhr.status === 200) {
            try {
              if (this.password) this.savePassword(this.password);
              this.showBucket(JSON.parse(xhr.responseText));
            }
            catch (e) {
              this.error = e.toString();
            }
          } else if (xhr.status === 401) {
            this.clearSavedPassword();
            if (this.autoUnlocking) {
              this.autoUnlocking = false;
              this.password = '';
              this.needsPassword = true;
            } else if (this.needsPassword) {
              this.passwordWrong = true;
            } else {
              this.needsPassword = true;
            }
            this.loading = false;
          } else {
            this.autoUnlocking = false;
            this.error = `${ xhr.status } ${ xhr.statusText }: ${ xhr.responseText }`;
            this.loading = false;
          }
        };
        xhr.onerror = () => {
          this.autoUnlocking = false;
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
        const saved = this.loadSavedPassword();
        if (saved) {
          this.password = saved;
          this.autoUnlocking = true;
          this.fetchBucket();
        } else {
          this.needsPassword = true;
          this.loading = false;
        }
      } else {
        this.fetchBucket();
      }
    }
  }
</script>
