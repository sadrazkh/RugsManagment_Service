import { describe, expect, it } from 'vitest'
import { shallowRef } from 'vue'
import { allRows, newDoc, removeRows, type BaleDoc } from '../model'
import { useEntry } from './useEntry'

function setup(doc: BaleDoc = newDoc('2026-09-06')) {
  const ref = shallowRef(doc)
  const labels: string[] = []
  const past: BaleDoc[] = []
  let clock = 0
  const entry = useEntry({
    doc: ref,
    commit(next, label) {
      past.push(ref.value)
      ref.value = next
      labels.push(label)
    },
    now: () => (clock += 10_000),
  })
  const keys = (text: string) => {
    for (const ch of text) {
      if (ch === '⏎') entry.next()
      else if (ch === '⌫') entry.backspace()
      else entry.type(ch)
    }
  }
  const rows = () => allRows(ref.value).map((r) => `${r.serial}|${r.qty}|${r.lengthCm}x${r.widthCm}`)
  return { entry, doc: ref, labels, keys, rows, undo: () => (ref.value = past.pop()!) }
}

describe('ورود پشت سر هم', () => {
  it('فرش اول با شماره، بعدی‌ها فقط دو اندازه', () => {
    const { entry, keys, rows, labels } = setup()
    expect(entry.active.value).toBe('serial')
    keys('3778⏎208⏎210⏎')
    expect(entry.active.value).toBe('length')
    expect(entry.serialText.value).toBe('3779')
    keys('230⏎171⏎')
    expect(rows()).toEqual(['3778|1|208x210', '3779|1|230x171'])
    expect(labels).toEqual(['ثبت ۳۷۷۸', 'ثبت ۳۷۷۹'])
  })

  it('اولین کلید جای شمارهٔ پیشنهادی را می‌گیرد؛ پاک کردن آن را ویرایش می‌کند', () => {
    const { entry, keys } = setup()
    keys('3778⏎208⏎210⏎')
    entry.focus('serial')
    keys('4')
    expect(entry.serialText.value).toBe('4')
    entry.focus('serial')
    entry.clear()
    expect(entry.serialText.value).toBe('')
    keys('3790')
    entry.focus('serial')
    keys('⌫5')
    expect(entry.serialText.value).toBe('3795')
  })

  it('ممیز با هر شکلش، و «208*210» در یک نفس', () => {
    const { keys, rows } = setup()
    keys('1⏎2٫08⏎2/1⏎')
    keys('208*210⏎')
    expect(rows()).toEqual(['1|1|208x210', '2|1|208x210'])
  })

  it('متن یک‌جای چسبانده یا آمده از صفحه‌کلید لمسی، با رقم فارسی', () => {
    const { entry } = setup()
    entry.setText('length', '۲٫۰۸')
    expect(entry.draft.value.length).toBe('2.08')
    entry.setText('serial', '۳۷۷۸')
    expect(entry.serialText.value).toBe('3778')
  })

  it('خطا کنار همان خانه است و چیزی از دست نمی‌رود', () => {
    const { entry, keys, rows } = setup()
    keys('3778⏎208⏎210⏎')
    entry.focus('serial')
    keys('3778⏎')
    expect(entry.problem.value).toMatchObject({ field: 'serial', conflictRowId: expect.any(String) })
    expect(entry.active.value).toBe('serial')
    entry.focus('length')
    keys('150⏎')
    expect(entry.problem.value).toBeNull()
    keys('90⏎')
    expect(entry.problem.value?.field).toBe('serial')
    expect(entry.draft.value).toMatchObject({ length: '150', width: '90' })
    keys('3800')
    expect(entry.problem.value).toBeNull()
    entry.submit()
    expect(rows().at(-1)).toBe('3800|1|150x90')
  })

  it('لمس دوم بلافاصله بعد از ثبت خطا نمی‌دهد', () => {
    const doc = shallowRef(newDoc('2026-09-06'))
    const entry = useEntry({ doc, commit: (n) => (doc.value = n), now: () => 1000 })
    for (const t of ['7', '2']) {
      for (const ch of t) entry.type(ch)
      entry.next()
    }
    entry.type('2')
    expect(entry.submit()).toBe(true)
    entry.submit()
    entry.next()
    expect(entry.problem.value).toBeNull()
    expect(allRows(doc.value)).toHaveLength(1)

    // ولی شمارهٔ تکراریِ بارکدخوان در همان لحظه باید گفته شود
    entry.focus('serial')
    entry.type('7')
    entry.next()
    expect(entry.problem.value?.field).toBe('serial')
  })

  it('بعد از برگردان، شمارهٔ پیشنهادی هم برمی‌گردد', () => {
    const { entry, keys, undo } = setup()
    keys('3778⏎208⏎210⏎208⏎210⏎')
    expect(entry.serialText.value).toBe('3780')
    undo()
    expect(entry.serialText.value).toBe('3779')
  })
})

