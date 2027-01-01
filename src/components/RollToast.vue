<script setup lang="ts">
import { onUnmounted, watch } from 'vue'
import { dieLabel, resultLabelOf } from '../composables/useDice'
import type { SharedRoll } from '../game/shared'

/** Announces a die somebody else at the table rolled. */
const { roll } = defineProps<{ roll: SharedRoll }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const DURATION = 4000
let timerId: ReturnType<typeof setTimeout> | undefined

watch(
  () => roll.id,
  () => {
    clearTimeout(timerId)
    timerId = setTimeout(() => emit('close'), DURATION)
  },
  { immediate: true },
)
onUnmounted(() => clearTimeout(timerId))
</script>

<template>
  <button :key="roll.id" class="roll" type="button" role="status" @click="emit('close')">
    <span class="roll__die">{{ dieLabel(roll.sides) }}</span>
    <span class="roll__value">{{ resultLabelOf(roll) }}</span>
  </button>
</template>

<style scoped>
.roll {
  position: fixed;
  top: 50%;
  left: 50%;
  z-index: 35;
  display: grid;
  place-items: center;
  min-width: 150px;
  padding: 18px 28px 22px;
  border: 1px solid var(--chrome-border);
  border-radius: var(--radius-lg);
  background: var(--chrome-bg);
  box-shadow: var(--chrome-shadow);
  color: var(--chrome-fg);
  translate: -50% -50%;
  animation: roll-pop 260ms var(--ease);
}

.roll__die {
  color: var(--chrome-muted);
  font-size: 0.9rem;
}

.roll__value {
  font-family: var(--font-display);
  font-size: 3.6rem;
  font-weight: 700;
  line-height: 1;
}

@keyframes roll-pop {
  from {
    opacity: 0;
    transform: scale(0.7) rotate(-6deg);
  }
}
</style>
