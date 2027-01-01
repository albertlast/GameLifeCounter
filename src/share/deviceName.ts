/** A rough label to tell devices apart in a list; nothing depends on it. */
export function deviceName(userAgent: string, touchPoints = 0): string {
  // iPadOS reports itself as a Mac, but Macs have no touch screen.
  const isIpad = /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)
  // In this order: Android calls itself Linux as well.
  const known = ['iPhone', 'Android', 'Windows', 'Macintosh', 'CrOS', 'Linux']
  const device = isIpad ? 'iPad' : (known.find((name) => userAgent.includes(name)) ?? 'Device')
  const browser = /Edg/.test(userAgent)
    ? 'Edge'
    : /Firefox|FxiOS/.test(userAgent)
      ? 'Firefox'
      : /Chrome|CriOS/.test(userAgent)
        ? 'Chrome'
        : /Safari/.test(userAgent)
          ? 'Safari'
          : ''
  return [device === 'Macintosh' ? 'Mac' : device, browser].filter(Boolean).join(' · ')
}
