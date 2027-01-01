/**
 * از نام فایل عکس به فرشِ محموله: برعکس `photoFiles` در model.ts («عدل 3 - فرش 3911 تا 3960 - 1.jpg»، «عدل 3 - 1.jpg»).
 *
 * فرش فقط از روی شماره پیدا می‌شود، نه عدل: شاید بعد از ورود، فرش در سامانه به عدل دیگری رفته باشد. شمارهٔ عدل فقط وقتی به
 * کار می‌آید که دو شماره در نام فایل یک شکل شده باشند.
 */
import { normalizeDigits } from '@/lib/money'

export interface PhotoName {
  bale: number
  /** کلید مقایسهٔ شمارهٔ فرش؛ null یعنی عکس کل عدل */
  serial: string | null
}

export interface ShipmentRow {
  rugId: string
  serial: string | null
  baleNumber: number
}

export interface MatchedPhoto<T> {
  item: T
  rugId: string
  serial: string
}

export interface PhotoMatch<T> {
  matched: MatchedPhoto<T>[]
  /** عکس کل عدل؛ سامانه برای فایلِ عدل یا محموله جایی ندارد */
  bales: T[]
  /** نامش خوانده نشد، یا فرشش در این محموله نیست */
  unknown: T[]
}

const plain = (text: string) =>
  normalizeDigits(text).normalize('NFC').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim().toLowerCase()

/** همان تبدیلی که `photoFiles` برای گذاشتن شماره در نام فایل می‌کند. */
const serialKey = (serial: string) => plain(serial.replace(' - ', ' تا ').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_'))

// « (2)» ته نام را هم `photoFiles` می‌گذارد و هم ویندوز برای فایل تکراری
const NAME = /^عدل (\d+)(?: - فرش (.+))? - \d+(?: ?\(\d+\))*\.jpe?g$/

/** مسیر پوشه هم پذیرفته است؛ null یعنی نام دفتر عدل‌بندی نیست. */
export function parsePhotoName(path: string): PhotoName | null {
  const m = NAME.exec(plain(path.split(/[\\/]/).at(-1)!))
  return m ? { bale: Number(m[1]), serial: m[2] ?? null } : null
}

export function matchPhotos<T>(items: readonly T[], nameOf: (item: T) => string, rows: readonly ShipmentRow[]): PhotoMatch<T> {
  const bySerial = new Map<string, ShipmentRow[]>()
  for (const row of rows) {
    if (row.serial === null) continue
    const key = serialKey(row.serial)
    bySerial.set(key, [...(bySerial.get(key) ?? []), row])
  }

  const result: PhotoMatch<T> = { matched: [], bales: [], unknown: [] }
  for (const item of items) {
    const name = parsePhotoName(nameOf(item))
    if (name?.serial === null) {
      result.bales.push(item)
      continue
    }
    const candidates = name ? bySerial.get(name.serial!) ?? [] : []
    const exact = candidates.length > 1 ? candidates.filter((r) => r.baleNumber === name!.bale) : candidates
    if (exact.length === 1) result.matched.push({ item, rugId: exact[0].rugId, serial: exact[0].serial! })
    else result.unknown.push(item)
  }
  return result
}
