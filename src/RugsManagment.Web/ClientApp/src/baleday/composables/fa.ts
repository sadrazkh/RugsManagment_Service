/** نمایش فارسی اندازه و شماره؛ ممیز همه‌جا «٫» است چون نقطه در متن فارسی گم می‌شود. */
import { toPersianDigits } from '@/lib/format'
import { metersText, pieceArea, type RugRow, type RugSpec } from '../model'

export const fa = (value: number | string): string => toPersianDigits(value)

/** ۲۰۸ → «۲٫۰۸» */
export const faMeters = (cm: number): string => fa(metersText(cm).replace('.', '٫'))

/** صدم متر مربع → «۱۳٫۵۱» */
export function faArea(hundredths: number): string {
  const whole = String(Math.floor(hundredths / 100)).replace(/\B(?=(\d{3})+$)/g, '٬')
  return fa(`${whole}٫${String(hundredths % 100).padStart(2, '0')}`)
}

/** هدف عدل: «۱۳» یا «۱۳٫۵» */
export const faTarget = (m2: number): string => fa(String(Math.round(m2 * 100) / 100).replace('.', '٫'))

export const faSize = (row: Pick<RugRow, 'lengthCm' | 'widthCm'>): string => `${faMeters(row.lengthCm)} × ${faMeters(row.widthCm)}`

/** «3911 - 3960» → «۳۹۱۱ تا ۳۹۶۰»؛ خط تیره وسط متن راست‌به‌چپ جای دو عدد را مبهم می‌کند. */
export const faSerial = (serial: string): string => fa(serial.replace(/^(\d+)\s*-\s*(\d+)$/, '$1 تا $2'))

export const rowArea = (row: Pick<RugRow, 'lengthCm' | 'widthCm' | 'qty'>): number => pieceArea(row.lengthCm, row.widthCm) * row.qty

/** مشخصات کوتاه برای یک خط: حاشیه فقط وقتی با متن فرق دارد گفته می‌شود. */
export function shortSpec(spec: RugSpec): string {
  const color = spec.borderColor && spec.borderColor !== spec.bgColor ? `${spec.bgColor || '؟'} با حاشیهٔ ${spec.borderColor}` : spec.bgColor
  return [color, spec.pattern, spec.origin, spec.material].filter(Boolean).join('، ')
}
