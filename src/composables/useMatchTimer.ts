import { computed, onScopeDispose, ref, watch } from 'vue'
import type { Ref } from 'vue'
import type { TimerState } from '../game/shared'

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (value: number) => value.toString().padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
}

/**
 * Wall-clock based match timer, so it stays correct if the tab is throttled.
 * The state may live elsewhere and change from there, as on a shared table.
 */
export function useMatchTimer(
  now: () => number = () => Date.now(),
  state: Ref<TimerState> = ref({ running: false, elapsed: 0, since: 0 }),
) {
  const elapsed = ref(0)
  const running = computed(() => state.value.running)
  let intervalId: ReturnType<typeof setInterval> | null = null

  const stopTicking = () => {
    if (intervalId !== null) {
      clearInterval(intervalId)
      intervalId = null
    }
  }

  const tick = () => {
    elapsed.value = state.value.running ? now() - state.value.since : state.value.elapsed
  }

  watch(
    state,
    () => {
      stopTicking()
      if (state.value.running) intervalId = setInterval(tick, 250)
      tick()
    },
    { immediate: true, flush: 'sync' },
  )

  const start = () => {
    if (running.value) return
    state.value = { running: true, elapsed: elapsed.value, since: now() - elapsed.value }
  }

  const pause = () => {
    if (!running.value) return
    tick()
    state.value = { running: false, elapsed: elapsed.value, since: 0 }
  }

  const toggle = () => (running.value ? pause() : start())

  const reset = () => {
    state.value = { running: false, elapsed: 0, since: 0 }
  }

  const label = computed(() => formatDuration(elapsed.value))

  onScopeDispose(stopTicking)

  return { elapsed, running, label, start, pause, toggle, reset }
}
