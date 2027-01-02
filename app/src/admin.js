import { createApp, h } from 'vue';
import Admin from './Admin.vue';
import Icon from './common/Icon.js';

createApp({
  data: () => ({
    baseURI: document.head.getElementsByTagName('base')[0].href
  }),
  render: () => h(Admin)
}).component('icon', Icon).mount('#admin');

window.PSITRANSFER_VERSION = PSITRANSFER_VERSION;
