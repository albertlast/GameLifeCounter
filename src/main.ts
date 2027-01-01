import { createApp, defineAsyncComponent } from 'vue'
import App from './App.vue'
import { LINK_TEST_HASH } from './share/link'

import '@fontsource-variable/saira/wght.css'
import './assets/styles/index.css'

// Loaded on demand: playing on one device needs none of the networking code.
const LinkTest = defineAsyncComponent(() => import('./share/LinkTest.vue'))

createApp(location.hash.startsWith(LINK_TEST_HASH) ? LinkTest : App).mount('#app')
