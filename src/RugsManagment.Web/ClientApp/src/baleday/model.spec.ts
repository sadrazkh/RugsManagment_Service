import { describe, expect, it } from 'vitest'
import {
  addRows,
  baleLoad,
  currentBale,
  docTotals,
  emptySpec,
  knownValues,
  moveRows,
  newDoc,
  parseDoc,
  parseSerial,
  parseSizeCm,
  patchSpec,
  pieceArea,
  removeBale,
  removeRows,
  selectBale,
  serializeDoc,
  startNextBale,
  suggestSerial,
  updateRow,
  type AddMode,
  type BaleDoc,
  type RowInput,
} from './model'

const input = (serial: string, l = 208, w = 210, qty = 1): RowInput => ({ serial, qty, lengthCm: l, widthCm: w, spec: emptySpec() })

function add(doc: BaleDoc, row: RowInput, mode?: AddMode): BaleDoc {
  const r = addRows(doc, row, mode)
  if (!r.ok) throw new Error(r.problem.message)
  return r.value.doc
}

const fresh = () => newDoc('2026-09-06')

describe('اندازه', () => {
  it.each([
    ['208', 208], ['2.08', 208], ['۲٫۰۸', 208], ['۲/۰۸', 208], ['2.1', 210], ['2', 200], ['12', 1200], ['13', 13], ['40', 40], ['.5', null],
    ['2.', 200], ['', null], ['2.085', null], ['4', 400], ['3001', null], ['0.04', null], ['0.4', 40], ['abc', null],
  ])('«%s» → %s', (text, cm) => expect(parseSizeCm(text)).toBe(cm))

  it('مساحت مثل ROUND سرور: ۲٫۳۰ × ۱٫۶۵ = ۳٫۸۰ و ۰٫۴۰ × ۰٫۴۰ = ۰٫۱۶', () => {
    expect(pieceArea(230, 165)).toBe(380)
    expect(pieceArea(40, 40)).toBe(16)
    expect(pieceArea(208, 210)).toBe(437)
  })
})

describe('شماره', () => {
  it.each([['۳۷۷۸', '3778'], ['3911-3960', '3911 - 3960'], ['3911 تا 3960', '3911 - 3960'], ['5 - 5', '5'], ['A-12', 'A-12'], ['0123', '0123']])(
    '«%s» → %s', (text, display) => expect(parseSerial(text)).toMatchObject({ ok: true, value: { display } }),
  )
  it.each(['', '3960-3911', '3911-', '3911 3960', '1-20000'])('«%s» نادرست است', (t) => expect(parseSerial(t).ok).toBe(false))
})

describe('ثبت', () => {
  it('عدل ۱ نمونهٔ بازرگان: ۴ تخته، ۱۳٫۵۱ متر', () => {
    let doc = fresh()
    for (const [s, l, w] of [['3778', 208, 210], ['3779', 230, 171], ['3780', 200, 145], ['3781', 188, 123]] as const) doc = add(doc, input(s, l, w))
    expect(docTotals(doc)).toEqual({ rows: 4, pieces: 4, area: 1351, bales: 1 })
  })

  it('دسته: «3911» × ۵۰ یک ردیف با بازه، ۸ متر', () => {
    const doc = add(fresh(), input('3911', 40, 40, 50))
    expect(currentBale(doc).rows).toMatchObject([{ serial: '3911 - 3960', qty: 50 }])
    expect(docTotals(doc).area).toBe(800)
  })

  it('جدا جدا: پنج ردیف پشت سر هم', () => {
    const doc = add(fresh(), input('100', 200, 300, 5), 'separate')
    expect(currentBale(doc).rows.map((r) => r.serial)).toEqual(['100', '101', '102', '103', '104'])
  })

  it('بازهٔ بلندتر از تعداد مجاز است (۳۹۸۵ - ۴۰۰۳ با ۱۰ تخته)، کوتاه‌تر نه', () => {
    expect(addRows(fresh(), input('3985 - 4003', 40, 40, 10)).ok).toBe(true)
    expect(addRows(fresh(), input('3985 - 3990', 40, 40, 10))).toMatchObject({ ok: false, problem: { field: 'qty' } })
  })

  it('شمارهٔ تکراری و داخل دسته رد می‌شود و ردیف قبلی را نشان می‌دهد؛ سند دست نمی‌خورد', () => {
    const doc = add(fresh(), input('3911', 40, 40, 50))
    const rowId = currentBale(doc).rows[0].id
    expect(addRows(doc, input('3920'))).toMatchObject({ ok: false, problem: { field: 'serial', conflictRowId: rowId } })
    expect(addRows(doc, input('3905', 200, 200, 10), 'separate').ok).toBe(false)
    expect(docTotals(doc).rows).toBe(1)
  })

  it('شمارهٔ بعدی دنبال آخرین ثبت است و از شمارهٔ مصرف‌شده می‌پرد', () => {
    let doc = add(fresh(), input('3911', 40, 40, 50))
    expect(suggestSerial(doc, '3911 - 3960')).toBe('3961')
    doc = add(doc, input('3910'))
    expect(suggestSerial(doc, '3910')).toBe('3961')
    expect(suggestSerial(doc, 'A-12')).toBe('')
    expect(suggestSerial(doc, null)).toBe('')
  })
})

