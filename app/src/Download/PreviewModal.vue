<template lang="pug">
  modal.preview-modal(v-if="current", @close="current=false", :has-header="true", @next="next", @prev="prev")
    div.header(slot="header")
      p
        strong {{current.metadata.name}}
      div
        small.preview-counter {{currentIndex+1}} / {{files.length}}
        span.btn-group
          button.btn.btn-sm.btn-default(
            type="button"
            title="Previous"
            aria-label="Previous"
            @click="prev"
            :disabled="currentIndex <= 0"
            v-show="files.length > 1"
          )
            icon(name="arrow-left")
          button.btn.btn-sm.btn-default(
            type="button"
            title="Next"
            aria-label="Next"
            @click="next"
            :disabled="currentIndex >= files.length - 1"
            v-show="files.length > 1"
          )
            icon(name="arrow-right")
          button.btn.btn-sm.btn-default(
            type="button"
            title="Toggle line wrap"
            aria-label="Toggle line wrap"
            @click="lineWrap = !lineWrap"
            :class="{active:lineWrap}"
            v-show="current.previewType === 'text'"
          )
            icon(name="undo-alt", flip="vertical")
          button.btn.btn-sm.btn-default(
            type="button"
            v-if="selectable && !current.isPartial"
            :class="{ active: current.selected }"
            :aria-pressed="current.selected ? 'true' : 'false'"
            :title="$root.lang.select"
            @click="$emit('toggle-select', current)"
          )
            icon(name="check")
            span.hidden-xs  {{ current.selected ? $root.lang.selected : $root.lang.select }}
          button.btn.btn-sm.btn-default(
            type="button"
            v-if="canShareCurrent"
            :disabled="sharing"
            :title="$root.lang.shareOrSave"
            @click="$emit('share', current)"
          )
            icon(name="spinner", spin, v-if="sharing")
            icon(name="share-square", v-else)
            span(:class="{ 'hidden-xs': !currentShareReady }")  {{ currentShareReady ? $root.lang.tapToSave : $root.lang.shareOrSave }}
          button.btn.btn-sm.btn-default.btn-preview-download(
            type="button"
            :disabled="current.downloading || current.isPartial"
            :title="$root.lang.downloadOriginal"
            @click="$emit('download', current)"
          )
            icon(name="spinner", spin, v-if="current.downloading")
            icon.text-success(name="check", v-else-if="current.downloaded")
            icon(name="download", v-else)
            span  {{ current.downloaded ? $root.lang.downloaded : $root.lang.download }}
    div(slot="body")
      .alert.alert-danger.preview-error(v-if="error", role="alert")
        strong
          icon.fa-fw(name="exclamation-triangle")
          |  {{ error }}
      preview-content(:key="current.url", :file="current", :line-wrap="lineWrap", @next="next", @prev="prev")
</template>


<script type="text/babel">
  import PreviewContent from './PreviewContent.vue';
  import Modal from '../common/Modal.vue';
  import { shouldFetchAsBlob } from '../common/previewType.js';
  import 'vue-awesome/icons/arrow-left';
  import 'vue-awesome/icons/arrow-right';
  import 'vue-awesome/icons/undo-alt';
  import 'vue-awesome/icons/check';
  import 'vue-awesome/icons/download';
  import 'vue-awesome/icons/spinner';
  import 'vue-awesome/icons/share-square';
  import 'vue-awesome/icons/exclamation-triangle';

  export default {
    components: { Modal, PreviewContent },
    props: ['preview', 'files', 'selectable', 'canShareFiles', 'sharing', 'pendingShareKey', 'error'],
    data() {
      return {
        lineWrap: false,
        current: false
      };
    },

    computed: {
      currentIndex: function() {
        return this.files.indexOf(this.current);
      },
      canShareCurrent: function() {
        return Boolean(
          this.canShareFiles &&
          this.current &&
          !this.current.isPartial &&
          shouldFetchAsBlob(this.current.size) &&
          (this.current.previewType === 'image' || this.current.previewType === 'video')
        );
      },
      currentShareReady: function() {
        if (!this.current || !this.pendingShareKey) return false;
        return this.pendingShareKey === 'single:' + (this.current.key || this.current.url);
      },
    },

    watch: {
      preview: function(preview) {
        this.current = preview;
      },
      current: function(val) {
        if (val === false) this.$emit('close');
      },
    },

    methods: {
      next() {
        if (this.currentIndex >= this.files.length - 1) return;
        this.current = this.files[this.currentIndex + 1];
      },

      prev() {
        if (this.currentIndex <= 0) return;
        this.current = this.files[this.currentIndex - 1];
      }
    }
  };
</script>
