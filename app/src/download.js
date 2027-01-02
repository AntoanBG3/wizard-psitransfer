if(!String.prototype.startsWith) {
  String.prototype.startsWith = function(searchString, position) {
    position = position || 0;
    return this.indexOf(searchString, position) === position;
  };
}

import { createApp, h } from 'vue';
import { httpGet } from "./common/util";
import Download from './Download.vue';
import Icon from './common/Icon.js';

// wizard: the page carries the translations (download.pug)
const preload = window.PSITRANSFER_PRELOAD || {};

createApp({
  data: () => ({
    baseURI: document.head.getElementsByTagName('base')[0].href.replace(/\/$/,''),
    lang: preload.lang || {},
  }),
  async beforeCreate() {
    // Fetch translations
    try {
      if (!preload.lang) this.lang = await httpGet('lang.json');
    }
    catch (e) {
      alert(e);
    }
  },
  render: () => h(Download)
}).component('icon', Icon).mount('#download');

window.PSITRANSFER_VERSION = PSITRANSFER_VERSION;
