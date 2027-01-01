<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import RollingNumber from './RollingNumber.vue'
import { useHoldRepeat } from '../composables/useHoldRepeat'
import { usePendingDelta } from '../composables/usePendingDelta'
import { COUNTER_LABELS } from '../game/types'
import { playerColorVars } from '../theme/playerColor'
import type { CounterKind, Player } from '../game/types'
import type { PlayerStatus } from '../game/status'

const {
  player,
  counters = [],
  step = 1,
  bigStep = 10,
  isFirstPlayer = false,
  status = 'ok',
  isWinner = false,
} = defineProps<{
  player: Player
  counters?: CounterKind[]
  step?: number
  bigStep?: number
  isFirstPlayer?: boolean
  status?: PlayerStatus
  isWinner?: boolean
}>()

const emit = defineEmits<{
  (e: 'life', delta: number): void
  (e: 'counter', kind: CounterKind, delta: number): void
  (e: 'spare'): void
}>()

const pending = usePendingDelta()

/** Light waves running out from where the panel was touched. */
interface Wave {
  id: number
  kind: 'gain' | 'loss'
  x: number
  y: number
  strong: boolean
}

const MAX_WAVES = 4
let waveId = 0
const waves = ref<Wave[]>([])
const touch = { gain: { x: 75, y: 50 }, loss: { x: 25, y: 50 } }

const addWave = (delta: number) => {
  const kind = delta > 0 ? 'gain' : 'loss'
  const wave = { id: ++waveId, kind, ...touch[kind], strong: Math.abs(delta) > step } as const
  waves.value = [...waves.value.slice(1 - MAX_WAVES), wave]
}

const removeWave = (id: number) => {
  waves.value = waves.value.filter((wave) => wave.id !== id)
}

const life = useTemplateRef('life')

/** A big loss knocks the number about. */
const recoil = () => {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  life.value?.animate?.(
    [0, -0.05, 0.04, -0.02, 0].map((x) => ({ transform: `translateX(${x}em)` })),
    { duration: 240, easing: 'ease-out' },
  )
}

const changeLife = (delta: number) => {
  emit('life', delta)
  pending.add(delta)
  addWave(delta)
  if (delta < -step) recoil()
}

const minus = useHoldRepeat({
  onTap: () => changeLife(-step),
  onHold: () => changeLife(-bigStep),
})

const plus = useHoldRepeat({
  onTap: () => changeLife(step),
  onHold: () => changeLife(bigStep),
})

// An external reset (new game) should not leave a stale "-7" floating around.
watch(
  () => player.life,
  (life, previous) => {
    if (Math.abs(life - previous) > Math.max(Math.abs(bigStep) * 4, 100)) pending.reset()
  },
)

const digitCount = computed(() => Math.max(2, player.life.toString().length))

/** 0 to 1: how big a deal the running change is, which sets its size. */
const magnitude = computed(() => Math.min(1, Math.abs(pending.value.value) / bigStep))

const label = computed(() => {
  const state = isWinner ? ', winner' : { ok: '', low: ', low', out: ', out' }[status]
  return `${player.name}: ${player.life} life${state}`
})

const press = (event: PointerEvent, kind: Wave['kind']) => {
  const target = event.currentTarget as HTMLElement
  if (target.setPointerCapture && event.pointerId !== undefined) {
    try {
      target.setPointerCapture(event.pointerId)
    } catch {
      // Not fatal: without capture we still get pointerup on the element.
    }
  }

  // `offsetX/Y` are in the button's own, unrotated space, which is what the
  // wave needs; each button covers one half of the panel.
  const { offsetWidth, offsetHeight } = target
  if (offsetWidth && offsetHeight) {
    touch[kind] = {
      x: (event.offsetX / offsetWidth) * 50 + (kind === 'gain' ? 50 : 0),
      y: (event.offsetY / offsetHeight) * 100,
    }
  }
}
</script>

