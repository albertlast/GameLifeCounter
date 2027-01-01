/** Short vibration for a tap. Does nothing where unsupported, e.g. in Safari. */
export const supportsHaptics = () =>
  typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'

export function buzz(milliseconds: number): void {
  if (supportsHaptics()) navigator.vibrate(milliseconds)
}
