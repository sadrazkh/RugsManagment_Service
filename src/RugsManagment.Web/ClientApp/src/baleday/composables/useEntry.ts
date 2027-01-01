/**
 * مغز صفحهٔ ورود، بی هیچ DOM: خانهٔ فعال، چیزی که تایپ شده، «اولین کلید جای مقدار قبلی را می‌گیرد»، ویرایش یک ردیف و
 * برگشتن به همان جایی که پیش از ویرایش بود.
 *
 * شمارهٔ دست‌نخورده `null` است و همیشه از پیشنهادِ روز خوانده می‌شود؛ پس بعد از «برگردان» یا حذف، شمارهٔ پیشنهادی خودش
 * درست می‌شود و لازم نیست کسی یادش باشد آن را تازه کند.
 */
import { computed, ref, shallowRef, watch, type Ref } from 'vue'
import {
  MAX_PREV_NO_LENGTH,
  MIN_CM,
  MAX_QTY,
  SPEC_FIELDS,
  addRows,
  allRows,
  currentBale,
  emptySpec,
  findRow,
  metersText,
  parseSerial,
  parseSizeCm,
  pieceArea,
  suggestSerial,
  updateRow,
  type AddMode,
  type BaleDoc,
  type Problem,
  type RowInput,
  type RugRow,
  type RugSpec,
  type SpecField,
} from '../model'
import { normalizeDigits } from '@/lib/money'
import { fa, faMeters, faSerial } from './fa'

/** `prevNo` سر راه «بعدی» نیست و هیچ خطایی هم ندارد؛ فقط با لمس خودش فعال می‌شود */
export type EntryField = Problem['field'] | 'prevNo'

/** `serialGuess`: عددی که در خانهٔ اندازه زده شده ولی به شمارهٔ فرش می‌خورد */
export type EntryProblem = Problem & { serialGuess?: string }

export interface EntryHost {
  doc: Readonly<Ref<BaleDoc>>
  commit(next: BaleDoc, label: string): void
  now?: () => number
  /** جای نگه داشتن فرش نیمه‌کاره تا بسته شدن ناگهانی برنامه هم آن را نبرد */
  drafts?: { read(): string | null; write(text: string | null): void }
}

interface Draft {
  /** null یعنی هنوز دست نخورده و شمارهٔ پیشنهادی به کار می‌رود */
  serial: string | null
  length: string
  width: string
  qty: string
  /** تعداد از روی بازهٔ شماره آمده، نه از دست خودش */
  qtyAuto: boolean
  mode: AddMode
  /** «شمارهٔ قبلی» مال همین یک فرش است: پیشنهاد ندارد، زیاد نمی‌شود و بعد از ثبت خالی است */
  prevNo: string
  spec: RugSpec
  /** حاشیه را جدا گفته؛ تا ثبت همین فرش دیگر دنبال رنگ متن نمی‌رود */
  borderOwn: boolean
}

interface Snapshot {
  draft: Draft
  active: EntryField
  fresh: boolean
}

/** لرزش دست: لمس دوم بلافاصله بعد از ثبت، پیش از زدن هیچ عددی، نباید «طول را بزنید» بگیرد. */
const DOUBLE_TAP_MS = 500
/** کوتاه‌تر، چون «یکی دیگر» را عمداً هم پشت سر هم می‌زنند */
const REPEAT_TAP_MS = 300
const MAX_SERIAL_TYPED = 40

const sameRow = (a: RugRow, b: RugRow): boolean =>
  a.serial === b.serial && a.qty === b.qty && a.lengthCm === b.lengthCm && a.widthCm === b.widthCm &&
  (a.prevNo ?? '') === (b.prevNo ?? '') && sameSpec(a.spec, b.spec)

const sameSpec = (a: RugSpec, b: RugSpec): boolean => SPEC_FIELDS.every((f) => a[f] === b[f])

const copySpec = (spec: RugSpec): RugSpec => ({ ...spec })

const FIELDS: readonly string[] = ['serial', 'qty', 'length', 'width', 'prevNo']

interface Kept extends Snapshot {
  editingId: string | null
  stash: Snapshot | null
}