describe('شماره‌ای که در خانهٔ طول زده شد', () => {
  it('۴۰۰۰ رد می‌شود و با یک لمس به شماره می‌رود', () => {
    const { entry, keys, rows } = setup()
    keys('3911⏎40⏎40⏎')
    entry.setQty(50)
    expect(entry.active.value).toBe('length')
    keys('4000⏎')
    expect(entry.problem.value).toMatchObject({ field: 'length', serialGuess: '4000' })
    expect(entry.active.value).toBe('length')
    entry.useAsSerial()
    expect(entry.problem.value).toBeNull()
    expect(entry.active.value).toBe('length')
    keys('40⏎40⏎')
    expect(rows().at(-1)).toBe('4000 - 4049|50|40x40')
  })

  it('شمارهٔ پنج‌رقمی کامل می‌ماند، و «ثبت» هم از آن رد نمی‌شود', () => {
    const { entry, keys, rows } = setup()
    keys('1⏎2⏎2⏎12345')
    entry.submit()
    expect(entry.problem.value?.serialGuess).toBe('12345')
    expect(rows()).toHaveLength(1)
  })

  it('۲۵۰۰ که اندازه هم می‌تواند باشد یک بار پرسیده می‌شود و بار دوم پذیرفته', () => {
    const { entry, keys, rows } = setup()
    keys('1⏎2⏎2⏎2500⏎')
    expect(entry.problem.value?.serialGuess).toBe('2500')
    keys('⏎')
    expect(entry.active.value).toBe('width')
    keys('90⏎')
    expect(rows().at(-1)).toBe('2|1|2500x90')
  })

  it('فرشی که هر دو طرفش بالای ده متر است هم ثبت می‌شود', () => {
    const { keys, rows } = setup()
    keys('1⏎2⏎2⏎1300⏎⏎1400⏎⏎')
    expect(rows().at(-1)).toBe('2|1|1300x1400')
  })

  it('اگر آن شماره تکراری باشد همان لحظه گفته می‌شود', () => {
    const { entry, keys } = setup()
    keys('4000⏎40⏎40⏎4000⏎')
    entry.useAsSerial()
    expect(entry.problem.value).toMatchObject({ field: 'serial', conflictRowId: expect.any(String) })
  })
})

describe('مشخصات', () => {
  it('می‌ماند، و حاشیه تا جدا گفته نشده دنبال متن است', () => {
    const { entry, keys, doc } = setup()
    entry.setSpec('bgColor', 'لاکی')
    expect(entry.draft.value.spec.borderColor).toBe('لاکی')
    entry.setSpec('borderColor', 'کرم')
    entry.setSpec('bgColor', 'طوسی')
    expect(entry.draft.value.spec).toMatchObject({ bgColor: 'طوسی', borderColor: 'کرم' })
    keys('1⏎2⏎2⏎')
    expect(entry.draft.value.spec).toMatchObject({ bgColor: 'طوسی', borderColor: 'کرم' })
    entry.setSpec('bgColor', 'آبی')
    expect(entry.draft.value.spec.borderColor).toBe('آبی')
    expect(allRows(doc.value)[0].spec).toMatchObject({ bgColor: 'طوسی', borderColor: 'کرم' })
  })
})

