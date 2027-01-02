<template lang="pug">
  .modal.fade.in.background-darken(ref='modal', style="display:block", tabindex='-1', role='dialog', @click.self='close()', @keyup.esc='close()', @keyup.left="$emit('prev')", @keyup.right="$emit('next')")
    .modal-dialog.modal-fluid(role='document')
      .modal-content
        .modal-header(v-if='hasHeader')
          button.close(type='button', data-dismiss='modal', aria-label='Close', @click='close()')
            span(aria-hidden='true') &times;
          h4.modal-title
            slot(name='header')  Modal
        .modal-body
          slot(name='body')  Body
        .modal-footer(v-if='hasFooter')
          slot(name='footer')
</template>

<script>
  export default {
    emits: ['close', 'next', 'prev'],
    props: {
      hasHeader: {
        type: Boolean,
        default: false
      },
      hasFooter: {
        type: Boolean,
        default: false
      }
    },

    mounted() {
      this._previousFocus = document.activeElement;
      this.$nextTick(function() {
        if (this.$refs.modal) this.$refs.modal.focus();
      });
    },

    beforeUnmount() {
      const prev = this._previousFocus;
      this._previousFocus = null;
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
        try {
          prev.focus({ preventScroll: true });
        } catch {
          prev.focus();
        }
      }
    },

    methods: {
      close() {
        this.$emit('close');
      }
    }
  }
</script>
