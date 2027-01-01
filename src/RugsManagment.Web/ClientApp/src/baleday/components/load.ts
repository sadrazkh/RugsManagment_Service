/** پر بودن عدل به زبان خودش و رنگش؛ رنگ هیچ‌جا تنها نمی‌ماند. */
import type { BaleLoad } from '../model'

export const LOAD_WORD: Record<BaleLoad, string> = { empty: 'خالی', filling: 'جا دارد', full: 'پر شد', over: 'سنگین شد' }
export const LOAD_BAR: Record<BaleLoad, string> = { empty: 'bg-outline-variant', filling: 'bg-chart-3', full: 'bg-success', over: 'bg-error' }
export const LOAD_TEXT: Record<BaleLoad, string> = { empty: 'text-on-surface-variant', filling: 'text-chart-3', full: 'text-success', over: 'text-error' }

/** نوار تا ۱۲۵٪ هدف جا دارد تا «از هدف گذشته» هم دیده شود. */
export const BAR_SPAN = 1.25
export const barWidth = (area: number, targetM2: number): string =>
  `${targetM2 > 0 ? Math.min(100, (area / 100 / targetM2 / BAR_SPAN) * 100) : 0}%`