<template>
  <section
    class="panel"
    :style="{ ...playerColorVars(player.hue), '--digits': digitCount, '--magnitude': magnitude }"
    :data-first="isFirstPlayer ? 'true' : undefined"
    :data-status="status"
    :data-winner="isWinner ? 'true' : undefined"
    :aria-label="label"
  >
    <div class="effects" aria-hidden="true">
      <div class="mood" />
      <template v-if="isWinner">
        <div class="rays" />
        <span v-for="n in 14" :key="n" class="spark" :style="{ '--n': n }" />
      </template>
      <AppIcon v-if="status === 'out'" name="skull" class="fallen" :stroke-width="1.2" />
      <span
        v-for="wave in waves"
        :key="wave.id"
        class="wave"
        :class="[`wave--${wave.kind}`, { 'wave--strong': wave.strong }]"
        :style="{ left: `${wave.x}%`, top: `${wave.y}%` }"
        @animationend="removeWave(wave.id)"
      />
    </div>

    <button
      class="zone zone--minus"
      type="button"
      :aria-label="`Remove ${step} life from ${player.name}`"
      @pointerdown.prevent="
        (event: PointerEvent) => {
          press(event, 'loss')
          minus.start(event.pointerId)
        }
      "
      @pointerup="(event: PointerEvent) => minus.stop(event.pointerId)"
      @pointercancel="(event: PointerEvent) => minus.cancel(event.pointerId)"
      @keydown.enter.prevent="changeLife(-step)"
      @keydown.space.prevent="changeLife(-step)"
    >
      <span class="zone__glyph" :class="{ 'zone__glyph--active': minus.isHolding.value }">
        <AppIcon name="minus" :stroke-width="2.4" />
      </span>
    </button>

    <button
      class="zone zone--plus"
      type="button"
      :aria-label="`Add ${step} life to ${player.name}`"
      @pointerdown.prevent="
        (event: PointerEvent) => {
          press(event, 'gain')
          plus.start(event.pointerId)
        }
      "
      @pointerup="(event: PointerEvent) => plus.stop(event.pointerId)"
      @pointercancel="(event: PointerEvent) => plus.cancel(event.pointerId)"
      @keydown.enter.prevent="changeLife(step)"
      @keydown.space.prevent="changeLife(step)"
    >
      <span class="zone__glyph" :class="{ 'zone__glyph--active': plus.isHolding.value }">
        <AppIcon name="plus" :stroke-width="2.4" />
      </span>
    </button>

    <div class="readout">
      <div class="caption" :class="{ 'caption--busy': pending.visible.value }">
        <p class="name">
          <AppIcon v-if="isWinner" name="trophy" class="name__icon" />
          <AppIcon v-else-if="isFirstPlayer" name="crown" class="name__icon name__crown" />
          <span class="name__text">{{ player.name }}</span>
          <span v-if="isWinner" class="name__tag">wins</span>
          <span v-else-if="status === 'out'" class="name__tag">out</span>
        </p>

        <p class="delta" :class="{ 'delta--visible': pending.visible.value }" aria-hidden="true">
          {{ pending.label.value }}
        </p>
      </div>

      <p ref="life" class="life" role="status"><RollingNumber :value="player.life" /></p>

      <div v-if="counters.length || status === 'out'" class="extras">
        <div v-if="counters.length" class="chips">
          <div v-for="kind in counters" :key="kind" class="chip">
            <button
              class="chip__step touch-target"
              type="button"
              :aria-label="`Remove ${COUNTER_LABELS[kind]} from ${player.name}`"
              @click="emit('counter', kind, -1)"
            >
              <AppIcon name="minus" />
            </button>
            <span class="chip__value" :title="COUNTER_LABELS[kind]">
              <AppIcon :name="kind" class="chip__icon" />
              {{ player.counters[kind] }}
            </span>
            <button
              class="chip__step touch-target"
              type="button"
              :aria-label="`Add ${COUNTER_LABELS[kind]} to ${player.name}`"
              @click="emit('counter', kind, 1)"
            >
              <AppIcon name="plus" />
            </button>
          </div>
        </div>
        <button
          v-if="status === 'out'"
          class="spare"
          type="button"
          :aria-label="`${player.name} plays on`"
          @click="emit('spare')"
        >
          Play on
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.panel {
  /* What is left of the height once the hub, which may reach 28px into the seat
     from the edge, the caption and the extras have had their share. */
  --extras-height: 0px;
  --life-height: min(60cqh, calc((100cqh - 64px - max(8cqh, 18px) - var(--extras-height)) / 1.04));
  --life-size: min(var(--life-height), calc(var(--life-width) / var(--digits, 2)));

  position: relative;
  isolation: isolate;
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border: var(--panel-border);
  border-radius: var(--panel-radius);
  background: var(--panel-bg);
  box-shadow: var(--panel-shadow);
  color: var(--panel-fg);
  font-family: var(--font-display);
  transition: color var(--dur-slow) var(--ease);
}

.panel:has(.extras) {
  --extras-height: 32px;
}

