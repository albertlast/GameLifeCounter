<script setup lang="ts">
import { computed, ref } from 'vue'
import { renderSVG } from 'uqr'
import AppIcon from '../components/AppIcon.vue'
import OverlaySheet from '../components/OverlaySheet.vue'
import NetworkHelp from './NetworkHelp.vue'
import { useGameStore } from '../game/inject'
import { playerPalette } from '../theme/playerColor'
import type { SharedTable } from './openTable'

const { table, seat } = defineProps<{
  table: SharedTable
  /** The player whose seat this device shows, or null for the whole table. */
  seat: number | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'leave'): void
  (e: 'seat', seat: number | null): void
}>()

const game = useGameStore()

const url = `${location.origin}${location.pathname}${table.hash}`
const code = renderSVG(url, { border: 2 })
const host = location.hostname
const unreachable = ['localhost', '127.0.0.1', '[::1]'].includes(host)

const state = computed(() => {
  const count = table.devices.value.length + 1
  if (count > 1) return `${count} devices show this table`
  if (!table.online.value) return 'Connecting… this needs internet for a moment'
  return table.ready.value ? 'Waiting for other devices' : 'Looking for the table…'
})

const copied = ref(false)
const copyLink = async () => {
  try {
    await navigator.clipboard.writeText(url)
    copied.value = true
  } catch {
    // The code can still be scanned.
  }
}
</script>

<template>
  <OverlaySheet
    title="Shared table"
    subtitle="Same game on every device in your Wi-Fi"
    @close="emit('close')"
  >
    <div class="share">
      <p class="state" role="status" :data-connected="table.devices.value.length > 0">
        {{ state }}
      </p>

      <NetworkHelp
        v-if="!table.devices.value.length"
        :networks="table.networks"
        :obstacle="table.obstacle.value"
      />

      <section v-if="table.ready.value">
        <h3 class="title">This device shows</h3>
        <div class="views">
          <button
            class="view"
            type="button"
            :aria-pressed="seat === null"
            @click="emit('seat', null)"
          >
            Whole table
          </button>
          <button
            v-for="player in game.activePlayers.value"
            :key="player.id"
            class="view"
            type="button"
            :aria-pressed="seat === player.id"
            @click="emit('seat', player.id)"
          >
            <span class="view__dot" :style="{ background: playerPalette(player.hue).base }" />
            {{ player.name }}
          </button>
        </div>
      </section>

      <section>
        <h3 class="title">Add a device</h3>
        <p v-if="unreachable" class="warning">
          Other devices cannot open “{{ host }}”. Open this page through the network address of this
          computer instead.
        </p>
        <div class="invite">
          <!-- Generated here, from our own address. -->
          <div class="code" role="img" aria-label="QR code to join this table" v-html="code" />
          <div class="invite__text">
            <p>Scan it with the camera of a phone or tablet on the same Wi-Fi.</p>
            <p class="hint">Everybody with this code can change the game.</p>
            <button class="copy" type="button" @click="copyLink">
              {{ copied ? 'Link copied' : 'Copy link' }}
            </button>
          </div>
        </div>
      </section>

      <button class="leave" type="button" @click="emit('leave')">
        <AppIcon name="close" />
        {{ table.role === 'host' ? 'Stop sharing on this device' : 'Leave and resume my own game' }}
      </button>
    </div>
  </OverlaySheet>
</template>

<style scoped>
.share {
  display: grid;
  gap: 18px;
}

.state {
  color: var(--chrome-muted);
}

.state[data-connected='true'] {
  color: var(--accent);
}

.title {
  margin-bottom: 10px;
  color: var(--chrome-muted);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
}

.views {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.view {
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  padding: 11px 14px;
  overflow: hidden;
  border: 1px solid var(--chrome-border);
  border-radius: 999px;
  background: var(--chrome-raised);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.view[aria-pressed='true'] {
  border-color: transparent;
  background: var(--accent);
  color: var(--accent-contrast);
}

.view__dot {
  flex: none;
  width: 14px;
  height: 14px;
  border-radius: 999px;
}

.warning {
  margin-bottom: 10px;
  color: var(--danger);
  font-size: 0.9rem;
}

.invite {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
}

.code {
  flex: none;
  width: 190px;
  overflow: hidden;
  border-radius: var(--radius-sm);
}

.code :deep(svg) {
  display: block;
}

.invite__text {
  display: grid;
  flex: 1 1 180px;
  justify-items: start;
  gap: 10px;
}

.hint {
  color: var(--chrome-muted);
  font-size: 0.85rem;
}

.copy {
  padding: 9px 14px;
  border: 1px solid var(--chrome-border);
  border-radius: var(--radius-sm);
  background: var(--chrome-raised);
  font-weight: 600;
}

.leave {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--chrome-border);
  border-radius: var(--radius-md);
  color: var(--danger);
  font-weight: 600;
}
</style>
