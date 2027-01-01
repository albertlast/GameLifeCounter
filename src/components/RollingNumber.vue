<script setup lang="ts">
import { ref, watch } from 'vue'

const { value } = defineProps<{ value: number }>()

interface Cell {
  /** Counted from the right, so 9 → 10 keeps the ones in place. */
  place: number
  char: string
  previous: string
  /** Changes with the digit and re-creates its element, restarting the roll. */
  revision: number
}

const charsOf = (number: number) => [...number.toString().replace('-', '−')].reverse()

let revision = 0
const direction = ref<'up' | 'down'>('up')
const cells = ref<Cell[]>(
  charsOf(value).map((char, place) => ({ place, char, previous: '', revision: 0 })),
)

watch(
  () => value,
  (next, previous) => {
    direction.value = next > previous ? 'up' : 'down'
    const current = cells.value
    revision += 1
    cells.value = charsOf(next).map((char, place) => {
      const cell = current[place]
      return cell?.char === char ? cell : { place, char, previous: cell?.char ?? '', revision }
    })
  },
)
</script>

<template>
  <span class="roll" :data-direction="direction"
    ><span
      v-for="cell in [...cells].reverse()"
      :key="`${cell.place}-${cell.revision}`"
      class="roll__cell"
      :class="{ 'roll__cell--moved': cell.revision > 0 }"
      :data-previous="cell.previous"
      ><span class="roll__char">{{ cell.char }}</span></span
    ></span
  >
</template>

<style scoped>
.roll {
  --roll: 0.5em;

  display: inline-flex;
}

.roll[data-direction='down'] {
  --roll: -0.5em;
}

.roll__cell {
  position: relative;
}

.roll__char {
  display: inline-block;
}

/* The outgoing digit lives in a pseudo-element, so the text content is always
   exactly the current number. */
.roll__cell--moved::before {
  content: attr(data-previous);
  position: absolute;
  inset: 0;
  opacity: 0;
  animation: roll-out 260ms var(--ease);
}

.roll__cell--moved .roll__char {
  animation: roll-in 260ms var(--ease);
}

@keyframes roll-in {
  from {
    opacity: 0;
    transform: translateY(var(--roll));
  }
}

@keyframes roll-out {
  from {
    opacity: 1;
  }

  to {
    opacity: 0;
    transform: translateY(calc(var(--roll) * -1));
  }
}
</style>
