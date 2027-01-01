/** یادآوری‌های نرم «پایان کار»: هیچ‌کدام جلوی خروجی را نمی‌گیرند. */
import { SPEC_FIELDS, baleLoad, totalsOf, type BaleDoc, type BaleEntry, type SpecField } from '../model'

export interface MissingSpec {
  field: SpecField
  rowIds: string[]
  /** اولین عدلی که چنین ردیفی دارد، برای «نشانم بده» */
  baleId: string
}

export function missingSpecs(doc: BaleDoc): MissingSpec[] {
  const out: MissingSpec[] = []
  for (const field of SPEC_FIELDS) {
    const hits = doc.bales.flatMap((b) => b.rows.filter((r) => !r.spec[field]).map((r) => ({ id: r.id, baleId: b.id })))
    if (hits.length > 0) out.push({ field, rowIds: hits.map((h) => h.id), baleId: hits[0].baleId })
  }
  return out
}

export function heavyBales(doc: BaleDoc): BaleEntry[] {
  return doc.bales.filter((b) => baleLoad(totalsOf(b.rows).area, doc.targetM2) === 'over')
}
