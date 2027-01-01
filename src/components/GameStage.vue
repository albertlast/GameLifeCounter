<script setup lang="ts">
import { computed } from 'vue'
import PlayerSeat from './PlayerSeat.vue'
import PlayerPanel from './PlayerPanel.vue'
import { useGameStore } from '../game/inject'
import { buzz } from '../composables/useHaptics'
import type { CounterKind, SeatLayout } from '../game/types'

const { layout } = defineProps<{
  firstPlayerId?: number | null
  /** Overrides the table layout on this device only. */
  layout?: SeatLayout
}>()

const game = useGameStore()

const seating = computed(() => layout ?? game.layout.value)
/** All upright, which lets short seats use their corners. */
const upright = computed(() => layout !== undefined || game.state.layoutId === 'stacked')

/** Pairs each active player with the seat the current layout gives them. */
const seats = computed(() =>
  game.activePlayers.value.flatMap((player, index) => {
    const placement = seating.value.seats[index]
    return placement ? [{ player, placement }] : []
  }),
)

const onLife = (playerId: number, delta: number) => {
  game.adjustLife(playerId, delta)
  if (game.state.haptics) buzz(Math.abs(delta) > game.preset.value.step ? 20 : 8)
}
const onCounter = (playerId: number, kind: CounterKind, delta: number) =>
  game.adjustCounter(playerId, kind, delta)
</script>

<template>
  <div
    class="stage"
    :data-stacked="upright ? 'true' : undefined"
    :data-own-seat="layout ? 'true' : undefined"
    :style="{
      gridTemplateColumns: `repeat(${seating.columns}, 1fr)`,
      gridTemplateRows: `repeat(${seating.rows}, 1fr)`,
    }"
  >
    <PlayerSeat v-for="{ player, placement } in seats" :key="player.id" :placement="placement">
      <PlayerPanel
        :player="player"
        :counters="game.counters.value"
        :step="game.preset.value.step"
        :big-step="game.preset.value.bigStep"
        :is-first-player="firstPlayerId === player.id"
        :status="game.statusOf(player)"
        :is-winner="game.winnerId.value === player.id"
        @life="(delta) => onLife(player.id, delta)"
        @counter="(kind, delta) => onCounter(player.id, kind, delta)"
        @spare="game.sparePlayer(player.id)"
      />
    </PlayerSeat>
  </div>
</template>

<style scoped>
.stage {
  display: grid;
  gap: var(--stage-gap);
  width: 100%;
  height: 100%;
  padding: calc(var(--stage-pad) + var(--safe-top)) calc(var(--stage-pad) + var(--safe-right))
    calc(var(--stage-pad) + var(--safe-bottom)) calc(var(--stage-pad) + var(--safe-left));
  background: var(--stage-bg);
  transition:
    gap var(--dur) var(--ease),
    padding var(--dur) var(--ease);
}
</style>