describe('چند تختهٔ هم‌شکل', () => {
  it('یک ردیف دسته‌ای و پیش‌نمایش بازه', () => {
    const { entry, keys, rows, labels } = setup()
    keys('3911⏎40⏎40')
    entry.setQty(50)
    expect(entry.lotSerial.value).toBe('3911 - 3960')
    entry.submit()
    expect(rows()).toEqual(['3911 - 3960|50|40x40'])
    expect(labels).toEqual(['ثبت ۵۰ تخته'])
    expect(entry.qty.value).toBe(1)
    expect(entry.serialText.value).toBe('3961')
  })

  it('جدا جدا، و تعداد با صفحه‌کلید', () => {
    const { entry, keys, rows } = setup()
    keys('10⏎40⏎40')
    entry.focus('qty')
    keys('3')
    entry.setMode('separate')
    entry.next()
    expect(rows().map((r) => r.split('|')[0])).toEqual(['10', '11', '12'])
  })

  it('تعداد تازه بازهٔ شمارهٔ تک را می‌سازد', () => {
    const { entry, keys } = setup()
    keys('3911')
    entry.setQty(50)
    expect(entry.lotSerial.value).toBe('3911 - 3960')
    entry.setQty(24)
    expect(entry.lotSerial.value).toBe('3911 - 3934')
  })

  it('بازهٔ تایپ‌شده تعداد را می‌فهمد، ولی تعداد هرگز بازه را عوض نمی‌کند', () => {
    const { entry, keys, rows } = setup()
    keys('3985 - 4003')
    expect(entry.qty.value).toBe(19)
    entry.focus('qty')
    keys('1')
    expect(entry.serialText.value).toBe('3985 - 4003')
    keys('0')
    expect(entry.serialText.value).toBe('3985 - 4003')
    entry.focus('length')
    keys('40⏎40⏎')
    expect(rows()).toEqual(['3985 - 4003|10|40x40'])
  })

  it('تعداد بیشتر از بازهٔ گفته‌شده رد می‌شود، نه اینکه بازه کش بیاید', () => {
    const { entry, keys, rows } = setup()
    keys('3985 - 4003')
    entry.setQty(20)
    entry.focus('length')
    keys('40⏎40⏎')
    expect(rows()).toEqual([])
    expect(entry.problem.value?.field).toBe('qty')
    expect(entry.serialText.value).toBe('3985 - 4003')
  })

  it('یکی دیگر مثل قبلی: همیشه یک تخته با شمارهٔ بعدی', () => {
    const { entry, keys, rows } = setup()
    expect(entry.repeatLast()).toBe(false)
    keys('3910⏎208⏎210⏎')
    entry.repeatLast()
    entry.repeatLast()
    expect(rows()).toEqual(['3910|1|208x210', '3911|1|208x210', '3912|1|208x210'])
    expect(entry.serialText.value).toBe('3913')
  })

  it('وقتی چیزی زده شده «یکی دیگر» بسته است و هیچ چیز ثبت یا گم نمی‌شود', () => {
    const { entry, keys, rows } = setup()
    keys('3910⏎208⏎210⏎')
    entry.focus('serial')
    keys('3911 - 3960')
    expect(entry.repeatLast()).toBe(false)
    expect(entry.repeatBlock.value).toBe('draft')
    expect(rows()).toHaveLength(1)
    expect(entry.draft.value).toMatchObject({ serial: '3911 - 3960', qty: '50' })
    entry.focus('length')
    keys('40⏎40⏎')
    expect(rows().at(-1)).toBe('3911 - 3960|50|40x40')
    expect(entry.draft.value).toMatchObject({ qty: '1', mode: 'lot' })

    keys('15')
    expect(entry.repeatLast()).toBe(false)
    entry.clear()
    entry.setQty(5)
    expect(entry.repeatLast()).toBe(false)
    entry.setQty(1)
    entry.setMode('separate')
    expect(entry.repeatLast()).toBe(true)
    expect(entry.draft.value.mode).toBe('lot')
  })

  it('بعد از شماره‌ای که بعدی ندارد، «یکی دیگر» حدس نمی‌زند', () => {
    const { entry, keys } = setup()
    keys('A-12⏎208⏎210⏎')
    expect(entry.repeatLast()).toBe(false)
    expect(entry.repeatBlock.value).toBe('serial')
  })

  it('لرزش دست روی «یکی دیگر» فرش اضافه نمی‌سازد', () => {
    const doc = shallowRef(newDoc('2026-09-06'))
    let clock = 0
    const entry = useEntry({ doc, commit: (n) => (doc.value = n), now: () => clock })
    for (const ch of '722') {
      entry.type(ch)
      entry.next()
    }
    clock = 5000
    expect(entry.repeatLast()).toBe(true)
    clock += 120
    expect(entry.repeatLast()).toBe(false)
    clock += 400
    expect(entry.repeatLast()).toBe(true)
    expect(allRows(doc.value)).toHaveLength(3)
  })
})

