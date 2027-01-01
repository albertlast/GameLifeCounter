/**
 * What a device needs to find a shared table: the room, and the secret that
 * keeps strangers out of it. Both travel in the URL fragment, which browsers
 * never send to the web server.
 */
export interface TableLink {
  room: string
  secret: string
}

export const LINK_TEST_HASH = '#link-test'
export const TABLE_HASH = '#table'

/** Without 0/o, 1/l/i, so a link can also be typed. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
const ROOM_LENGTH = 8
const SECRET_LENGTH = 20

export function randomText(length: number): string {
  let text = ''
  while (text.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length))) {
      // Drop the uneven tail of the byte range, so every letter is as likely.
      if (byte < 256 - (256 % ALPHABET.length) && text.length < length) {
        text += ALPHABET[byte % ALPHABET.length]
      }
    }
  }
  return text
}

export const createTableLink = (): TableLink => ({
  room: randomText(ROOM_LENGTH),
  secret: randomText(SECRET_LENGTH),
})

export const toHash = (page: string, link: TableLink): string =>
  `${page}=${link.room}.${link.secret}`

export function parseHash(page: string, hash: string): TableLink | null {
  if (!hash.startsWith(`${page}=`)) return null
  const match = hash.slice(page.length + 1).match(/^([a-z2-9]{8})\.([a-z2-9]{20})$/)
  return match ? { room: match[1]!, secret: match[2]! } : null
}
