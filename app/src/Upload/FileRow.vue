<template lang="pug">
  tr
    td.file-icon
      file-icon(:file="file._File")
    td
      p
        strong  {{ file.name }}
        small  ({{ file.humanSize }})
      p
        input.form-control.input-sm(type="text", :placeholder="$root.lang.comment", v-model="file.comment", :disabled="disabled")
      .alert.alert-danger(v-if="file.error")
        icon.fa-fw(name="exclamation-triangle")
        |  {{ file.error }}
      .progress(v-show="!file.error && (state === 'uploading' || state === 'uploaded')")
        .progress-bar.progress-bar-success.progress-bar-striped(:style="{width: file.progress.percentage+'%'}", :class="{active:!file.uploaded}")
    td.btns
      a(
        style="cursor:pointer",
        @click="$store.dispatch('upload/removeFile', file)",
        @keydown.enter.prevent="$store.dispatch('upload/removeFile', file)",
        @keydown.space.prevent="$store.dispatch('upload/removeFile', file)",
        v-show="removable",
        tabindex="0",
        role="button"
      )
        icon(name="times")
</template>

<script type="text/babel">
  import FileIcon from '../common/FileIcon.vue';
  // one component per file: progress of a file redraws its own row and not the whole list
  export default {
    name: 'FileRow',
    components: { FileIcon },
    props: ['file', 'state', 'disabled', 'removable'],
  };
</script>
