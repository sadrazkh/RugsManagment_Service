import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { emptySpec, newDoc, type BaleDoc, type RugRow, type RugSpec } from './model'
import { buildWorkbook, exportFileName } from './xlsx'
import { crc32 } from './zip'

/**
 * همین فایل را `tests/RugsManagment.IntegrationTests/BaleDay` به واردکنندهٔ واقعی می‌دهد، پس خروجی این‌جا و آنچه سامانه
 * می‌خواند از هم جدا نمی‌افتند. بعد از تغییر عمدی قالب: `UPDATE_BALEDAY_FIXTURE=1 npx vitest run src/baleday/xlsx.spec.ts`.
 */
const FIXTURE = '../../../tests/fixtures/baleday-sample.xlsx'
const PREV_NO_FIXTURE = '../../../tests/fixtures/baleday-prevno.xlsx'

let nextId = 0
const row = (serial: string, lengthCm: number, widthCm: number, spec: Partial<RugSpec> = {}, qty = 1): RugRow => ({
  id: `r${++nextId}`, serial, qty, lengthCm, widthCm, spec: { ...emptySpec(), ...spec },
})

function docOf(bales: [number, RugRow[]][], title = '', date = '2026-09-06'): BaleDoc {
  const list = bales.map(([number, rows]) => ({ id: `b${number}`, number, rows }))
  return { ...newDoc(date, title, '2026-09-06T08:00:00.000Z'), id: 'sample', bales: list, currentBaleId: list[0].id }
}

const gabbeh = { bgColor: 'سفید', borderColor: 'سفید', pattern: 'ساده', origin: 'گبه', material: 'پشم' }

/** نمونه: عدل اول بازرگان، دسته‌ای کوتاه‌تر از بازه‌اش، شمارهٔ متنی و صفردار، مشخصهٔ جاافتاده، عدل خالی و جهش شمارهٔ عدل. */
const sampleDoc = () => docOf([
  [1, [
    row('3778', 208, 210, gabbeh),
    row('3779', 230, 171, gabbeh),
    row('3780', 200, 145, { ...gabbeh, bgColor: 'زرد', borderColor: 'زرد' }),
    row('3781', 188, 123, { ...gabbeh, bgColor: 'لاکی', borderColor: 'لاکی' }),
  ]],
  [2, [
    row('3985 - 4003', 40, 60, { origin: 'نائین ۹ لا', material: 'پشم ۲', pattern: 'طرح‌دار' }, 10),
    row('A-12', 230, 165),
    row('0123', 1250, 400, { origin: 'عدل شماره ۷', pattern: '=1+1', bgColor: '<گل> & "برگ"' }),
  ]],
  [3, []],
  [5, [row('3911 - 3960', 40, 40, { origin: 'خراسان تجاری', material: 'پشم و ابریشم' }, 50)]],
], 'انبار تهران')

/** همان نمونه با «شمارهٔ قبلی» روی سه ردیف: صفردار، حرف‌دار و تمام‌رقم. */
function prevNoDoc(): BaleDoc {
  const prevNos: Record<string, string> = { '3778': '0045', '3985 - 4003': '12/الف 45', '0123': '778' }
  const doc = sampleDoc()
  return {
    ...doc,
    bales: doc.bales.map((b) => ({ ...b, rows: b.rows.map((r) => (prevNos[r.serial] ? { ...r, prevNo: prevNos[r.serial] } : r)) })),
  }
}

/** zip بی‌فشرده را باز می‌کند: مسیر → متن. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const files = new Map<string, string>()
  let at = 0
  while (view.getUint32(at, true) === 0x04034b50) {
    const size = view.getUint32(at + 18, true)
    const nameLength = view.getUint16(at + 26, true)
    const data = bytes.subarray(at + 30 + nameLength, at + 30 + nameLength + size)
    expect(view.getUint32(at + 14, true)).toBe(crc32(data))
    files.set(new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength)), new TextDecoder('utf-8', { fatal: true }).decode(data))
    at += 30 + nameLength + size
  }
  return files
}

/** خانه‌های برگه، همان‌طور که سامانه می‌بیند: نشانی → متن (shared string باز شده). */
function cells(doc: BaleDoc): Map<string, string> {
  const files = unzip(buildWorkbook(doc))
  const strings = [...files.get('xl/sharedStrings.xml')!.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => m[1])
  const out = new Map<string, string>()
  for (const m of files.get('xl/worksheets/sheet1.xml')!.matchAll(/<c r="([A-Z]+\d+)" s="\d+"( t="s")?>(?:<f>[^<]*<\/f>)?<v>([^<]*)<\/v>/g)) {
    out.set(m[1], m[2] ? strings[Number(m[3])] : m[3])
  }
  return out
}