describe('شمارهٔ قبلی', () => {
  const prev = (doc: BaleDoc) => allRows(doc).map((r) => r.prevNo)

  it('سر راه Enter نیست، متن آزاد می‌گیرد و بعد از ثبت خالی است', () => {
    const { entry, keys, doc } = setup()
    keys('1')
    entry.focus('prevNo')
    keys('12/ب 45')
    entry.type('۷')
    expect(entry.draft.value.prevNo).toBe('12/ب 457')
    keys('⌫')
    entry.next()
    expect(entry.active.value).toBe('length')
    keys('2⏎')
    expect(entry.active.value).toBe('width')
    keys('2⏎')
    expect(prev(doc.value)).toEqual(['12/ب 45'])
    expect(entry.draft.value.prevNo).toBe('')
    keys('2⏎2⏎')
    expect(prev(doc.value)).toEqual(['12/ب 45', undefined])
    entry.focus('serial')
    entry.next()
    expect(entry.active.value).toBe('length')
  })

  it('«یکی دیگر» آن را نمی‌برد', () => {
    const { entry, keys, doc } = setup()
    keys('1⏎2⏎2')
    entry.focus('prevNo')
    keys('77⏎')
    expect(entry.repeatLast()).toBe(true)
    expect(prev(doc.value)).toEqual(['77', undefined])
    entry.focus('prevNo')
    keys('78')
    expect(entry.repeatLast()).toBe(false)
  })

  it('در ویرایش می‌آید و پاک کردنش پاکش می‌کند', () => {
    const { entry, keys, doc } = setup()
    keys('1⏎2⏎2')
    entry.focus('prevNo')
    keys('77⏎')
    const id = allRows(doc.value)[0].id
    entry.startEdit(id)
    expect(entry.draft.value.prevNo).toBe('77')
    entry.focus('prevNo')
    keys('78')
    expect(entry.pending.value).toBe(true)
    entry.submit()
    expect(prev(doc.value)).toEqual(['78'])
    entry.startEdit(id)
    entry.focus('prevNo')
    entry.clear()
    entry.submit()
    expect(prev(doc.value)).toEqual([undefined])
  })
})

describe('ویرایش', () => {
  it('نیمه‌کارهٔ قبلی بعد از ذخیره و انصراف برمی‌گردد', () => {
    const { entry, keys, rows, doc, labels } = setup()
    keys('1⏎208⏎210⏎300⏎2')
    const id = allRows(doc.value)[0].id
    entry.startEdit(id)
    expect(entry.draft.value).toMatchObject({ length: '2.08', width: '2.10' })
    keys('209⏎')
    entry.startEdit(id)
    entry.cancelEdit()
    expect(entry.draft.value).toMatchObject({ length: '300', width: '2' })
    expect(entry.active.value).toBe('width')
    entry.startEdit(id)
    keys('209⏎⏎')
    expect(rows()).toEqual(['1|1|209x210'])
    expect(labels.at(-1)).toBe('ویرایش ۱')
    expect(entry.draft.value).toMatchObject({ length: '300', width: '2' })
    keys('50⏎')
    expect(rows().at(-1)).toBe('2|1|300x250')
  })

  it('ذخیرهٔ بی‌تغییر چیزی به تاریخچه نمی‌افزاید', () => {
    const { entry, keys, doc, labels } = setup()
    keys('1⏎208⏎210⏎')
    entry.startEdit(allRows(doc.value)[0].id)
    entry.submit()
    expect(entry.editingId.value).toBeNull()
    expect(labels).toHaveLength(1)
  })

  it('ردیفی که از دفتر رفت، ویرایشش هم بسته می‌شود', () => {
    const { entry, keys, doc } = setup()
    keys('1⏎208⏎210⏎12')
    const id = allRows(doc.value)[0].id
    entry.startEdit(id)
    doc.value = removeRows(doc.value, [id])
    expect(entry.editingId.value).toBeNull()
    expect(entry.draft.value.length).toBe('12')
  })

  it('بازهٔ ذخیره‌شده‌ای که شمارهٔ جاافتاده دارد با عوض شدن تعداد دست نمی‌خورد', () => {
    const { entry, keys, doc, rows } = setup()
    keys('3985 - 4003')
    entry.setQty(10)
    entry.focus('length')
    keys('40⏎40⏎')
    entry.startEdit(allRows(doc.value)[0].id)
    entry.setQty(11)
    entry.submit()
    expect(rows()).toEqual(['3985 - 4003|11|40x40'])
  })

  it('شمارهٔ تازهٔ یک دسته تعدادش را نگه می‌دارد', () => {
    const { entry, keys, doc, rows } = setup()
    keys('3911⏎40⏎40')
    entry.setQty(50)
    entry.submit()
    entry.startEdit(allRows(doc.value)[0].id)
    entry.focus('serial')
    keys('4000')
    entry.submit()
    expect(rows()).toEqual(['4000 - 4049|50|40x40'])
  })
})