/* Inside the panel: the seat clips whatever sticks out of it. */
.panel[data-first='true']::after {
  content: '';
  position: absolute;
  inset: 0;
  border: 3px solid currentColor;
  border-radius: inherit;
  opacity: 0.75;
  pointer-events: none;
}

/* ── Tap zones ─────────────────────────────────────────────────────────
   Each half of the panel is one button, running underneath the readout; the
   glyph only marks it. */
.zone {
  position: absolute;
  inset: 0 50% 0 0;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  padding: var(--panel-pad);
  color: inherit;
}

.zone--plus {
  inset: 0 0 0 50%;
  justify-content: flex-end;
}

.zone:focus-visible {
  outline-color: currentColor;
  outline-offset: -6px;
}

.zone__glyph {
  display: grid;
  place-items: center;
  width: var(--zone-size);
  aspect-ratio: 1;
  border: var(--zone-border);
  border-radius: var(--zone-radius);
  background: var(--zone-bg);
  font-size: var(--zone-icon);
  opacity: var(--zone-opacity);
  pointer-events: none;
  transition:
    transform var(--dur-fast) var(--ease),
    opacity var(--dur-fast) var(--ease);
}

.zone:active .zone__glyph,
.zone__glyph--active {
  opacity: 1;
  transform: scale(0.88);
}

/* ── Readout ───────────────────────────────────────────────────────────── */
.readout {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: calc(var(--life-size) * 0.12);
  min-width: 0;
  pointer-events: none;
}

.caption {
  position: relative;
  display: grid;
  place-items: center;
  font-size: clamp(12px, min(5cqh, 5.5cqw), 30px);
}

.name {
  display: flex;
  align-items: center;
  gap: 0.4em;
  max-width: 78cqw;
  font-weight: 600;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  white-space: nowrap;
  opacity: var(--name-opacity);
  transition:
    opacity var(--dur) var(--ease),
    transform var(--dur) var(--ease);
}

.name__text {
  overflow: hidden;
  text-overflow: ellipsis;
}

.name__icon {
  font-size: 1.35em;
}

.name__tag {
  padding: 0 0.5em;
  border-radius: 999px;
  background: currentColor;
  font-size: 0.82em;
  letter-spacing: 0.06em;
}

/* `currentColor` is the pill, so the word is cut out in the panel's colour. */
.name__tag::first-line {
  color: var(--tag-fg, var(--player-deep));
}

/* The running change takes the name's place and grows with the damage. */
.caption--busy .name {
  opacity: 0;
  transform: translateY(-0.5em);
}

.delta {
  position: absolute;
  bottom: -0.1em;
  font-size: calc(1em * (1.25 + 1.15 * var(--magnitude, 0)));
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  white-space: nowrap;
  opacity: 0;
  transform: translateY(0.4em);
  transition:
    opacity var(--dur) var(--ease),
    transform var(--dur) var(--ease),
    font-size var(--dur) var(--ease);
}

.delta--visible {
  opacity: 1;
  transform: none;
}

.life {
  font-size: var(--life-size);
  font-weight: var(--life-weight);
  font-variant-numeric: tabular-nums;
  letter-spacing: var(--life-letter-spacing);
  line-height: 0.8;
  text-shadow: var(--life-shadow);
}

.extras,
.chips {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.5em;
}

.extras {
  font-size: clamp(11px, min(4.4cqh, 5cqw), 24px);
}

.chip {
  display: flex;
  align-items: center;
  gap: 0.3em;
  padding: 0.2em 0.4em;
  border: 1px solid var(--chip-border);
  border-radius: 999px;
  background: var(--chip-bg);
  font-variant-numeric: tabular-nums;
  pointer-events: auto;
}

.chip__value {
  display: flex;
  align-items: center;
  gap: 0.25em;
  min-width: 2.1em;
  justify-content: center;
  font-weight: 700;
}

.chip__icon {
  font-size: 1.15em;
}

.chip__step {
  display: grid;
  place-items: center;
  padding: 0.2em;
  border-radius: 999px;
  opacity: 0.85;
}

.chip__step:active {
  transform: scale(0.9);
}

.spare {
  padding: 0.3em 0.9em;
  border: 1px solid currentColor;
  border-radius: 999px;
  font-weight: 600;
  letter-spacing: 0.04em;
  white-space: nowrap;
  pointer-events: auto;
}

.spare:active {
  transform: scale(0.95);
}

