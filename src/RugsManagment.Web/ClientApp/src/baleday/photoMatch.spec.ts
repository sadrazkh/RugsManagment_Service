import { describe, expect, it } from 'vitest'
import { addRows, attachPhoto, emptySpec, newDoc, photoFiles, type BaleDoc } from './model'
import { matchPhotos, parsePhotoName } from './photoMatch'

function docWith(...serials: [serial: string, qty: number][]): BaleDoc {
  let doc = newDoc('2026-09-06')
  for (const [serial, qty] of serials) {
    const r = addRows(doc, { serial, qty, lengthCm: 208, widthCm: 210, spec: emptySpec() })
    if (!r.ok) throw new Error(r.problem.message)
    doc = r.value.doc
  }
  return doc
}

/** محموله‌ای که سامانه از همین دفتر می‌سازد. */
const shipmentOf = (doc: BaleDoc) => doc.bales.flatMap((b) => b.rows.map((r) => ({ rugId: r.id, serial: r.serial, baleNumber: b.number })))

describe('عکس از نام فایل به فرش', () => {
  it('رفت‌وبرگشت با photoFiles: هر عکس فرش به همان فرش، عکس عدل جدا', () => {
    let doc = docWith(['3778', 1], ['3911 - 3960', 50], ['0123', 1], ['A-12', 1], ['12/الف', 1])
    for (const row of doc.bales[0].rows) for (const n of [1, 2]) doc = attachPhoto(doc, { kind: 'row', id: row.id }, `${row.id}-${n}`)
    doc = attachPhoto(doc, { kind: 'bale', id: doc.bales[0].id }, 'whole')

    const files = photoFiles(doc)
    const result = matchPhotos(files, (f) => f.fileName, shipmentOf(doc))
    expect(result.unknown).toEqual([])
    expect(result.bales.map((f) => f.photoId)).toEqual(['whole'])
    expect(result.matched).toHaveLength(10)
    for (const { item, rugId, serial } of result.matched) expect([item.photoId.slice(0, -2), item.serial]).toEqual([rugId, serial])
  })

  it.each([
    ['عدل 3 - فرش 3911 تا 3960 - 1.jpg', { bale: 3, serial: '3911 تا 3960' }],
    ['عدل 3 - 12.jpg', { bale: 3, serial: null }],
    ['عکس‌ها/عدل ۳ - فرش ۳۹۱۱ - ۱ (2).JPG', { bale: 3, serial: '3911' }],
    ['عدل 3 - فرش 7 - 1 (2) (1).jpeg', { bale: 3, serial: '7' }],
    ['IMG_2041.jpg', null],
    ['عدل 3 - فرش 3911.jpg', null],
    ['عدل 3 - فرش 3911 - 1.png', null],
  ])('«%s»', (name, expected) => expect(parsePhotoName(name)).toEqual(expected))

  it('فرشی که در سامانه به عدل دیگری رفته پیدا می‌شود؛ فرش بیرون از محموله نه', () => {
    const rows = [{ rugId: 'a', serial: '3911', baleNumber: 9 }, { rugId: 'n', serial: null, baleNumber: 3 }]
    const names = ['عدل 3 - فرش 3911 - 1.jpg', 'عدل 3 - فرش 3912 - 1.jpg']
    const result = matchPhotos(names, (n) => n, rows)
    expect(result.matched).toEqual([{ item: names[0], rugId: 'a', serial: '3911' }])
    expect(result.unknown).toEqual([names[1]])
  })

  it('دو شماره که در نام فایل یکی می‌شوند با عدل جدا می‌شوند؛ اگر نشد هیچ‌کدام حدس زده نمی‌شود', () => {
    const rows = [{ rugId: 'a', serial: 'A/1', baleNumber: 1 }, { rugId: 'b', serial: 'A:1', baleNumber: 2 }]
    expect(matchPhotos(['عدل 2 - فرش A_1 - 1.jpg'], (n) => n, rows).matched[0].rugId).toBe('b')
    expect(matchPhotos(['عدل 5 - فرش A_1 - 1.jpg'], (n) => n, rows).unknown).toHaveLength(1)
  })
})
