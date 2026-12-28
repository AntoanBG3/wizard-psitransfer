<template lang="pug">
  div.upload-files
    .panel.panel-default(:class="{'panel-primary': !disabled}")
      .panel-heading
        span.pull-right(v-show="bucketSize > 0") {{ humanFileSize(bucketSize) }}
        strong {{ $root.lang.files }}
      .panel-body
        .empty-files-big-plus(
          :style="{cursor: disabled ? 'default' : 'pointer'}",
          v-show="files.length === 0",
          tabindex="0",
          role="button",
          @click="triggerFileInput()",
          @keydown.enter.prevent="triggerFileInput()",
          @keydown.space.prevent="triggerFileInput()"
        )
          a
            icon(name="plus", scale="4")
            br
            |  {{ $root.lang.dropFilesHere }}
          p.text-muted.size-limits-hint(v-if="sizeLimitHint")
            small {{ sizeLimitHint }}
        table.table.table-striped
          tbody
            file-row(v-for="file in files", :key="file.id", :file="file", :state="state", :disabled="disabled", :removable="!disabled || !!bucketSizeError")

        input#fileInput(type="file", @change="$store.dispatch('upload/addFiles', $event.target.files)", multiple="", :disabled="disabled", style="display: none")
        .text-right
          a.btn.btn-success.btn-sm(
            @click="triggerFileInput()",
            @keydown.enter.prevent="triggerFileInput()",
            @keydown.space.prevent="triggerFileInput()",
            :disabled="disabled",
            v-show="files.length>0",
            tabindex="0",
            role="button"
          )
            icon(name="plus-circle")
</template>


<script type="text/babel">
  import dragDrop from 'drag-drop';
  import 'vue-awesome/icons/exclamation-triangle'
  import 'vue-awesome/icons/plus'
  import 'vue-awesome/icons/plus-circle'
  import 'vue-awesome/icons/times'
  import { mapGetters, mapState } from 'vuex';
  import FileRow from './FileRow.vue';
  import { humanFileSize } from "./store/upload";

  export default {
    name: 'Files',

    components: { FileRow },

    computed: {
      ...mapState('upload', ['files']),
      ...mapState(['state', 'config']),
      ...mapGetters('upload', ['bucketSize', 'bucketSizeError']),
      ...mapGetters(['disabled']),
      sizeLimitHint() {
        if (!this.config) return '';
        const parts = [];
        if (this.config.maxFileSize) {
          parts.push(`${this.$root.lang.maxFileSizeHint || 'Max file size'}: ${humanFileSize(this.config.maxFileSize)}`);
        }
        if (this.config.maxBucketSize) {
          parts.push(`${this.$root.lang.maxBucketSizeHint || 'Max upload size'}: ${humanFileSize(this.config.maxBucketSize)}`);
        }
        return parts.join(' · ');
      }
    },

    mounted() {
      // init drop files support on <body>
      this.dragDropCleanup = dragDrop('body', files => {
        if (!this.disabled) this.$store.dispatch('upload/addFiles', files);
      });
    },

    beforeDestroy() {
      if (this.dragDropCleanup) this.dragDropCleanup();
    },

    methods: {
      humanFileSize,
      triggerFileInput() {
        if (this.disabled) return;
        const input = document.getElementById('fileInput');
        if (input) input.click();
      },
    }
  };
</script>