/** چیزی که خودش می‌شد اگر دستی نمی‌خورد؛ سریال خالی‌شده هم «چیزی زده» نیست. */
const isTyped = (d: Draft): boolean => Boolean(d.serial || d.length || d.width || d.prevNo || d.qty !== '1')

function readSnapshot(raw: unknown): Snapshot | null {
  if (typeof raw !== 'object' || raw === null) return null
  const { draft: d, active, fresh } = raw as { draft?: Partial<Record<keyof Draft, unknown>> | null; active?: unknown; fresh?: unknown }
  if (typeof d !== 'object' || d === null || typeof active !== 'string' || !FIELDS.includes(active)) return null
  const text = (v: unknown): v is string => typeof v === 'string' && v.length <= 200
  if (!(d.serial === null || text(d.serial)) || !text(d.length) || !text(d.width) || !text(d.qty)) return null
  const spec = emptySpec()
  const kept = (typeof d.spec === 'object' && d.spec !== null ? d.spec : {}) as Record<string, unknown>
  for (const f of SPEC_FIELDS) if (text(kept[f])) spec[f] = kept[f]
  return {
    draft: {
      serial: d.serial,
      length: d.length,
      width: d.width,
      qty: d.qty,
      qtyAuto: d.qtyAuto === true,
      mode: d.mode === 'separate' ? 'separate' : 'lot',
      prevNo: text(d.prevNo) ? d.prevNo : '',
      spec,
      borderOwn: d.borderOwn === true,
    },
    active: active as EntryField,
    fresh: fresh === true,
  }
}

/** نیمه‌کارهٔ خراب یا مال ردیفی که دیگر نیست نادیده می‌ماند؛ ولی فرشی که زیر آن ویرایش کنار رفته بود برمی‌گردد. */
function readKept(text: string | null, doc: BaleDoc): Kept | null {
  if (!text) return null
  try {
    const raw = JSON.parse(text) as { editingId?: unknown; stash?: unknown } | null
    const now = readSnapshot(raw)
    if (typeof raw?.editingId !== 'string') return now && { ...now, editingId: null, stash: null }
    const stash = readSnapshot(raw.stash)
    if (now && findRow(doc, raw.editingId)) return { ...now, editingId: raw.editingId, stash }
    return stash && { ...stash, editingId: null, stash: null }
  } catch {
    return null
  }
}

