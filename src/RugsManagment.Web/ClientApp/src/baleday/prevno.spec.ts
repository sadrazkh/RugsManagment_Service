import { describe, expect, it } from 'vitest'
import { addRows, emptySpec, newDoc, parseDoc, serializeDoc, suggestSerial, updateRow, type AddMode, type BaleDoc } from './model'

const input = (serial: string, prevNo?: string, qty = 1) => ({ serial, qty, lengthCm: 208, widthCm: 210, spec: emptySpec(), prevNo })

function add(doc: BaleDoc, serial: string, prevNo?: string, qty = 1, mode: AddMode = 'lot'): BaleDoc {
  const r = addRows(doc, input(serial, prevNo, qty), mode)
  if (!r.ok) throw new Error(r.problem.message)
  return r.value.doc
}
const rows = (doc: BaleDoc) => doc.bales[0].rows

describe('شمارهٔ قبلی', () => {
  it('متن آزاد است، ارقامش لاتین می‌شود و تکراری‌اش مجاز است', () => {
    const doc = add(add(newDoc('2027-01-01'), '1', ' ۱۲/الف  ۴۵ '), '2', '12/الف 45')
    expect(rows(doc).map((r) => r.prevNo)).toEqual(['12/الف 45', '12/الف 45'])
  })

  it('خودش زیاد نمی‌شود و در شمارهٔ پیشنهادی اثری ندارد', () => {
    const doc = add(newDoc('2027-01-01'), '3911', '500', 3, 'separate')
    expect(rows(doc).map((r) => r.prevNo)).toEqual(['500', '500', '500'])
    expect(suggestSerial(doc, '3913')).toBe('3914')
  })

  it('نگفته اصلاً در ردیف نیست، پس دفترهای قبلی همان‌اند', () => {
    const doc = add(newDoc('2027-01-01'), '1', '  ')
    expect('prevNo' in rows(doc)[0]).toBe(false)
  })

  it('ویرایش: نگفتن دست نمی‌زند، خالی پاک می‌کند، متن عوض می‌کند', () => {
    const doc = add(newDoc('2027-01-01'), '1', '77')
    const edit = (prevNo?: string) => {
      const r = updateRow(doc, rows(doc)[0].id, input('1', prevNo))
      if (!r.ok) throw new Error(r.problem.message)
      return rows(r.value)[0].prevNo
    }
    expect([edit(undefined), edit(''), edit('88')]).toEqual(['77', undefined, '88'])
  })

  it('در فایل دفتر می‌رود و برمی‌گردد', () => {
    const doc = add(newDoc('2027-01-01'), '1', 'ب-77')
    expect(parseDoc(serializeDoc(doc))).toEqual(doc)
  })
})
