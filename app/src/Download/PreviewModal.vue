<template lang="pug">
  modal.preview-modal(v-if="current", @close="current=false", :has-header="true", @next="next", @prev="prev")
    div.header(slot="header")
      p
        strong {{current.metadata.name}}
      div
        small {{currentIndex+1}} / {{files.length}}
        span.btn-group
          a.btn.btn-sm.btn-default(href="#", role="button", tabindex="0", title="previous", @click.prevent="prev", @keydown.space.prevent="prev", v-show="currentIndex > 0")
            icon(name="arrow-left")
          a.btn.btn-sm.btn-default(href="#", role="button", tabindex="0", title="next", @click.prevent="next", @keydown.space.prevent="next", v-show="currentIndex < files.length-1")
            icon(name="arrow-right")
          a.btn.btn-sm.btn-default(href="#", role="button", tabindex="0", title="toggle line wrap", @click.prevent="lineWrap = !lineWrap", @keydown.space.prevent="lineWrap = !lineWrap", :class="{active:lineWrap}", v-show="current.previewType === 'text'")
            icon(name="undo-alt", flip="vertical")
          a.btn.btn-sm.btn-default(:href="current.url", :download="current.metadata.name", :title="$root.lang.downloadOriginal")
            icon(name="download")
    div(slot="body")
      preview-content(:key="current.url", :file="current", :line-wrap="lineWrap", @next="next", @prev="prev")
</template>


<script type="text/babel">
  import PreviewContent from './PreviewContent.vue';
  import Modal from '../common/Modal.vue';
  import 'vue-awesome/icons/arrow-left';
  import 'vue-awesome/icons/arrow-right';
  import 'vue-awesome/icons/undo-alt';

  export default {
    components: { Modal, PreviewContent },
    props: ['preview', 'files'],
    data() {
      return {
        lineWrap: false,
        current: false
      };
    },

    computed: {
      currentIndex: function() {
        return this.files.indexOf(this.current);
      }
    },

    watch: {
      preview: function(preview) {
        this.current = preview
      },
      current: function(val) {
        if(val === false) this.$emit('close');
      },
    },

    methods: {
      next() {
        if(this.currentIndex >= this.files.length-1) return;
        this.current = this.files[this.currentIndex + 1];
      },

      prev() {
        if(this.currentIndex <= 0) return;
        this.current = this.files[this.currentIndex - 1];
      }
    }
  };
</script>