/* ── Effects ───────────────────────────────────────────────────────────── */
.effects,
.mood {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.mood {
  opacity: 0;
  transition: opacity var(--dur-slow) var(--ease);
}

.wave {
  position: absolute;
  width: 90cqmax;
  aspect-ratio: 1;
  margin: -45cqmax 0 0 -45cqmax;
  border-radius: 50%;
  opacity: 0;
  animation: wave 620ms ease-out;
}

.wave--gain {
  background: radial-gradient(
    closest-side,
    rgb(255 255 255 / 0.1),
    rgb(255 255 255 / 0.5) 82%,
    transparent
  );
}

.wave--loss {
  background: radial-gradient(closest-side, rgb(0 0 0 / 0.12), rgb(0 0 0 / 0.5) 82%, transparent);
}

.wave--strong {
  width: 170cqmax;
  margin: -85cqmax 0 0 -85cqmax;
}

@keyframes wave {
  from {
    opacity: 0.9;
    transform: scale(0.04);
  }

  to {
    opacity: 0;
    transform: scale(1);
  }
}

/* Low: the edges close in, slowly breathing. */
.panel[data-status='low'] .mood {
  background: radial-gradient(75% 75% at 50% 50%, transparent 30%, rgb(0 0 0 / 0.75) 115%);
  opacity: 1;
  animation: breathe 2.6s ease-in-out infinite;
}

.panel[data-status='low'] .life {
  animation: heartbeat 2.6s ease-in-out infinite;
}

@keyframes breathe {
  50% {
    opacity: 0.35;
  }
}

@keyframes heartbeat {
  0%,
  24%,
  100% {
    transform: none;
  }

  8% {
    transform: scale(1.045);
  }

  16% {
    transform: scale(1.01);
  }

  20% {
    transform: scale(1.03);
  }
}

/* Out: the colour drains away. */
.panel[data-status='out'] {
  --tag-fg: #1a1c23;
  --chip-bg: rgb(255 255 255 / 0.08);
  --chip-border: rgb(255 255 255 / 0.25);

  color: #c9cdd8;
}

.panel[data-status='out'] .mood {
  background: linear-gradient(
    160deg,
    color-mix(in oklab, var(--player-deep) 16%, #24262e),
    color-mix(in oklab, var(--player-deep) 8%, #101116)
  );
  opacity: 1;
  animation: drain 700ms var(--ease);
}

.panel[data-status='out'] .life {
  opacity: 0.75;
  text-shadow: none;
}

.panel[data-status='out'] .zone__glyph {
  opacity: 0.35;
}

.fallen {
  position: absolute;
  inset: 0;
  margin: auto;
  font-size: min(92cqh, 92cqw);
  opacity: 0.06;
  animation: fall 700ms var(--ease);
}

@keyframes drain {
  from {
    opacity: 0;
  }
}

@keyframes fall {
  from {
    opacity: 0;
    transform: scale(1.35);
  }
}

/* Winner: rays behind the number and one burst of sparks. The delay lets a
   hasty tap be taken back before the party starts. */
.rays {
  position: absolute;
  inset: 50% auto auto 50%;
  width: 144cqmax;
  aspect-ratio: 1;
  margin: -72cqmax 0 0 -72cqmax;
  background: repeating-conic-gradient(currentColor 0deg 9deg, transparent 9deg 24deg);
  mask: radial-gradient(closest-side, #000 10%, transparent);
  opacity: 0.16;
  animation:
    dawn 900ms var(--ease) 500ms backwards,
    spin 40s linear 500ms 2;
}

.spark {
  --angle: calc(var(--n) * 360deg / 14);

  position: absolute;
  inset: 50% auto auto 50%;
  width: min(2.4cqmin, 14px);
  aspect-ratio: 1;
  border-radius: 2px;
  background: currentColor;
  opacity: 0;
  animation: spark 1100ms cubic-bezier(0.1, 0.7, 0.3, 1) calc(500ms + mod(var(--n), 3) * 70ms) 2;
}

.panel[data-winner='true'] .life {
  animation: crowned 700ms var(--ease) 500ms;
}

@keyframes dawn {
  from {
    opacity: 0;
  }
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes spark {
  from {
    opacity: 1;
    transform: rotate(var(--angle)) translateX(8cqmin) scale(1.2);
  }

  to {
    opacity: 0;
    transform: rotate(var(--angle)) translateX(calc(38cqmin + mod(var(--n), 3) * 9cqmin))
      rotate(160deg) scale(0.3);
  }
}

@keyframes crowned {
  40% {
    transform: scale(1.14);
  }
}

/* ── Seats that are short on room ──────────────────────────────────────
   All of these must stay after the base rules: a container query adds no
   specificity of its own. */

/* Three seats across: the glyphs move to the corners of the eye and the chips
   shed their padding. */
@container (max-width: 170px) {
  .panel {
    --life-width: 84cqw;
  }

  .name {
    max-width: 64cqw;
    letter-spacing: 0.02em;
  }

  /* No room for both, and the panel itself already says it. */
  .name__tag {
    display: none;
  }

  .chip {
    gap: 0.1em;
    padding: 0.15em 0.2em;
  }
}

/*
  Many seats stacked on a landscape screen leave each one a flat strip. There
  is no height for a column of name, total and counters, but plenty of width,
  so the readout becomes a single line with the total in the middle.
  ControlHub moves aside at the same seat height.
*/
@container (max-height: 140px) and (min-width: 480px) {
  .panel {
    --life-size: min(74cqh, calc(30cqw / var(--digits, 2)));
  }

  .readout {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    gap: 16px;
    width: 100%;
  }

  .caption {
    place-items: center end;
    font-size: clamp(11px, 15cqh, 20px);
  }

  .name {
    max-width: 24cqw;
  }

  .delta {
    bottom: auto;
  }

  .life {
    grid-column: 2;
  }

  .extras {
    flex-wrap: nowrap;
    justify-self: start;
    font-size: clamp(11px, 16cqh, 18px);
  }

  .chips {
    flex-wrap: nowrap;
  }

  /* The right half belongs to the counters and the hub. */
  .spare {
    position: absolute;
    top: 50%;
    left: 11cqw;
    padding: 0.1em 0.7em;
    translate: 0 -50%;
  }

  .zone__glyph {
    width: min(64cqh, 60px);
    font-size: min(34cqh, 28px);
  }
}

@container (max-height: 140px) and (min-width: 480px) and (max-width: 640px) {
  .name {
    max-width: 18cqw;
  }

  .name__tag {
    display: none;
  }
}

/*
  The same strips on a portrait phone have neither. The hub sits on the edge
  between two of them, so the top and bottom centre stay empty: everything but
  the total moves into the corners.
*/
@container (max-height: 180px) and (max-width: 479.98px) {
  [data-stacked='true'] .panel {
    --life-height: 62cqh;
  }

  [data-stacked='true'] .readout {
    position: static;
  }

  [data-stacked='true'] .caption {
    position: absolute;
    top: 8px;
    left: 12px;
    font-size: clamp(11px, 8cqh, 14px);
  }

  [data-stacked='true'] .name {
    max-width: max(32cqw, min(100cqw - 24px, 110px));
  }

  [data-stacked='true'] .delta {
    left: 0;
    bottom: auto;
    top: 0;
  }

  [data-stacked='true'] .extras {
    position: absolute;
    inset: auto 12px 8px;
    flex-wrap: nowrap;
    justify-content: space-between;
    font-size: 11px;
  }

  [data-stacked='true'] .chips {
    flex: 1;
    flex-wrap: nowrap;
    justify-content: space-between;
  }

  [data-stacked='true'] .spare {
    position: absolute;
    right: 0;
    bottom: calc(100cqh - 16px);
    transform: translateY(100%);
  }
}

/*
  The other players beside one's own seat can get smaller still. They keep
  their life buttons, while counters are only shown, not changed: that is what
  the owner's device and the whole table are for.
*/
@container (max-height: 180px) and (max-width: 170px) {
  [data-own-seat='true'] .chip__step,
  [data-own-seat='true'] .panel[data-status='out'] .chips {
    display: none;
  }

  [data-own-seat='true'] .name {
    max-width: calc(100cqw - 24px);
  }

  [data-own-seat='true'] .spare {
    right: auto;
    bottom: 0;
    left: 50%;
    padding: 0.1em 0.8em;
    transform: translateX(-50%);
  }
}

@container (max-height: 90px) and (min-width: 171px) and (max-width: 479.98px) {
  [data-own-seat='true'] .chip__step,
  [data-own-seat='true'] .panel[data-status='out'] .chips {
    display: none;
  }

  [data-own-seat='true'] .extras {
    inset: 6px 44px auto auto;
  }

  [data-own-seat='true'] .chips {
    flex-direction: column;
    gap: 3px;
  }

  [data-own-seat='true'] .spare {
    bottom: auto;
    top: 0;
    padding: 0.1em 0.8em;
    transform: none;
  }
}
</style>
