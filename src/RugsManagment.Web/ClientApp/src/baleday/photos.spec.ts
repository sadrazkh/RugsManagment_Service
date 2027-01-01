import { describe, expect, it } from 'vitest'
import {
  addRows,
  attachPhoto,
  detachPhoto,
  emptySpec,
  MAX_PHOTOS,
  moveRows,
  newDoc,
  parseDoc,
  photoFiles,
  photosOf,
  removeRows,
  serializeDoc,
  updateRow,
  type BaleDoc,
  type PhotoTarget,
} from './model'

const input = (serial: string, qty = 1) => ({ serial, qty, lengthCm: 208, widthCm: 210, spec: emptySpec() })

function withRug(serial = '3911', qty = 1): { doc: BaleDoc; row: PhotoTarget; bale: PhotoTarget } {
  const added = addRows(newDoc('2027-01-01'), input(serial, qty))
  if (!added.ok) throw new Error(added.problem.message)
  const { doc, rowIds } = added.value
  return { doc, row: { kind: 'row', id: rowIds[0] }, bale: { kind: 'bale', id: doc.bales[0].id } }
}

describe('عکس‌های دفتر', () => {
  it('به فرش و به کل عدل جدا می‌چسبد و سند قبلی دست نمی‌خورد', () => {
    const { doc, row, bale } = withRug()
    const next = attachPhoto(attachPhoto(doc, row, 'p1'), bale, 'p2')
    expect(photosOf(next, row)).toEqual(['p1'])
    expect(photosOf(next, bale)).toEqual(['p2'])
    expect(photosOf(doc, row)).toEqual([])
  })

  it('با ویرایش و جابه‌جایی فرش همراهش می‌ماند', () => {
    const { doc, row } = withRug()
    const edited = updateRow(attachPhoto(doc, row, 'p1'), row.id, input('4000'))
    if (!edited.ok) throw new Error(edited.problem.message)
    const moved = moveRows(edited.value, [row.id], 'new')
    expect(photosOf(moved, row)).toEqual(['p1'])
    expect(photoFiles(moved)[0]).toMatchObject({ baleNumber: 2, serial: '4000' })
  })

  it('تکراری، شناسهٔ نادرست، جای ناموجود و بیش از سقف را نمی‌پذیرد', () => {
    const { doc, row } = withRug()
    const one = attachPhoto(doc, row, 'p1')
    expect(attachPhoto(one, row, 'p1')).toBe(one)
    expect(attachPhoto(one, row, '../p')).toBe(one)
    expect(attachPhoto(one, { kind: 'row', id: 'نیست' }, 'p2')).toBe(one)
    let full = doc
    for (let i = 0; i < MAX_PHOTOS + 3; i++) full = attachPhoto(full, row, `p${i}`)
    expect(photosOf(full, row)).toHaveLength(MAX_PHOTOS)
  })

  it('با برداشتن آخرین عکس، ردیف دقیقاً مثل ردیف بی‌عکس می‌شود', () => {
    const { doc, row } = withRug()
    expect(detachPhoto(attachPhoto(doc, row, 'p1'), row, 'p1')).toEqual(doc)
    expect(detachPhoto(doc, row, 'p1')).toBe(doc)
  })

  it('در فایل دفتر می‌رود و برمی‌گردد؛ دفتر بی‌عکس همان متن قبلی را دارد', () => {
    const { doc, row, bale } = withRug()
    const next = attachPhoto(attachPhoto(doc, row, 'p1'), bale, 'p2')
    expect(parseDoc(serializeDoc(next))).toEqual(next)
    expect(serializeDoc(doc)).not.toContain('photos')
  })

  it('عکس خراب در فایل، دفتر را از کار نمی‌اندازد', () => {
    const { doc, row, bale } = withRug()
    const raw = JSON.parse(serializeDoc(doc))
    raw.doc.bales[0].photos = 'خراب'
    raw.doc.bales[0].rows[0].photos = [1, null, '../x', 'ok', 'ok']
    const read = parseDoc(JSON.stringify(raw))!
    expect(photosOf(read, row)).toEqual(['ok'])
    expect(photosOf(read, bale)).toEqual([])
  })

  it('نام فایل خوانا، یکتا و برای ویندوز مجاز است', () => {
    const { doc, row, bale } = withRug('3911', 50)
    let next = attachPhoto(attachPhoto(attachPhoto(doc, row, 'p1'), row, 'p2'), bale, 'p3')
    const odd = addRows(next, input('A/12:*'))
    if (!odd.ok) throw new Error(odd.problem.message)
    next = attachPhoto(odd.value.doc, { kind: 'row', id: odd.value.rowIds[0] }, 'p4')
    expect(photoFiles(next).map((f) => f.fileName)).toEqual([
      'عدل 1 - 1.jpg',
      'عدل 1 - فرش 3911 تا 3960 - 1.jpg',
      'عدل 1 - فرش 3911 تا 3960 - 2.jpg',
      'عدل 1 - فرش A_12__ - 1.jpg',
    ])
  })

  it('عکسِ فرشی که حذف شد در خروجی نمی‌آید', () => {
    const { doc, row } = withRug()
    expect(photoFiles(removeRows(attachPhoto(doc, row, 'p1'), [row.id]))).toEqual([])
  })
})
