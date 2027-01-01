/**
 * Turns a player's stored hue into the colours the themes paint with.
 *
 * Players pick an HSL hue, but HSL lightness says little about how light a
 * colour looks: yellow at 50% is nearly white, blue at 50% nearly black. The
 * palette is therefore built in OKLCH, where equal lightness looks equal, and
 * comes with the ink that stays readable on it.
 */
export interface PlayerPalette {
  /** Lit end of the panel gradient. */
  bright: string
  /** The identity colour itself. */
  base: string
  /** Shaded end of the panel gradient. */
  deep: string
  /** Light accent for dark surfaces: borders, glows, markers. */
  tint: string
  /** Text and icons on top of `bright`, `base` and `deep`. */
  ink: string
}

type Triple = [number, number, number]

/** Above this OKLCH lightness a pure hue only looks like itself when light. */
const LIGHT_HUE = 0.72

function hueToLinearRgb(hue: number): Triple {
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12
    const value = 0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return [channel(0), channel(8), channel(4)]
}

function linearRgbToOklab([r, g, b]: Triple): Triple {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function oklchToLinearRgb(lightness: number, chroma: number, angle: number): Triple {
  const a = chroma * Math.cos(angle)
  const b = chroma * Math.sin(angle)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

const inGamut = (rgb: Triple) => rgb.every((value) => value >= -0.0001 && value <= 1.0001)

function toHex(rgb: Triple): string {
  return `#${rgb
    .map((value) => {
      const linear = Math.min(1, Math.max(0, value))
      const encoded = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055
      return Math.round(encoded * 255)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')}`
}

/** The most vivid sRGB colour at this lightness and hue, up to `maxChroma`. */
function vivid(lightness: number, angle: number, maxChroma = 0.4): string {
  let low = 0
  let high = maxChroma
  for (let i = 0; i < 18; i++) {
    const middle = (low + high) / 2
    if (inGamut(oklchToLinearRgb(lightness, middle, angle))) low = middle
    else high = middle
  }
  return toHex(oklchToLinearRgb(lightness, low, angle))
}

const cache = new Map<number, PlayerPalette>()

export function playerPalette(hue: number): PlayerPalette {
  const cached = cache.get(hue)
  if (cached) return cached

  const [pure, a, b] = linearRgbToOklab(hueToLinearRgb(hue))
  const angle = Math.atan2(b, a)
  const light = pure >= LIGHT_HUE
  const base = light ? Math.min(0.88, Math.max(0.74, pure - 0.06)) : 0.53

  const palette: PlayerPalette = {
    bright: vivid(base + (light ? 0.05 : 0.06), angle),
    base: vivid(base, angle),
    deep: vivid(base - (light ? 0.1 : 0.14), angle),
    tint: vivid(0.8, angle, 0.16),
    ink: light ? vivid(0.2, angle, 0.04) : '#ffffff',
  }
  cache.set(hue, palette)
  return palette
}

/** The palette as custom properties, to spread onto an element's style. */
export function playerColorVars(hue: number): Record<string, string | number> {
  const palette = playerPalette(hue)
  return {
    '--player-hue': hue,
    '--player-bright': palette.bright,
    '--player-base': palette.base,
    '--player-deep': palette.deep,
    '--player-tint': palette.tint,
    '--player-ink': palette.ink,
  }
}
