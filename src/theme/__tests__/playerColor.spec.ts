import { describe, expect, it } from 'vitest'
import { playerColorVars, playerPalette } from '../playerColor'

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

const hues = Array.from({ length: 360 }, (_, hue) => hue)

describe('playerPalette', () => {
  it('keeps the ink readable on the whole panel, whatever hue is picked', () => {
    // WCAG AA: 4.5 for the name, 3 for the oversized total and the glyphs.
    for (const hue of hues) {
      const { bright, base, deep, ink } = playerPalette(hue)
      expect(contrast(base, ink), `base of hue ${hue}`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(deep, ink), `deep of hue ${hue}`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(bright, ink), `bright of hue ${hue}`).toBeGreaterThanOrEqual(3)
    }
  })

  it('puts dark ink on light hues and white on dark ones', () => {
    expect(playerPalette(222).ink).toBe('#ffffff')
    expect(playerPalette(0).ink).toBe('#ffffff')
    expect(luminance(playerPalette(55).ink)).toBeLessThan(0.05)
    expect(luminance(playerPalette(145).ink)).toBeLessThan(0.05)
  })

  it('only produces plain hex colours', () => {
    for (const hue of hues) {
      for (const color of Object.values(playerPalette(hue))) expect(color).toMatch(/^#[0-9a-f]{6}$/)
    }
  })

  it('exposes the palette as custom properties', () => {
    expect(playerColorVars(222)).toMatchObject({
      '--player-hue': 222,
      '--player-base': playerPalette(222).base,
      '--player-ink': '#ffffff',
    })
  })
})
