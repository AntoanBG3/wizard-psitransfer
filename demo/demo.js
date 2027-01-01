import Vue from 'vue';
import Icon from 'vue-awesome/components/Icon';
import { zipSync } from 'fflate';
import Download from '../app/src/Download.vue';
import Upload from '../app/src/Upload.vue';
import upload from '../app/src/Upload/store/upload';
import lang from '../lang/en';

Vue.component('icon', Icon);
const hint = document.getElementById('hint');
document.getElementById('help-button').addEventListener('click', () => {
  document.getElementById('help-text').textContent = hint.textContent;
  document.getElementById('help-subtext').textContent = 'This demo makes ZIP files locally. A self-hosted server also supports tar.gz, expiring links and upload invites.';
});
const send = new URLSearchParams(location.search).has('send');
const samples = require.context('./samples', false, /\.png$/);
const config = {
  maxBucketSize: 10 * 1024 * 1024,
  maxPreviewSize: 10 * 1024 * 1024,
  maxTextPreviewSize: 1024 * 1024,
  retentions: { 3600: '1 Hour', 86400: '1 Day', 604800: '1 Week' },
  disableQrCode: true,
};

async function archive(files) {
  if (files.length === 1) return this.download(files[0]);
  const entries = Object.create(null);
  for (const file of files) {
    entries[file.metadata.name] = new Uint8Array(await file.source.arrayBuffer());
  }
  const zip = new Blob([zipSync(entries, { level: 0 })], { type: 'application/zip' });
  this.triggerBlobDownload(zip, send ? 'transfer.zip' : 'postcards.zip');
  files.forEach(file => { file.downloaded = true; });
}

function receive(files, password) {
  document.body.className = 'page-download';
  const items = files.map(({ _File: source, name, comment }, i) => ({
    source, key: String(i), size: source.size, url: URL.createObjectURL(source),
    metadata: { name, comment, type: source.type },
  }));
  function open() {
    this.showBucket({ config, items, archiveToken: 'local' });
    for (const file of this.files) {
      file.thumbSrc = file.thumbUrl = file.previewType === 'image' ? file.url : null;
      if (file.previewType === 'avi') file.previewType = false;
    }
  }
  window.PSITRANSFER_PRELOAD = { needsPassword: true };
  const Recipient = Vue.extend({
    extends: Download,
    mounted() { if (!password) open.call(this); },
    methods: {
      fetchBucket() {
        this.passwordWrong = this.password !== password;
        if (!this.passwordWrong) open.call(this);
      },
      newSession() { location.href = './?send'; },
      downloadSelected(format, snapshot) {
        return archive.call(this, snapshot || this.selectedFiles);
      },
      downloadAll() { return archive.call(this, this.files); },
    },
  });
  return Recipient;
}

// Replace the upload action before Vuex registers it. The files stay in this document.
upload.actions.start = ({ state }) => {
  hint.textContent = 'Recipient view in this tab only. Reload to reset. No files or passwords were sent.';
  app.view = receive(state.files, state.password);
};
const store = require('../app/src/Upload/store').default;
store.commit('LANG', lang);
store.commit('config/SET', config);
store.commit('upload/RETENTION', '604800');
const app = new Vue({
  store,
  data: { lang, configFetched: true, baseURI: document.baseURI, view: null },
  render(h) { return this.view ? h(this.view) : h('p', 'Loading postcards…'); },
}).$mount('#demo-app');

async function start() {
  const files = await Promise.all(samples.keys().map(async key => {
    const response = await fetch(samples(key));
    if (!response.ok) throw Error(key);
    return new File([await response.blob()], key.slice(2), { type: 'image/png' });
  }));
  if (send) {
    document.body.className = 'page-upload';
    hint.textContent = 'Upload opens a local preview. Try a sample password. Files stay in this tab. Links and expiry are simulated. Reload to reset.';
    await store.dispatch('upload/addFiles', files.slice(0, 3));
    app.view = Vue.extend(Upload);
  } else {
    app.view = receive(files.map(file => ({ _File: file, name: file.name })));
  }
}
start().catch(() => { hint.textContent = 'Could not load the postcards. Reload to try again.'; });
