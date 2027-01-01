import type { BaleDoc } from '../model'

/**
 * «برگردان» و «دوباره» کل سند را عوض می‌کنند، ولی دو چیز نباید با آن جابه‌جا شود:
 *  - مشخصات دفتر و مهرها که در تاریخچه نیستند؛ اگر شمارهٔ محمولهٔ فرستاده‌شده پاک شود همان دفتر بی هشدار دوباره می‌رود.
 *  - عدلی که الان سرش ایستاده؛ وگرنه پس گرفتنِ یک اصلاح در عدل ۱، فرش بعدی را بی‌خبر در عدل ۱ می‌گذاشت. فقط وقتی خودِ
 *    عدلی رفته یا آمده، عدل جاری همان است که آن موقع بود.
 */
export function settleRestored(restored: BaleDoc, before: BaleDoc): BaleDoc {
  const { title, date, targetM2, exportedAt, sentShipmentNumber } = before
  const had = new Set(before.bales.map((b) => b.id))
  const stay = restored.bales.every((b) => had.has(b.id)) && restored.bales.some((b) => b.id === before.currentBaleId)
  const currentBaleId = stay ? before.currentBaleId : restored.currentBaleId
  return { ...restored, title, date, targetM2, exportedAt, sentShipmentNumber, currentBaleId }
}
