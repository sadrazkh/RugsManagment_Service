/**
 * «بعد از آخرین خروجی تغییر کرده»: از ساعت‌های سند درنمی‌آید، چون خودِ مهر خروجی و حتی عوض کردن عدل جاری `updatedAt` را
 * جلو می‌برد. پس اثر انگشت محتوا کنار دستگاه نگه داشته می‌شود و با محتوای الان سنجیده می‌شود.
 */
import type { BaleDoc } from '../model'
import { readLocal, writeLocal } from './local'

const key = (docId: string) => `baleday:export:${docId}`

/** فقط آنچه در اکسل می‌رود؛ عدل جاری و هدف و شناسه‌ها نه. */
export function contentMark(doc: BaleDoc): string {
  const content = doc.bales.filter((b) => b.rows.length > 0).map((b) => [b.number, b.rows.map((r) => [r.serial, r.qty, r.lengthCm, r.widthCm, Object.values(r.spec), ...(r.prevNo ? [r.prevNo] : [])])])
  const text = JSON.stringify([doc.date, doc.title, content])
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return `${text.length}-${(hash >>> 0).toString(36)}`
}

export function rememberExport(doc: BaleDoc): void {
  writeLocal(key(doc.id), contentMark(doc))
}

export function changedSinceExport(doc: BaleDoc): boolean {
  if (!doc.exportedAt) return false
  const mark = readLocal(key(doc.id))
  // دفتری که از دستگاه دیگر آمده یادداشت ندارد؛ مهر خروجی خودش چند میلی‌ثانیه جلوتر می‌نشیند
  return mark ? mark !== contentMark(doc) : Date.parse(doc.updatedAt) - Date.parse(doc.exportedAt) > 2000
}