describe('فایل اکسل دفتر', () => {
  it('بایت‌به‌بایت همان نمونه‌ای است که واردکنندهٔ سامانه با آن آزموده می‌شود', () => {
    const bytes = buildWorkbook(sampleDoc())
    if (process.env.UPDATE_BALEDAY_FIXTURE) writeFileSync(FIXTURE, bytes)
    expect(Buffer.compare(Buffer.from(bytes), readFileSync(FIXTURE))).toBe(0)
  })

  it('«شماره قبلی» ستون آخر و همیشه متن است؛ هیچ خانهٔ دیگری جابه‌جا نمی‌شود', () => {
    const bytes = buildWorkbook(prevNoDoc())
    if (process.env.UPDATE_BALEDAY_FIXTURE) writeFileSync(PREV_NO_FIXTURE, bytes)
    expect(Buffer.compare(Buffer.from(bytes), readFileSync(PREV_NO_FIXTURE))).toBe(0)

    const c = cells(prevNoDoc())
    expect(['L2', 'L3', 'L4', 'L8', 'L10'].map((a) => c.get(a))).toEqual(['شماره قبلی', '0045', undefined, '12/الف 45', '778'])
    for (const a of ['L2', 'L3', 'L8', 'L10']) c.delete(a)
    expect(c).toEqual(cells(sampleDoc()))
    // «778» هم shared string است، نه عدد
    expect(unzip(bytes).get('xl/worksheets/sheet1.xml')).toMatch(/<c r="L10" s="\d+" t="s">/)
  })

  it('زمان ذخیره، خروجی قبلی و عدل جاری فایل را عوض نمی‌کنند', () => {
    const doc = sampleDoc()
    const later = { ...doc, updatedAt: '2027-01-01T00:00:00.000Z', exportedAt: '2027-01-01T00:00:00.000Z', sentShipmentNumber: 8, currentBaleId: 'b2' }
    expect(buildWorkbook(later)).toEqual(buildWorkbook(doc))
  })

  it('سرستون، ردیف‌ها و سطر جمع هر عدل سر جای خودشان‌اند', () => {
    const c = cells(sampleDoc())
    expect(c.get('A1')).toBe('صورت عدل‌بندی و اظهار فرش صادراتی تاریخ 1405.06.15 - انبار تهران')
    expect('ABCDEFGHIJK'.split('').map((col) => c.get(`${col}2`))).toEqual(
      ['عدل', 'شماره', 'رنگ متن', 'رنگ حاشیه', 'نقشه', 'محل بافت', 'جنس', 'تعداد', 'طول', 'عرض', 'مساحت'])
    expect('ABCDEFGHIJK'.split('').map((col) => c.get(`${col}3`))).toEqual(
      ['1', '3778', 'سفید', 'سفید', 'ساده', 'گبه', 'پشم', '1', '2.08', '2.10', '4.37'])
    expect(['A7', 'C7', 'E7', 'J7'].map((a) => c.get(a))).toEqual(['عدل شماره', '1', '4', '13.51'])
    // دسته: تعدادِ زده‌شده، نه طول بازه
    expect(['A8', 'B8', 'H8', 'I8', 'J8', 'K8'].map((a) => c.get(a))).toEqual(['2', '3985 - 4003', '10', '0.40', '0.60', '2.40'])
    // عدل خالی نیست و بعد از ۲ عدل ۵ می‌آید
    expect(c.get('A12')).toBe('5')
  })

  it('خلاصهٔ ته برگه با جمع عدل‌ها می‌خواند', () => {
    const c = cells(sampleDoc())
    expect(['D15', 'E15', 'F15'].map((a) => c.get(a))).toEqual(['عدل', 'تعداد فرش', 'متراژ'])
    expect(['D16', 'E16', 'F16'].map((a) => c.get(a))).toEqual(['1', '4', '13.51'])
    expect(['D19', 'E19', 'F19'].map((a) => c.get(a))).toEqual(['جمع', '66', '77.71'])
  })

  it('شمارهٔ صفردار و متنی متن می‌ماند، مشخصهٔ خالی خانهٔ خالی است', () => {
    const sheet = unzip(buildWorkbook(sampleDoc())).get('xl/worksheets/sheet1.xml')!
    expect(sheet).toMatch(/<c r="B3" s="\d+"><v>3778<\/v>/)
    expect(sheet).toMatch(/<c r="B10" s="\d+" t="s">/)
    expect(sheet).toMatch(/<c r="C9" s="\d+"\/>/)
  })

  it('متن کاربر نه فرمول می‌شود، نه XML را می‌شکند، نه سطر جمع جا زده می‌شود', () => {
    const c = cells(sampleDoc())
    expect(c.get('E10')).toBe('=1+1')
    expect(c.get('C10')).toBe('&lt;گل&gt; &amp; "برگ"')
    expect(c.get('F10')).toBe('عدل، شماره ۷')
    const odd = docOf([[1, [row('1', 200, 100, { pattern: 'الف\u0000\u0008ب\ud83d', origin: '🧶' })]]])
    expect(cells(odd).get('E3')).toBe('الفب')
    expect(cells(odd).get('F3')).toBe('🧶')
  })

  it('۳۰۰ ردیف زیر ۲۰۰ کیلوبایت می‌ماند و دفتر خالی هم فایل سالم می‌دهد', () => {
    const many = docOf(Array.from({ length: 60 }, (_, b) =>
      [b + 1, Array.from({ length: 5 }, (_, i) => row(String(5000 + b * 5 + i), 230, 165, gabbeh))] as [number, RugRow[]]))
    const bytes = buildWorkbook(many)
    expect(bytes.length).toBeLessThan(200_000)
    expect(cells(many).get('A3')).toBe('1')
    expect(unzip(buildWorkbook(newDoc('2026-09-06'))).size).toBe(7)
  })
})

describe('نام فایل', () => {
  it.each([
    ['', 'عدل‌بندی ۱۴۰۵-۰۶-۱۵.xlsx'],
    ['انبار 2', 'عدل‌بندی ۱۴۰۵-۰۶-۱۵ انبار ۲.xlsx'],
    ['a/b\\c:*?"<>|. ', 'عدل‌بندی ۱۴۰۵-۰۶-۱۵ a b c.xlsx'],
  ])('«%s» → %s', (title, name) => expect(exportFileName({ ...newDoc('2026-09-06'), title })).toBe(name))
})
