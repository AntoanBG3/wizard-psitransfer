<template lang="pug">
  .preview-content
    p.text-danger(v-if="failed", role="alert") {{ retry ? $root.lang.previewBusy : $root.lang.noPreviewAvailable }}
    p(v-else-if="loading", role="status") {{ $root.lang.loadingPreview }}
    .preview-image-stage(
      v-else-if="file.previewType === 'image'"
      @touchstart.passive="startSwipe"
      @touchend.passive="endSwipe"
    )
      img.preview-thumb-placeholder(
        v-if="!fullLoaded && file.thumbUrl && !file.thumbFailed"
        :src="file.thumbUrl"
        :alt="file.metadata.name"
      )
      img(
        :src="file.url"
        :alt="file.metadata.name"
        :class="{ 'is-loading': !fullLoaded && file.thumbUrl && !file.thumbFailed }"
        @load="fullLoaded = true"
        @error="failed = true"
      )
    pre(v-else-if="file.previewType === 'text'", :style="{'white-space':lineWrap?'pre-wrap':'pre'}") {{ text }}
    div(v-else)
      //- WebKit can stall on metadata-only loads of a fragmented MP4 blob.
      video(
        controls playsinline
        :poster="file.thumbUrl && !file.thumbFailed ? file.thumbUrl : undefined"
        :preload="clip ? 'auto' : 'metadata'"
        :src="clip || file.url"
        @error="failed = true"
        @keyup.left.stop
        @keyup.right.stop
      )
      p(v-if="clip") {{ $root.lang.aviPreview }}
</template>

<script>
  export default {
    emits: ['next', 'prev'],
    props: ['file', 'lineWrap'],
    data() {
      return { loading: false, failed: false, retry: false, fullLoaded: false, text: '', clip: null };
    },

    async created() {
      const { previewType, url } = this.file;
      if (previewType !== 'text' && previewType !== 'avi') return;
      this.loading = true;
      this.request = new AbortController();
      const { signal } = this.request;
      try {
        // Fetch once so seeking in an AVI never triggers another conversion.
        const avi = previewType === 'avi';
        const response = await fetch(avi ? url + '/preview.mp4' : url, { signal });
        if (!response.ok) {
          this.retry = response.headers.has('Retry-After');
          this.failed = true;
          return;
        }
        if (avi) {
          const blob = await response.blob();
          if (!signal.aborted) this.clip = URL.createObjectURL(blob);
        } else {
          this.text = await response.text();
        }
      } catch {
        this.failed = true;
      } finally {
        this.loading = false;
      }
    },

    methods: {
      startSwipe(event) {
        this.start = event.touches.length === 1 ? event.touches[0] : null;
      },
      endSwipe(event) {
        if (!this.start || window.visualViewport?.scale > 1) return;
        const end = event.changedTouches[0];
        const dx = end.clientX - this.start.clientX;
        const dy = end.clientY - this.start.clientY;
        if (Math.abs(dx) >= 50 && Math.abs(dx) > 2 * Math.abs(dy)) {
          this.$emit(dx < 0 ? 'next' : 'prev');
        }
      },
    },

    beforeUnmount() {
      if (this.request) this.request.abort();
      if (this.clip) URL.revokeObjectURL(this.clip);
    },
  };
</script>