describe('ویرایش و جابه‌جایی', () => {
  it('ویرایش همان شماره خطای تکراری نمی‌دهد ولی شمارهٔ دیگری چرا', () => {
    const doc = add(add(fresh(), input('1')), input('2'))
    const [a] = currentBale(doc).rows
    const changed = updateRow(doc, a.id, input('1', 300, 200))
    expect(changed.ok && currentBale(changed.value).rows[0]).toMatchObject({ serial: '1', lengthCm: 300 })
    expect(updateRow(doc, a.id, input('2')).ok).toBe(false)
  })

  it('بالا بردن تعداد در ویرایش شماره را بازه می‌کند', () => {
    const doc = add(fresh(), input('10'))
    const r = updateRow(doc, currentBale(doc).rows[0].id, input('10', 40, 40, 5))
    expect(r.ok && currentBale(r.value).rows[0].serial).toBe('10 - 14')
  })

  it('مشخصات گروهی فقط همان خانه را عوض می‌کند', () => {
    const doc = add(add(fresh(), { ...input('1'), spec: { ...emptySpec(), origin: 'گبه' } }), input('2'))
    const ids = currentBale(doc).rows.map((r) => r.id)
    const next = patchSpec(doc, ids, { material: ' پشم ' })
    expect(currentBale(next).rows.map((r) => r.spec)).toMatchObject([{ origin: 'گبه', material: 'پشم' }, { origin: '', material: 'پشم' }])
  })

  it('انتقال به عدل تازه و حذف', () => {
    const doc = add(add(fresh(), input('1')), input('2'))
    const [a, b] = currentBale(doc).rows
    const moved = moveRows(doc, [a.id], 'new')
    expect(moved.bales.map((x) => x.rows.map((r) => r.serial))).toEqual([['2'], ['1']])
    expect(moved.currentBaleId).toBe(doc.currentBaleId)
    expect(docTotals(removeRows(moved, [b.id])).rows).toBe(1)
  })

  it('«عدل بعدی» دو بار پشت سر هم عدل خالی اضافه نمی‌سازد', () => {
    let doc = startNextBale(fresh())
    expect(doc.bales).toHaveLength(1)
    doc = startNextBale(add(doc, input('1')))
    expect(startNextBale(doc).bales).toHaveLength(2)
    expect(currentBale(doc).number).toBe(2)
  })

  it('حذف عدل شمارهٔ بقیه را عوض نمی‌کند و همیشه یکی می‌ماند', () => {
    let doc = startNextBale(add(fresh(), input('1')))
    doc = removeBale(doc, doc.bales[0].id)
    expect(doc.bales.map((b) => b.number)).toEqual([2])
    doc = removeBale(doc, doc.bales[0].id)
    expect(doc.bales).toHaveLength(1)
    expect(currentBale(doc).rows).toEqual([])
    expect(selectBale(doc, 'x')).toBe(doc)
  })
})

describe('بقیه', () => {
  it('پر بودن عدل', () => {
    expect([0, 500, 1200, 1430, 1431].map((a) => baleLoad(a, 13))).toEqual(['empty', 'filling', 'full', 'full', 'over'])
  })

  it('پرمصرف‌ها جلوتر می‌آیند', () => {
    const doc = add(fresh(), { ...input('1'), spec: { ...emptySpec(), origin: 'تبریز' } })
    expect(knownValues(doc, 'origin')[0]).toBe('تبریز')
  })

  it('فایل دفتر رفت و برگشت؛ فایل خراب null', () => {
    const doc = add(fresh(), input('1'))
    expect(parseDoc(serializeDoc(doc))).toEqual(doc)
    expect(parseDoc('{')).toBeNull()
    expect(parseDoc('{"app":"x"}')).toBeNull()
    expect(parseDoc(serializeDoc(doc).replace('"qty":1', '"qty":"1"'))).toBeNull()
  })
})

it('«جدا جدا» شمارهٔ بازهٔ جاافتاده‌دار را حدس نمی‌زند', () => {
  const lot = { serial: '3985 - 4003', qty: 10, lengthCm: 200, widthCm: 200, spec: emptySpec() }
  expect(addRows(newDoc('2027-01-01'), lot, 'separate')).toMatchObject({ ok: false, problem: { field: 'qty' } })
  expect(addRows(newDoc('2027-01-01'), lot, 'lot')).toMatchObject({ ok: true })
})
