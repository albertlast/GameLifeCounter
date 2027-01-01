<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { askForNetworkAccess, findOwnNetworks, isAndroid, routerAddress } from './networkAccess'
import { retryWithLocalAddress } from './address'
import type { Obstacle } from './address'

/** What to do while no other device is connected, as far as we can tell. */
const { networks, obstacle } = defineProps<{
  networks: { own: Set<string>; other: Set<string> }
  obstacle: Obstacle | null
}>()

const android = isAndroid(navigator.userAgent)
const ownNetworks = ref<string[]>([])
const router = computed(() =>
  routerAddress([...ownNetworks.value, ...networks.own, ...networks.other]),
)
onMounted(async () => {
  if (android) ownNetworks.value = await findOwnNetworks()
})

const access = ref<'unknown' | 'asking' | 'failed'>('unknown')
const allowNetwork = async () => {
  access.value = 'asking'
  const granted = router.value !== null && (await askForNetworkAccess(router.value))
  if (granted) location.reload()
  else access.value = 'failed'
}
</script>

<template>
  <div v-if="android" class="help">
    <h3>Android may need your permission</h3>
    <p>Newer versions keep the browser away from other devices on your Wi-Fi until you allow it.</p>
    <button
      class="help__action"
      type="button"
      :disabled="access === 'asking'"
      @click="allowNetwork"
    >
      {{ access === 'asking' ? 'Waiting for your answer…' : 'Allow local network' }}
    </button>
    <p v-if="access === 'failed'">
      That did not work.
      <template v-if="router">
        Open <a :href="router" target="_blank" rel="noopener">your router</a> in this browser and
        allow access when asked, or go
      </template>
      <template v-else>Go</template>
      to Settings → Apps → your browser → Permissions → Nearby devices. Then reload this page.
    </p>
  </div>

  <div v-if="obstacle" class="help">
    <h3>The devices see each other, but cannot connect</h3>
    <p v-if="obstacle === 'apart'">
      They are on different networks. Check that both use the same Wi-Fi, and that neither is on
      mobile data, a guest network or a VPN.
    </p>
    <p v-else-if="obstacle === 'blocked'">
      Something between them drops the connection. If one of them is an Android phone, tap “Allow
      local network” there first. Otherwise it may be the Wi-Fi: guest networks usually keep devices
      apart, and many routers have a setting for whether Wi-Fi devices may talk to each other. A VPN
      or firewall app on one of the devices does the same.
    </p>
    <p v-else>
      Your browser hides its local address, and this network does not pass the stand-in on. Allow
      the microphone on <strong>one</strong> device, best in Chrome, Edge or Safari, and the address
      becomes visible to the others at your table. Nothing is recorded or sent.
    </p>
    <button
      v-if="obstacle === 'hidden'"
      class="help__action"
      type="button"
      @click="retryWithLocalAddress"
    >
      Allow and try again
    </button>
  </div>
</template>

<style scoped>
.help {
  display: grid;
  justify-items: start;
  gap: 10px;
  padding: 14px 16px;
  border: 1px solid var(--accent);
  border-radius: var(--radius-md);
  background: var(--chrome-raised);
  font-size: 0.9rem;
}

.help a {
  color: var(--accent);
}

.help__action {
  padding: 10px 16px;
  border-radius: var(--radius-sm);
  background: var(--accent);
  color: var(--accent-contrast);
  font-weight: 700;
}

.help__action:disabled {
  opacity: 0.6;
}
</style>
