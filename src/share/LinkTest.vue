<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { renderSVG } from 'uqr'
import { createTableLink, parseHash, toHash } from './link'
import { deviceName } from './deviceName'
import { askForNetworkAccess, findOwnNetworks, isAndroid, routerAddress } from './networkAccess'
import { useTableConnection } from './useTableConnection'

/*
  Checks whether devices on the same network can reach each other at all,
  before the game itself is shared. Opened by address only (#link-test).
*/
const invited = parseHash(location.hash)
const link = invited ?? createTableLink()
// Keep the table in the address, so a reload comes back to it.
if (!invited) history.replaceState(null, '', toHash(link))

const url = `${location.origin}${location.pathname}${toHash(link)}`
const code = renderSVG(url, { border: 2 })
const host = location.hostname
const unreachable = ['localhost', '127.0.0.1', '[::1]'].includes(host)

const ownName = deviceName(navigator.userAgent, navigator.maxTouchPoints)

// Starting over takes a reload: the other device remembers this one for a while
// after a failed attempt, and only a fresh page shows up as somebody new.
const REVEAL_KEY = 'glc.link-test.reveal'
const reveal = sessionStorage.getItem(REVEAL_KEY) !== null
sessionStorage.removeItem(REVEAL_KEY)
const retryWithAddress = () => {
  sessionStorage.setItem(REVEAL_KEY, '1')
  location.reload()
}

const { devices, total, taps, relays, log, networks, probes, obstacle, tap } = useTableConnection(
  link,
  { name: ownName, reveal },
)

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

const ROUTES = { local: 'local network', internet: 'via internet', unknown: 'checking…' }

const headline = computed(() => {
  if (devices.value.length) return `${devices.value.length + 1} devices connected`
  if (obstacle.value) return 'Found a device, but could not connect to it'
  return relays.value.open ? 'Waiting for other devices' : 'Looking for the meeting point…'
})

const networkList = (side: 'own' | 'other') => [...networks[side]].join(', ') || 'none yet'

const report = computed(() =>
  [
    `This device: ${ownName}, ${taps.value} taps`,
    `Relays: ${relays.value.open}/${relays.value.total}`,
    `Own network: ${networkList('own')}`,
    `Other network: ${networkList('other')}`,
    `Packets: ${probes.value.sent} sent, ${probes.value.answered} answered, ${probes.value.received} received`,
    ...(obstacle.value ? [`Obstacle: ${obstacle.value}`] : []),
    ...devices.value.map(
      ({ name, route, ping, taps }) => `${name}: ${ROUTES[route]}, ${ping ?? '?'} ms, ${taps} taps`,
    ),
    ...log.value,
  ].join('\n'),
)

const copied = ref(false)
const copyReport = async () => {
  try {
    await navigator.clipboard.writeText(report.value)
    copied.value = true
  } catch {
    // The report is on the page as well and can be selected by hand.
  }
}
</script>