export function useEntry(host: EntryHost) {
  const now = host.now ?? (() => Date.now())
  /** شناسهٔ ردیف‌هایی که همین نشست ثبت شده‌اند، به ترتیب؛ «آخرین» یعنی آخرین دست او، نه آخر فهرست عدل */
  const order = shallowRef<string[]>([])

  const lastRow = computed<RugRow | null>(() => {
    const doc = host.doc.value
    for (let i = order.value.length - 1; i >= 0; i--) {
      const hit = findRow(doc, order.value[i])
      if (hit) return hit.row
    }
    return currentBale(doc).rows.at(-1) ?? allRows(doc).at(-1) ?? null
  })
  const suggestion = computed(() => suggestSerial(host.doc.value, lastRow.value?.serial ?? null))

  function blankDraft(spec: RugSpec): Draft {
    return { serial: null, length: '', width: '', qty: '1', qtyAuto: false, mode: 'lot', prevNo: '', spec: copySpec(spec), borderOwn: false }
  }

  const firstField = (): EntryField => (suggestion.value ? 'length' : 'serial')

  const kept = readKept(host.drafts?.read() ?? null, host.doc.value)
  const draft = ref<Draft>(kept?.draft ?? blankDraft(lastRow.value?.spec ?? emptySpec()))
  const active = ref<EntryField>(kept?.active ?? firstField())
  const fresh = ref(kept?.fresh ?? true)
  const problem = shallowRef<EntryProblem | null>(null)
  const editingId = ref<string | null>(kept?.editingId ?? null)
  /** ردیف‌هایی که همین الان نوشته شدند، برای روشن شدن در فهرست؛ هر بار شیء تازه است */
  const saved = shallowRef<{ ids: string[]; kind: 'add' | 'edit' } | null>(null)
  let stash: Snapshot | null = kept?.stash ?? null
  let submittedAt = -Infinity
  let repeatedAt = -Infinity
  /** اندازهٔ چهاررقمی هر خانه که پرسیده شد و با «بعدی»ِ دوم پذیرفت؛ جدا جدا، وگرنه دو پرسش تا ابد جای هم را می‌گیرند */
  let asked: { length?: string; width?: string } = {}

  const editing = computed(() => (editingId.value ? findRow(host.doc.value, editingId.value) : null))

  // ── آنچه از تایپ فهمیده می‌شود ──
  const serialText = computed(() => draft.value.serial ?? suggestion.value)
  const lengthCm = computed(() => parseSizeCm(draft.value.length))
  const widthCm = computed(() => parseSizeCm(draft.value.width))
  const qty = computed(() => Number(draft.value.qty || 0))
  const area = computed(() => (lengthCm.value && widthCm.value ? pieceArea(lengthCm.value, widthCm.value) : null))

  function serialRange(text: string): { from: number; to: number } | null {
    const parsed = parseSerial(text)
    return parsed.ok && parsed.value.from !== null ? { from: parsed.value.from, to: parsed.value.to! } : null
  }

  /** بازه‌ای که با «یک ردیف دسته‌ای» ساخته می‌شود، مثل «3911 - 3960» */
  const lotSerial = computed(() => {
    const range = serialRange(serialText.value)
    if (!range || qty.value < 2) return null
    return range.to > range.from ? `${range.from} - ${range.to}` : `${range.from} - ${range.from + qty.value - 1}`
  })

  function input(): RowInput {
    return {
      serial: serialText.value,
      qty: qty.value,
      lengthCm: lengthCm.value ?? NaN,
      widthCm: widthCm.value ?? NaN,
      spec: copySpec(draft.value.spec),
      prevNo: draft.value.prevNo,
    }
  }

  // ── خانه‌ها ──
  function focus(field: EntryField) {
    active.value = field
    fresh.value = true
  }

  function fail(p: EntryProblem) {
    problem.value = p
    focus(p.field)
  }

  function touched(field: EntryField) {
    fresh.value = false
    // بارکدخوان شماره و Enter را در چند میلی‌ثانیه می‌فرستد؛ بعد از هر نوشتنی، Enter دیگر لرزش دست نیست
    submittedAt = -Infinity
    if (problem.value?.field === field) problem.value = null
  }

  /**
   * تعداد از بازهٔ شماره فهمیده می‌شود، ولی برعکسش نه: بازه‌ای که خودش زده یا در دفتر است شاید شمارهٔ جاافتاده داشته باشد
   * («۳۹۸۵ تا ۴۰۰۳» ولی ۱۰ تخته) و هیچ تعدادی نباید عوضش کند. فقط از شمارهٔ تک، موقع ثبت، بازه ساخته می‌شود.
   */
  function syncQtyFromSerial() {
    const d = draft.value
    const range = serialRange(serialText.value)
    if (range && range.to > range.from) {
      if (d.qtyAuto || d.qty === '1') {
        d.qty = String(range.to - range.from + 1)
        d.qtyAuto = true
      }
    } else if (d.qtyAuto && !editingId.value) {
      d.qty = '1'
      d.qtyAuto = false
    }
  }

  function write(field: EntryField, text: string) {
    const d = draft.value
    touched(field)
    if (field === 'serial') {
      d.serial = text
      syncQtyFromSerial()
    } else if (field === 'qty') {
      d.qty = text
      d.qtyAuto = false
    } else {
      d[field] = text
    }
  }

  function textOf(field: EntryField): string {
    return field === 'serial' ? serialText.value : draft.value[field]
  }

  /** یک نویسه از صفحه‌کلید روی صفحه یا صفحه‌کلید واقعی، با هر جور رقم. */
  function type(raw: string) {
    const text = normalizeDigits(raw)
    const field = active.value
    if (field === 'serial') {
      // «تا» ادامهٔ همان شمارهٔ پیشنهادی است، نه شروع شمارهٔ تازه
      const base = fresh.value && text.trim() !== '-' ? '' : serialText.value
      const next = (base + text).replace(/^\s+/, '').replace(/\s{2,}/g, ' ')
      if (next.length <= MAX_SERIAL_TYPED) write('serial', next)
      return
    }
    const base = fresh.value ? '' : draft.value[field]
    if (field === 'prevNo') {
      const next = (base + text).replace(/^\s+/, '').replace(/\s{2,}/g, ' ')
      if (next.length <= MAX_PREV_NO_LENGTH) write('prevNo', next)
      return
    }
    if (field === 'qty') {
      const next = (base + text).replace(/^0+/, '')
      if (/^\d{1,4}$/.test(next)) write('qty', next)
      return
    }
    // «208*210» و «208 210» هم عادت است: بین دو اندازه یعنی «بعدی»
    if (/^[ *x×]$/i.test(text)) {
      if (!fresh.value && field === 'length') next()
      return
    }
    const joined = base + text.replace(/[٫/,،]/, '.')
    const value = joined.startsWith('.') ? `0${joined}` : joined
    // شمارهٔ پنج‌شش رقمی هم کامل بنشیند تا «شاید شماره است» همان عدد را پیشنهاد کند
    if (/^(\d{1,9}|\d{1,4}\.\d{0,2})$/.test(value)) write(field, value)
  }

  /** مقدار کامل خانه (چسباندن یا صفحه‌کلید لمسی ویندوز). */
  function setText(field: EntryField, text: string) {
    active.value = field
    fresh.value = true
    if (text === '') return clear()
    for (const ch of text) type(ch)
  }

  /** پاک کردن یک رقم، حتی از مقدار پیشنهادی: «۳۷۷۹» را «۳۷۷۸» کردن نباید از نو زدن بخواهد. */
  function backspace() {
    const text = textOf(active.value)
    write(active.value, text.endsWith(' - ') ? text.slice(0, -3) : text.slice(0, -1))
  }

  function clear() {
    write(active.value, '')
  }

  function setQty(value: number) {
    touched('qty')
    draft.value.qty = String(Math.min(MAX_QTY, Math.max(1, Math.trunc(value) || 1)))
    draft.value.qtyAuto = false
  }

  function setMode(mode: AddMode) {
    draft.value.mode = mode
  }

  function setSpec(field: SpecField, value: string) {
    const d = draft.value
    d.spec[field] = value
    if (field === 'borderColor') d.borderOwn = value !== d.spec.bgColor
    if (field === 'bgColor' && !d.borderOwn) d.spec.borderColor = value
  }

  // ── جلو رفتن و ثبت ──
  const justSubmitted = () => now() - submittedAt < DOUBLE_TAP_MS

  /**
   * بعد از ثبت، خانهٔ فعال «طول» است؛ کسی که از روی عادت اول شماره را بزند آن را در طول می‌نویسد. عدد چهاررقمی و بیشتر
   * یا اندازه نیست (۴۰۰۰) یا فرش بالای ده متر است (۲۵۰۰)؛ اولی رد می‌شود و دومی یک بار پرسیده می‌شود، وگرنه فرش با
   * شمارهٔ پیشنهادیِ اشتباه ثبت می‌شد.
   */
  function misplacedSerial(field: EntryField): EntryProblem | null {
    if (field !== 'length' && field !== 'width') return null
    const text = draft.value[field]
    if (!/^\d{4,}$/.test(text)) return null
    const label = field === 'length' ? 'طول' : 'عرض'
    const cm = parseSizeCm(text)
    if (cm === null) return { field, serialGuess: text, message: `${fa(text)} ${label} نیست؛ شمارهٔ فرش است؟` }
    if (asked[field] === text) return null
    asked[field] = text
    return { field, serialGuess: text, message: `${label} ${faMeters(cm)} متر؟ اگر درست است دوباره بزنید.` }
  }

  /** عددِ جاافتاده در خانهٔ اندازه را به «شماره» می‌برد و همان خانه را برای اندازهٔ واقعی خالی می‌کند. */
  function useAsSerial() {
    const p = problem.value
    if (!p?.serialGuess || (p.field !== 'length' && p.field !== 'width')) return
    const back = p.field
    write(back, '')
    write('serial', p.serialGuess)
    problem.value = null
    const bad = check('serial')
    if (bad) fail(bad)
    else focus(back)
  }

  /** تعداد بیشتر از بازهٔ گفته‌شده: یکی‌شان غلط است و ما نمی‌دانیم کدام؛ پس هیچ‌کدام خودش عوض نمی‌شود. */
  function tooMany(row: RowInput): Problem | null {
    const range = serialRange(row.serial)
    const room = range && range.to > range.from ? range.to - range.from + 1 : Infinity
    if (row.qty <= room) return null
    return { field: 'qty', message: `${faSerial(row.serial)} فقط ${fa(room)} شماره دارد؛ تعداد یا شماره را درست کنید.` }
  }

  function attempt(row: RowInput) {
    return editingId.value ? updateRow(host.doc.value, editingId.value, row) : addRows(host.doc.value, row, draft.value.mode)
  }

  /** همان سنجش ثبت، ولی فقط برای همین خانه: شمارهٔ تکراری همان‌جا گفته شود نه بعد از زدن اندازه‌ها. */
  function check(field: EntryField): Problem | null {
    const row = input()
    if (field === 'qty') {
      const bad = tooMany(row)
      if (bad) return bad
    }
    if (field === 'serial') Object.assign(row, { lengthCm: MIN_CM, widthCm: MIN_CM })
    if (field === 'length') row.widthCm = MIN_CM
    const result = attempt(row)
    return !result.ok && result.problem.field === field ? result.problem : null
  }

  const nextField = computed<EntryField | null>(() => {
    if (active.value === 'serial') return 'length'
    if (active.value === 'length') return 'width'
    if (active.value === 'width') return null
    return !serialText.value ? 'serial' : lengthCm.value === null ? 'length' : widthCm.value === null ? 'width' : null
  })

  function next(): boolean {
    if (justSubmitted()) return false
    if (!nextField.value) return submit()
    const bad = misplacedSerial(active.value) ?? check(active.value)
    if (bad) {
      fail(bad)
      return false
    }
    problem.value = null
    focus(nextField.value)
    return false
  }

  function resetForNext() {
    draft.value = blankDraft(draft.value.spec)
    problem.value = null
    asked = {}
    focus(firstField())
    submittedAt = now()
  }

  function submit(): boolean {
    if (justSubmitted()) return false
    const misplaced = misplacedSerial('length') ?? misplacedSerial('width')
    if (misplaced) {
      fail(misplaced)
      return false
    }
    if (editingId.value) return saveEdit(editingId.value)
    const row = input()
    const bad = tooMany(row)
    const result = bad ? { ok: false as const, problem: bad } : addRows(host.doc.value, row, draft.value.mode)
    if (!result.ok) {
      fail(result.problem)
      return false
    }
    added(result.value.doc, result.value.rowIds, row.qty)
    resetForNext()
    return true
  }

  function added(doc: BaleDoc, ids: string[], count: number) {
    const serial = findRow(doc, ids[0])!.row.serial
    host.commit(doc, count > 1 ? `ثبت ${fa(count)} تخته` : `ثبت ${faSerial(serial)}`)
    order.value = [...order.value, ...ids]
    saved.value = { ids, kind: 'add' }
  }

  /**
   * چرا «یکی دیگر مثل قبلی» الان بسته است: `draft` یعنی چیزی زده شده و معلوم نیست «یکی دیگر» با آن چه کند؛ `serial` یعنی
   * شمارهٔ بعدی را نمی‌شود فهمید («A-12») و باید خودش بزند.
   */
  const repeatBlock = computed<'draft' | 'serial' | null>(() => (isTyped(draft.value) ? 'draft' : suggestion.value ? null : 'serial'))

  /** همیشه یعنی درست یک تختهٔ دیگر با اندازه و مشخصات آخرین فرش و شمارهٔ بعدی؛ نه تعداد می‌برد نه «شمارهٔ قبلی». */
  function repeatLast(): boolean {
    const last = lastRow.value
    if (!last || editingId.value || repeatBlock.value || now() - repeatedAt < REPEAT_TAP_MS) return false
    const row: RowInput = { serial: suggestion.value, qty: 1, lengthCm: last.lengthCm, widthCm: last.widthCm, spec: last.spec }
    const result = addRows(host.doc.value, row)
    if (!result.ok) {
      fail(result.problem)
      return false
    }
    added(result.value.doc, result.value.rowIds, 1)
    draft.value = blankDraft(draft.value.spec)
    problem.value = null
    focus(firstField())
    repeatedAt = now()
    return true
  }

  // ── ویرایش ──
  function draftOf(row: RugRow): Draft {
    const range = serialRange(row.serial)
    return {
      serial: row.serial,
      length: metersText(row.lengthCm),
      width: metersText(row.widthCm),
      qty: String(row.qty),
      qtyAuto: range !== null && range.to > range.from && range.to - range.from + 1 === row.qty,
      mode: 'lot',
      prevNo: row.prevNo ?? '',
      spec: copySpec(row.spec),
      borderOwn: row.spec.borderColor !== row.spec.bgColor,
    }
  }

  function startEdit(rowId: string) {
    const hit = findRow(host.doc.value, rowId)
    if (!hit) return
    // از ویرایشی به ویرایش دیگر: آنچه باید برگردد همان نیمه‌کارهٔ اول است
    if (!editingId.value) stash = { draft: draft.value, active: active.value, fresh: fresh.value }
    draft.value = draftOf(hit.row)
    editingId.value = rowId
    problem.value = null
    asked = {}
    focus('length')
  }

  function endEdit() {
    editingId.value = null
    problem.value = null
    asked = {}
    if (stash) {
      draft.value = stash.draft
      active.value = stash.active
      fresh.value = stash.fresh
    }
    stash = null
  }

  function saveEdit(rowId: string): boolean {
    const before = findRow(host.doc.value, rowId)
    const row = input()
    const bad = tooMany(row)
    const result = bad ? { ok: false as const, problem: bad } : updateRow(host.doc.value, rowId, row)
    if (!result.ok) {
      fail(result.problem)
      return false
    }
    const after = findRow(result.value, rowId)!
    endEdit()
    submittedAt = now()
    // «ذخیره» بی هیچ تغییری نباید یک «برگردان» بی‌اثر بسازد
    if (!before || !sameRow(before.row, after.row)) host.commit(result.value, `ویرایش ${faSerial(after.row.serial)}`)
    saved.value = { ids: [rowId], kind: 'edit' }
    return true
  }

  // ردیفِ زیر ویرایش ممکن است با «برگردان» یا حذف از دفتر برود
  watch(
    () => editingId.value !== null && editing.value === null,
    (gone) => gone && endEdit(),
    { flush: 'sync' },
  )

  // ── نیمه‌کاره ──
  /** چیزی زده شده که هنوز در دفتر نیست؛ پیش از «پایان کار» یا رفتن سراغ دفتر دیگر گفته می‌شود */
  const pending = computed(() => {
    const d = draft.value
    if (!editing.value) return isTyped(d)
    const was = draftOf(editing.value.row)
    return was.serial !== d.serial || was.length !== d.length || was.width !== d.width || was.qty !== d.qty || was.prevNo !== d.prevNo || !sameSpec(was.spec, d.spec)
      || (stash !== null && isTyped(stash.draft))
  })

  function keep() {
    if (!host.drafts) return
    const nothing = !editingId.value && !pending.value && sameSpec(draft.value.spec, lastRow.value?.spec ?? emptySpec())
    const state: Kept = { draft: draft.value, active: active.value, fresh: fresh.value, editingId: editingId.value, stash }
    host.drafts.write(nothing ? null : JSON.stringify(state))
  }
  // هم‌زمان، نه در نوبت بعد: بین این کلید و قطع شدن برق نباید فاصله‌ای باشد
  watch([draft, active, fresh, editingId], keep, { deep: true, flush: 'sync' })

  return {
    pending,
    /** این نشست با نیمه‌کارهٔ دفعهٔ پیش باز شد */
    restored: kept !== null && (kept.editingId !== null || isTyped(kept.draft)),
    draft, active, fresh, problem, editing, editingId, saved, lastRow, suggestion,
    serialText, lengthCm, widthCm, qty, area, lotSerial, nextField,
    focus, type, setText, backspace, clear, setQty, setMode, setSpec,
    next, submit, useAsSerial, repeatBlock, repeatLast, startEdit, cancelEdit: endEdit,
  }
}

export type Entry = ReturnType<typeof useEntry>