<template>
  <main class="test">
    <header>
      <h1>Connection test</h1>
      <p class="state" role="status" :data-connected="devices.length > 0">{{ headline }}</p>
    </header>

    <p v-if="unreachable" class="warning">
      Other devices cannot open “{{ host }}”. Open this page through the network address of this
      computer instead.
    </p>

    <section v-if="android && !devices.length" class="card">
      <h2>Android may need your permission</h2>
      <p>
        Newer versions keep the browser away from other devices on your Wi-Fi until you allow it.
      </p>
      <button class="action" type="button" :disabled="access === 'asking'" @click="allowNetwork">
        {{ access === 'asking' ? 'Waiting for your answer…' : 'Allow local network' }}
      </button>
      <p v-if="access === 'failed'" class="fallback">
        That did not work.
        <template v-if="router">
          Open <a :href="router" target="_blank" rel="noopener">your router</a> in this browser and
          allow access when asked, or go
        </template>
        <template v-else>Go</template>
        to Settings → Apps → your browser → Permissions → Nearby devices. Then reload this page.
      </p>
    </section>

    <section v-if="obstacle && !devices.length" class="card">
      <h2>The devices see each other, but cannot connect</h2>
      <p v-if="obstacle === 'apart'">
        They are on different networks. Check that both use the same Wi-Fi, and that neither is on
        mobile data, a guest network or a VPN.
      </p>
      <p v-else-if="obstacle === 'blocked'">
        Something between them drops the connection. If one of them is an Android phone, tap “Allow
        local network” there first. Otherwise it may be the Wi-Fi: guest networks usually keep
        devices apart, and many routers have a setting for whether Wi-Fi devices may talk to each
        other. A VPN or firewall app on one of the devices does the same.
      </p>
      <p v-else>
        Your browser hides its local address, and this network does not pass the stand-in on. Allow
        the microphone on <strong>one</strong> device, best in Chrome, Edge or Safari, and the
        address becomes visible to the others at your table. Nothing is recorded or sent.
      </p>
      <button v-if="obstacle === 'hidden'" class="action" type="button" @click="retryWithAddress">
        Allow and try again
      </button>
    </section>

    <section class="card invite">
      <!-- Generated here, from our own address. -->
      <div class="code" role="img" aria-label="QR code to join" v-html="code" />
      <p>Scan with the camera of another device on the same Wi-Fi.</p>
    </section>

    <section class="card">
      <button class="tap" type="button" aria-label="Tap to add one" @click="tap">
        <span class="tap__total">{{ total }}</span>
        <span>Tap on every device: all of them should show the same number</span>
      </button>
    </section>

    <section class="card">
      <h2>Devices</h2>
      <ul>
        <li>
          <strong>{{ ownName }}</strong> <span>this device · {{ taps }} taps</span>
        </li>
        <li v-for="device in devices" :key="device.id" class="device">
          <strong>{{ device.name }}</strong>
          <span>
            {{ ROUTES[device.route] }} · {{ device.ping ?? '…' }} ms · {{ device.taps }} taps
          </span>
        </li>
      </ul>
    </section>

    <section class="card">
      <h2>Report</h2>
      <pre>{{ report }}</pre>
      <button class="action" type="button" @click="copyReport">
        {{ copied ? 'Copied' : 'Copy report' }}
      </button>
    </section>
  </main>
</template>

<style scoped>
.test {
  display: grid;
  align-content: start;
  gap: 14px;
  height: 100%;
  overflow-y: auto;
  padding: calc(20px + var(--safe-top)) 16px calc(20px + var(--safe-bottom));
  background: var(--stage-bg);
}

.test > * {
  width: min(520px, 100%);
  margin-inline: auto;
}

h1,
h2,
.tap__total {
  font-family: var(--font-display);
}

h1 {
  font-size: 1.6rem;
}

h2 {
  margin-bottom: 8px;
  font-size: 1rem;
}

.state {
  color: var(--chrome-muted);
}

.state[data-connected='true'] {
  color: var(--accent);
}

.warning {
  color: var(--danger);
}

.card {
  padding: 16px;
  border: 1px solid var(--chrome-border);
  border-radius: var(--radius-md);
  background: var(--chrome-raised);
}

.invite {
  display: grid;
  justify-items: center;
  gap: 10px;
  text-align: center;
}

.code {
  width: min(240px, 70vw);
  overflow: hidden;
  border-radius: var(--radius-sm);
}

.code :deep(svg) {
  display: block;
}

.tap {
  display: grid;
  justify-items: center;
  width: 100%;
}

.tap__total {
  font-size: 5rem;
  font-weight: 800;
  line-height: 1.1;
}

ul {
  display: grid;
  gap: 8px;
  list-style: none;
}

li {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 12px;
}

li span {
  color: var(--chrome-muted);
}

pre {
  overflow-x: auto;
  font-size: 0.75rem;
  white-space: pre-wrap;
  user-select: text;
  -webkit-user-select: text;
}

.fallback {
  margin-top: 12px;
}

.fallback a {
  color: var(--accent);
}

.action:disabled {
  opacity: 0.6;
}

.action {
  margin-top: 12px;
  padding: 10px 16px;
  border-radius: var(--radius-sm);
  background: var(--accent);
  color: var(--accent-contrast);
  font-weight: 700;
}
</style>
