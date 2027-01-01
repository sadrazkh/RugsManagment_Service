/**
 * هستهٔ «دفتر عدل‌بندی»: داده و قاعده‌ها، بی هیچ صفحه و بی هیچ ذخیره‌سازی.
 *
 * این دفتر روز عدل‌بندی روی سرفیس و بی‌اینترنت کار می‌کند و آخرش فایلی می‌دهد که سامانه از «ورود از اکسل» می‌خواند؛
 * پس قاعده‌ها همان‌هایی‌اند که سامانه می‌سنجد (شماره، بازه، تعداد، اندازه)، وگرنه خطا بعد از رفتن فرش‌ها معلوم می‌شد.
 *
 * اندازه‌ها «سانت صحیح» نگه داشته می‌شوند، نه متر اعشاری: ۲۰۸ × ۲۱۰ با عدد صحیح دقیق ضرب می‌شود و مساحت دقیقاً همان
 * ROUND(L×W, 2) سرور است (۲٫۳۰ × ۱٫۶۵ = ۳٫۸۰ و نه ۳٫۷۹ ممیز شناور). مساحت‌ها «صدم متر مربع»‌اند.
 *
 * همهٔ تابع‌های تغییر، سند تازه برمی‌گردانند و ورودی را دست نمی‌زنند؛ «برگردان» به همین تکیه دارد.
 */
import { newId } from '@/lib/ids'
import { normalizeDigits } from '@/lib/money'

export const SCHEMA = 1
export const MIN_CM = 5
export const MAX_CM = 3000
/** عدد بی‌ممیزِ بزرگ‌تر از این «سانت» است (۲۰۸ یعنی ۲٫۰۸ متر)؛ همان مرز W_DIM_CM سامانه. */
export const MAX_BARE_METERS = 12
export const MAX_QTY = 1000
export const MAX_BALE_NUMBER = 9999
export const MAX_SERIAL_LENGTH = 40
export const MAX_PREV_NO_LENGTH = 60
export const DEFAULT_TARGET_M2 = 13
/** بالاتر از هدف + ۱۰٪ عدل «سنگین» است (همان تلورانس پیش‌فرض سامانه). */
export const TARGET_TOLERANCE = 0.1

// ── داده ────────────────────────────────────────────────────────────────

/** مشخصات توصیفی فرش؛ خالی یعنی نگفته. */
export interface RugSpec {
  bgColor: string
  borderColor: string
  pattern: string
  origin: string
  material: string
}

export type SpecField = keyof RugSpec
export const SPEC_FIELDS: readonly SpecField[] = ['bgColor', 'borderColor', 'pattern', 'origin', 'material']

export const SPEC_LABELS: Record<SpecField, string> = {
  bgColor: 'رنگ متن',
  borderColor: 'رنگ حاشیه',
  pattern: 'نقشه',
  origin: 'محل بافت',
  material: 'جنس',
}

/** یک ردیف: یک فرش، یا «دسته» (چند تختهٔ هم‌شکل با بازهٔ شماره، مثل ۳۹۱۱ - ۳۹۶۰ × ۵۰). */
export interface RugRow {
  id: string
  /** شکل متعارف با ارقام لاتین: «3778»، «3911 - 3960» یا «A-12» */
  serial: string
  qty: number
  lengthCm: number
  widthCm: number
  spec: RugSpec
  /**
   * «شمارهٔ قبلی»: شماره‌ای که فرش در پرونده‌های قدیمی دارد، فقط برای پیدا کردن آن پرونده. متن آزاد است و هیچ قاعدهٔ
   * «شماره» را ندارد: خودش زیاد نمی‌شود، تکراری‌اش مجاز است و پیشنهاد ندارد. نبودنش یعنی نگفته.
   */
  prevNo?: string
  /** شناسهٔ عکس‌ها؛ نبودنش یعنی عکس ندارد. خود عکس هرگز اینجا نیست (توضیح در بخش «عکس‌ها»). */
  photos?: string[]
}

export interface BaleEntry {
  id: string
  number: number
  rows: RugRow[]
  /** عکس‌های کل عدل */
  photos?: string[]
}

export interface BaleDoc {
  schema: typeof SCHEMA
  id: string
  title: string
  /** تاریخ کار، ISO میلادی (yyyy-MM-dd) */
  date: string
  targetM2: number
  createdAt: string
  updatedAt: string
  currentBaleId: string
  bales: BaleEntry[]
  /** آخرین خروجی اکسل؛ برای «بعد از خروجی چیزی عوض شده» */
  exportedAt: string | null
  /** شمارهٔ محموله‌ای که سامانه ساخت، اگر مستقیم فرستاده شده */
  sentShipmentNumber: number | null
}

/** آنچه صفحهٔ ورود برای یک ثبت می‌دهد. */
export interface RowInput {
  serial: string
  qty: number
  lengthCm: number
  widthCm: number
  spec: RugSpec
  /** در ویرایش: نبودنش یعنی «دست نزن» و متن خالی یعنی «پاک کن». */
  prevNo?: string
}

export interface Problem {
  field: 'serial' | 'qty' | 'length' | 'width'
  message: string
  /** ردیفی که با این شماره تداخل دارد */
  conflictRowId?: string
}

export type Result<T> = { ok: true; value: T } | { ok: false; problem: Problem }

const ok = <T>(value: T): Result<T> => ({ ok: true, value })
const fail = (field: Problem['field'], message: string, conflictRowId?: string): { ok: false; problem: Problem } => ({
  ok: false,
  problem: conflictRowId ? { field, message, conflictRowId } : { field, message },
})

// ── ساختن ───────────────────────────────────────────────────────────────

export function emptySpec(): RugSpec {
  return { bgColor: '', borderColor: '', pattern: '', origin: '', material: '' }
}

export function newDoc(date: string, title = '', now = new Date().toISOString()): BaleDoc {
  const bale: BaleEntry = { id: newId(), number: 1, rows: [] }
  return {
    schema: SCHEMA,
    id: newId(),
    title,
    date,
    targetM2: DEFAULT_TARGET_M2,
    createdAt: now,
    updatedAt: now,
    currentBaleId: bale.id,
    bales: [bale],
    exportedAt: null,
    sentShipmentNumber: null,
  }
}

// ── خواندن آنچه تایپ شده ─────────────────────────────────────────────────

/**
 * اندازه به سانت. هر دو عادت را می‌فهمد: «208» و «2.08» و «۲٫۰۸» و «۲/۰۸» همه ۲۰۸ سانت؛ «2» یعنی ۲ متر و «40» یعنی
 * ۴۰ سانت. null یعنی هنوز عدد نیست یا بیرون از ۵ سانت تا ۳۰ متر یا دقیق‌تر از سانت است.
 */
export function parseSizeCm(text: string): number | null {
  const raw = normalizeDigits(text).trim().replace(/[٫/,،]/g, '.')
  const m = /^(\d{1,4})(?:\.(\d{0,2}))?$/.exec(raw)
  if (!m) return null
  const whole = Number(m[1])
  const hasPoint = raw.includes('.')
  const cm = hasPoint || whole <= MAX_BARE_METERS ? whole * 100 + Number((m[2] ?? '').padEnd(2, '0')) : whole
  return cm >= MIN_CM && cm <= MAX_CM ? cm : null
}

/** «2.08» برای فایل و خانهٔ ورود (لاتین، همیشه دو رقم). */
export function metersText(cm: number): string {
  return `${Math.floor(cm / 100)}.${String(cm % 100).padStart(2, '0')}`
}

export interface ParsedSerial {
  display: string
  from: number | null
  to: number | null
}

const INT_MAX = 2_147_483_647

/** همان قاعدهٔ `SerialNumber` سرور. */
export function parseSerial(text: string): Result<ParsedSerial> {
  const raw = normalizeDigits(text).replace(/\s+/g, ' ').trim()
  if (!raw) return fail('serial', 'شمارهٔ فرش را بزنید.')
  if (raw.length > MAX_SERIAL_LENGTH) return fail('serial', 'شماره حداکثر ۴۰ حرف است.')

  const m = /^(\d+)(?:\s*(?:[-–—_]|تا)\s*(\d+))?$/.exec(raw)
  if (m) {
    const from = Number(m[1])
    if (m[2] === undefined) return ok(from <= INT_MAX ? { display: m[1], from, to: from } : { display: raw, from: null, to: null })
    const to = Number(m[2])
    if (from > INT_MAX || to > INT_MAX) return fail('serial', 'شماره را مثل ۳۷۷۸ و دسته را مثل ۳۹۱۱ - ۳۹۶۰ بنویسید.')
    if (to < from) return fail('serial', 'در دسته، شمارهٔ اول باید کوچک‌تر باشد؛ مثل ۳۹۱۱ - ۳۹۶۰ بنویسید.')
    if (to - from + 1 > 10_000) return fail('serial', 'یک دسته حداکثر ۱۰٬۰۰۰ شماره دارد.')
    return ok(from === to ? { display: m[1], from, to } : { display: `${m[1]} - ${m[2]}`, from, to })
  }
  if (/^[\d\s\-–—_]+$/.test(raw)) return fail('serial', 'شماره را مثل ۳۷۷۸ و دسته را مثل ۳۹۱۱ - ۳۹۶۰ بنویسید.')
  return ok({ display: raw, from: null, to: null })
}

// ── جمع‌ها ───────────────────────────────────────────────────────────────

/** مساحت یک تخته، صدم متر مربع: ROUND(L×W, 2) با «نصفه رو به بالا»، روی عدد صحیح. */
export function pieceArea(lengthCm: number, widthCm: number): number {
  return Math.floor((lengthCm * widthCm + 50) / 100)
}

export interface Totals {
  rows: number
  pieces: number
  /** صدم متر مربع */
  area: number
}

export function totalsOf(rows: readonly RugRow[]): Totals {
  let pieces = 0
  let area = 0
  for (const r of rows) {
    pieces += r.qty
    area += pieceArea(r.lengthCm, r.widthCm) * r.qty
  }
  return { rows: rows.length, pieces, area }
}

export function docTotals(doc: BaleDoc): Totals & { bales: number } {
  return { ...totalsOf(allRows(doc)), bales: doc.bales.filter((b) => b.rows.length > 0).length }
}

export type BaleLoad = 'empty' | 'filling' | 'full' | 'over'

/** پر بودن عدل نسبت به هدف: تا ۹۰٪ جا دارد، بعد «پر»، بالای ۱۱۰٪ «سنگین». */
export function baleLoad(area: number, targetM2: number): BaleLoad {
  if (area === 0) return 'empty'
  if (targetM2 <= 0) return 'filling'
  const ratio = area / 100 / targetM2
  if (ratio > 1 + TARGET_TOLERANCE) return 'over'
  return ratio >= 0.9 ? 'full' : 'filling'
}

// ── پیدا کردن ────────────────────────────────────────────────────────────

export function allRows(doc: BaleDoc): RugRow[] {
  return doc.bales.flatMap((b) => b.rows)
}

export function currentBale(doc: BaleDoc): BaleEntry {
  return doc.bales.find((b) => b.id === doc.currentBaleId) ?? doc.bales[0]
}

export function findRow(doc: BaleDoc, rowId: string): { bale: BaleEntry; row: RugRow } | null {
  for (const bale of doc.bales) {
    const row = bale.rows.find((r) => r.id === rowId)
    if (row) return { bale, row }
  }
  return null
}

/** ردیفی که این شماره را (کامل یا بخشی از بازه‌اش را) دارد. */
export function findConflict(doc: BaleDoc, serial: ParsedSerial, ignoreRowId?: string): { bale: BaleEntry; row: RugRow } | null {
  for (const bale of doc.bales) {
    for (const row of bale.rows) {
      if (row.id === ignoreRowId) continue
      const other = parseSerial(row.serial)
      if (!other.ok) continue
      const o = other.value
      const overlap =
        serial.from !== null && o.from !== null ? serial.from <= o.to! && o.from <= serial.to! : serial.display === o.display
      if (overlap) return { bale, row }
    }
  }
  return null
}

/**
 * شمارهٔ پیشنهادی بعدی: یکی بعد از آخرین ردیفی که ثبت شده (نه بزرگ‌ترین شمارهٔ دفتر — اگر وسط کار شمارهٔ پرتی خورد،
 * پیشنهاد باید دنبال همان چیزی باشد که الان دست اوست)، و اگر آن شماره پیش‌تر مصرف شده، اولین شمارهٔ آزاد بعدش.
 */
export function suggestSerial(doc: BaleDoc, lastSerial: string | null): string {
  if (!lastSerial) return ''
  const parsed = parseSerial(lastSerial)
  if (!parsed.ok || parsed.value.to === null) return ''
  let next = parsed.value.to + 1
  for (;;) {
    const hit = findConflict(doc, { display: String(next), from: next, to: next })
    if (!hit) return String(next)
    const taken = parseSerial(hit.row.serial)
    next = taken.ok && taken.value.to !== null ? taken.value.to + 1 : next + 1
  }
}

/** پیشنهادهای آمادهٔ هر مشخصه، از «صورت نگله‌بندی»‌های خودِ بازرگان. */
export const PRESETS: Record<SpecField, readonly string[]> = {
  bgColor: ['لاکی', 'کرم', 'سفید', 'سرمه‌ای', 'آبی', 'سبز', 'زرد', 'شتری', 'طوسی', 'قهوه‌ای', 'مسی', 'خاکستری', 'الوان'],
  borderColor: ['لاکی', 'کرم', 'سفید', 'سرمه‌ای', 'آبی', 'سبز', 'زرد', 'شتری', 'طوسی', 'قهوه‌ای', 'مسی', 'خاکستری', 'الوان'],
  pattern: ['ساده', 'ترنج', 'خشت', 'درختی', 'سوزوندنی', 'پرچمی', 'ریزموج', 'دورنما', 'سراسر', 'گنبد', 'طرح‌دار'],
  origin: ['گبه', 'خراسان تجاری', 'نائین ۹ لا'],
  material: ['پشم', 'ابریشم', 'پشم و ابریشم', 'پنبه'],
}

/** مقدارهای یک مشخصه برای دکمه‌ها: اول پرمصرف‌های همین دفتر، بعد پیشنهادهای آماده. */
export function knownValues(doc: BaleDoc, field: SpecField): string[] {
  const counts = new Map<string, number>()
  for (const row of allRows(doc)) {
    const value = row.spec[field]
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  const used = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([value]) => value)
  return [...used, ...PRESETS[field].filter((p) => !counts.has(p))]
}

// ── سنجیدن ───────────────────────────────────────────────────────────────

function cleanSpec(spec: RugSpec): RugSpec {
  const out = emptySpec()
  for (const f of SPEC_FIELDS) out[f] = (spec[f] ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
  return out
}

/** ارقام لاتین می‌شوند تا جست‌وجویش در سامانه به صفحه‌کلید فارسی یا انگلیسی بستگی نداشته باشد. */
function cleanPrevNo(text: string | undefined): { prevNo?: string } {
  const prevNo = normalizeDigits(text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_PREV_NO_LENGTH).trim()
  return prevNo ? { prevNo } : {}
}

function checkSize(cm: number, field: 'length' | 'width'): Problem | null {
  const label = field === 'length' ? 'طول' : 'عرض'
  return Number.isInteger(cm) && cm >= MIN_CM && cm <= MAX_CM
    ? null
    : { field, message: `${label} را بزنید؛ مثل ۲۰۸ یا ۲٫۰۸.` }
}

function checkQty(qty: number): Problem | null {
  return Number.isInteger(qty) && qty >= 1 && qty <= MAX_QTY ? null : { field: 'qty', message: 'تعداد باید از ۱ تا ۱۰۰۰ باشد.' }
}

function conflictProblem(hit: { bale: BaleEntry; row: RugRow }, display: string): { ok: false; problem: Problem } {
  return fail('serial', `شمارهٔ ${display} قبلاً در عدل ${hit.bale.number} ثبت شده است.`, hit.row.id)
}

// ── تغییرها ───────────────────────────────────────────────────────────────

/** `lot` یک ردیف با بازهٔ شماره؛ `separate` برای هر تخته یک ردیف با شمارهٔ پشت سر هم. */
export type AddMode = 'lot' | 'separate'

/**
 * افزودن به عدل جاری. با تعداد بیش از یک و شمارهٔ تک («3911» × ۵۰)، `lot` ردیف «3911 - 3960» و `separate` پنجاه ردیف
 * می‌سازد. یا همه ثبت می‌شوند یا هیچ‌کدام.
 */
export function addRows(doc: BaleDoc, input: RowInput, mode: AddMode = 'lot'): Result<{ doc: BaleDoc; rowIds: string[] }> {
  const parsed = parseSerial(input.serial)
  if (!parsed.ok) return parsed
  const bad = checkQty(input.qty) ?? checkSize(input.lengthCm, 'length') ?? checkSize(input.widthCm, 'width')
  if (bad) return { ok: false, problem: bad }

  const { from, to, display } = parsed.value
  const isRange = from !== null && to !== null && to > from
  const spec = cleanSpec(input.spec)
  const base = { lengthCm: input.lengthCm, widthCm: input.widthCm, spec, ...cleanPrevNo(input.prevNo) }

  let rows: RugRow[]
  if (mode === 'separate' && input.qty > 1) {
    if (from === null) return fail('serial', 'برای چند ردیف پشت سر هم، شماره باید عدد باشد.')
    if (isRange && to! - from + 1 < input.qty) return fail('qty', 'این بازهٔ شماره از تعداد کوتاه‌تر است.')
    // «3985 - 4003» × ۱۰ یعنی بعضی شماره‌ها نیستند و نمی‌دانیم کدام؛ شمارهٔ حدسی روی فرش اشتباه می‌نشست
    if (isRange && to! - from + 1 > input.qty)
      return fail('qty', 'این بازه بیشتر از تعداد شماره دارد و معلوم نیست کدام‌ها هستند. «یک دسته» را بزنید یا فرش‌ها را تک‌تک ثبت کنید.')
    rows = Array.from({ length: input.qty }, (_, i) => ({ ...base, spec: { ...spec }, id: newId(), serial: String(from + i), qty: 1 }))
  } else {
    if (isRange && to! - from! + 1 < input.qty) return fail('qty', 'این بازهٔ شماره از تعداد کوتاه‌تر است.')
    const serial = input.qty > 1 && from !== null && !isRange ? `${from} - ${from + input.qty - 1}` : display
    rows = [{ ...base, id: newId(), serial, qty: input.qty }]
  }

  const last = parseSerial(rows[rows.length - 1].serial)
  if (from !== null && last.ok && last.value.to !== null) {
    const span = { display: rows.length === 1 ? rows[0].serial : `${from} - ${last.value.to}`, from, to: last.value.to }
    const hit = findConflict(doc, span)
    if (hit) return conflictProblem(hit, hit.row.serial)
  } else {
    const hit = findConflict(doc, parsed.value)
    if (hit) return conflictProblem(hit, display)
  }

  const target = currentBale(doc).id
  return ok({
    doc: { ...doc, bales: doc.bales.map((b) => (b.id === target ? { ...b, rows: [...b.rows, ...rows] } : b)) },
    rowIds: rows.map((r) => r.id),
  })
}

/** ویرایش یک ردیف در همان جا. */
export function updateRow(doc: BaleDoc, rowId: string, input: RowInput): Result<BaleDoc> {
  const found = findRow(doc, rowId)
  if (!found) return fail('serial', 'این ردیف دیگر در دفتر نیست.')
  const parsed = parseSerial(input.serial)
  if (!parsed.ok) return parsed
  const bad = checkQty(input.qty) ?? checkSize(input.lengthCm, 'length') ?? checkSize(input.widthCm, 'width')
  if (bad) return { ok: false, problem: bad }

  let serial = parsed.value
  if (serial.from !== null && serial.to === serial.from && input.qty > 1) {
    const to = serial.from + input.qty - 1
    serial = { display: `${serial.from} - ${to}`, from: serial.from, to }
  }
  if (serial.from !== null && serial.to! - serial.from + 1 < input.qty) return fail('qty', 'این بازهٔ شماره از تعداد کوتاه‌تر است.')
  const hit = findConflict(doc, serial, rowId)
  if (hit) return conflictProblem(hit, serial.display)

  const next: RugRow = {
    id: rowId,
    serial: serial.display,
    qty: input.qty,
    lengthCm: input.lengthCm,
    widthCm: input.widthCm,
    spec: cleanSpec(input.spec),
    ...cleanPrevNo(input.prevNo ?? found.row.prevNo),
    ...(found.row.photos ? { photos: found.row.photos } : {}),
  }
  return ok({ ...doc, bales: doc.bales.map((b) => ({ ...b, rows: b.rows.map((r) => (r.id === rowId ? next : r)) })) })
}

/** فقط چند مشخصهٔ توصیفی را روی چند ردیف عوض می‌کند («همهٔ این‌ها گبه‌اند»). */
export function patchSpec(doc: BaleDoc, rowIds: Iterable<string>, patch: Partial<RugSpec>): BaleDoc {
  const ids = new Set(rowIds)
  return {
    ...doc,
    bales: doc.bales.map((b) => ({
      ...b,
      rows: b.rows.map((r) => (ids.has(r.id) ? { ...r, spec: cleanSpec({ ...r.spec, ...patch }) } : r)),
    })),
  }
}

export function removeRows(doc: BaleDoc, rowIds: Iterable<string>): BaleDoc {
  const ids = new Set(rowIds)
  return { ...doc, bales: doc.bales.map((b) => ({ ...b, rows: b.rows.filter((r) => !ids.has(r.id)) })) }
}

/** بردن ردیف‌ها به عدل دیگر، به ترتیب فعلی‌شان، ته آن عدل. `'new'` عدل تازه می‌سازد؛ عدل جاری عوض نمی‌شود. */
export function moveRows(doc: BaleDoc, rowIds: Iterable<string>, target: string | 'new'): BaleDoc {
  const ids = new Set(rowIds)
  const moving = allRows(doc).filter((r) => ids.has(r.id))
  if (moving.length === 0) return doc
  const base = target === 'new' ? { ...doc, bales: [...doc.bales, { id: newId(), number: nextBaleNumber(doc), rows: [] }] } : doc
  const targetId = target === 'new' ? base.bales[base.bales.length - 1].id : target
  if (!base.bales.some((b) => b.id === targetId)) return doc
  return {
    ...base,
    bales: base.bales.map((b) => {
      const kept = b.rows.filter((r) => !ids.has(r.id))
      return { ...b, rows: b.id === targetId ? [...kept, ...moving] : kept }
    }),
  }
}

export function nextBaleNumber(doc: BaleDoc): number {
  return Math.min(MAX_BALE_NUMBER, doc.bales.reduce((max, b) => Math.max(max, b.number), 0) + 1)
}

/** «عدل بعدی»: اگر عدل خالی‌ای ته دفتر هست همان را باز می‌کند، پس دو بار زدن عدل خالی اضافه نمی‌سازد. */
export function startNextBale(doc: BaleDoc): BaleDoc {
  const last = doc.bales.reduce((a, b) => (b.number > a.number ? b : a))
  if (last.rows.length === 0) return { ...doc, currentBaleId: last.id }
  const bale: BaleEntry = { id: newId(), number: nextBaleNumber(doc), rows: [] }
  return { ...doc, bales: [...doc.bales, bale], currentBaleId: bale.id }
}

export function selectBale(doc: BaleDoc, baleId: string): BaleDoc {
  return doc.bales.some((b) => b.id === baleId) ? { ...doc, currentBaleId: baleId } : doc
}

/**
 * حذف عدل با فرش‌هایش؛ همیشه دست‌کم یک عدل می‌ماند. شمارهٔ بقیه دست نمی‌خورد: روی عدل‌های بسته‌شده شماره نوشته‌اند.
 */
export function removeBale(doc: BaleDoc, baleId: string): BaleDoc {
  const index = doc.bales.findIndex((b) => b.id === baleId)
  if (index < 0) return doc
  let bales = doc.bales.filter((b) => b.id !== baleId)
  if (bales.length === 0) bales = [{ id: newId(), number: 1, rows: [] }]
  const currentBaleId = doc.currentBaleId === baleId ? bales[Math.min(index, bales.length - 1)].id : doc.currentBaleId
  return { ...doc, bales, currentBaleId }
}

// ── عکس‌ها (اختیاری) ──────────────────────────────────────────────────────
//
// دفتر فقط شناسهٔ عکس را دارد و خود عکس جدا ذخیره می‌شود (`PhotoStore`). پس ذخیرهٔ خودکار هر ثبت همان‌قدر سبک می‌ماند و
// عکس خراب یا گم‌شده هیچ‌وقت جلوی باز شدن یا ذخیرهٔ دفتر را نمی‌گیرد. ترتیب همیشه این است: اول عکس روی دیسک، بعد شناسه در
// دفتر. برداشتن شناسه فایل را پاک نمی‌کند، وگرنه «برگردان» عکسی نداشت که برگرداند.

/** سقف عکس هر فرش یا عدل؛ گالری هر فرش در سامانه هم بی‌انتها نیست. */
export const MAX_PHOTOS = 8

const PHOTO_ID = /^[a-z0-9][a-z0-9-]{0,63}$/

export type PhotoTarget = { kind: 'row' | 'bale'; id: string }

export function photosOf(doc: BaleDoc, target: PhotoTarget): readonly string[] {
  const holder = target.kind === 'row' ? findRow(doc, target.id)?.row : doc.bales.find((b) => b.id === target.id)
  return holder?.photos ?? []
}

function setPhotos(doc: BaleDoc, target: PhotoTarget, photos: string[]): BaleDoc {
  const apply = <T extends { id: string; photos?: string[] }>(item: T): T => {
    if (item.id !== target.id) return item
    const { photos: _old, ...rest } = item
    return (photos.length > 0 ? { ...rest, photos } : rest) as T
  }
  return {
    ...doc,
    bales: doc.bales.map((b) => (target.kind === 'bale' ? apply(b) : { ...b, rows: b.rows.map(apply) })),
  }
}

/** سند یکسان برمی‌گردد اگر جای عکس دیگر نیست، شناسه نادرست یا تکراری است، یا جا پر شده. */
export function attachPhoto(doc: BaleDoc, target: PhotoTarget, photoId: string): BaleDoc {
  const exists = target.kind === 'row' ? findRow(doc, target.id) !== null : doc.bales.some((b) => b.id === target.id)
  const photos = photosOf(doc, target)
  if (!exists || !PHOTO_ID.test(photoId) || photos.includes(photoId) || photos.length >= MAX_PHOTOS) return doc
  return setPhotos(doc, target, [...photos, photoId])
}

export function detachPhoto(doc: BaleDoc, target: PhotoTarget, photoId: string): BaleDoc {
  const photos = photosOf(doc, target)
  return photos.includes(photoId) ? setPhotos(doc, target, photos.filter((p) => p !== photoId)) : doc
}

export interface PhotoFile {
  photoId: string
  baleNumber: number
  /** null یعنی عکس کل عدل */
  serial: string | null
  fileName: string
}

/**
 * همهٔ عکس‌های دفتر با نامی که هم آدم می‌فهمد و هم سامانه از رویش فرش را پیدا می‌کند: «عدل 3 - فرش 3911 تا 3960 - 1.jpg»
 * و «عدل 3 - 1.jpg». ارقام لاتین‌اند چون این نام دوباره خوانده می‌شود.
 */
export function photoFiles(doc: BaleDoc): PhotoFile[] {
  const files: PhotoFile[] = []
  const used = new Set<string>()
  const push = (ids: readonly string[] | undefined, baleNumber: number, serial: string | null) =>
    ids?.forEach((photoId, i) => {
      const rug = serial === null ? '' : ` - فرش ${serial.replace(' - ', ' تا ').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')}`
      let fileName = `عدل ${baleNumber}${rug} - ${i + 1}.jpg`
      for (let n = 2; used.has(fileName); n++) fileName = `عدل ${baleNumber}${rug} - ${i + 1} (${n}).jpg`
      used.add(fileName)
      files.push({ photoId, baleNumber, serial, fileName })
    })
  for (const bale of doc.bales) {
    push(bale.photos, bale.number, null)
    for (const row of bale.rows) push(row.photos, bale.number, row.serial)
  }
  return files
}

/** عکس ناآشنا فقط خودش کنار می‌رود؛ دفتر به‌خاطر عکس رد نمی‌شود. */
function readPhotos(value: unknown): { photos?: string[] } {
  if (!Array.isArray(value)) return {}
  const photos = [...new Set(value.filter((v): v is string => typeof v === 'string' && PHOTO_ID.test(v)))]
  return photos.length > 0 ? { photos } : {}
}

// ── فایل دفتر (پشتیبان و جابه‌جایی) ───────────────────────────────────────

const FILE_MARK = 'rugs-baleday'

export function serializeDoc(doc: BaleDoc): string {
  return JSON.stringify({ app: FILE_MARK, schema: SCHEMA, doc })
}

const isText = (v: unknown): v is string => typeof v === 'string'
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * خواندن فایل دفتر؛ فایل خراب یا ناآشنا null است و هرگز نیمه‌کاره باز نمی‌شود. تک‌تک خانه‌ها سنجیده می‌شوند چون این متن
 * ممکن است از فلش یا نسخهٔ دیگر برنامه آمده باشد.
 */
export function parseDoc(text: string): BaleDoc | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObj(raw) || raw.app !== FILE_MARK || raw.schema !== SCHEMA || !isObj(raw.doc)) return null
  const d = raw.doc
  if (!isText(d.id) || !isText(d.date) || !/^\d{4}-\d{2}-\d{2}$/.test(d.date) || !Array.isArray(d.bales) || d.bales.length === 0) return null

  const bales: BaleEntry[] = []
  for (const b of d.bales as unknown[]) {
    if (!isObj(b) || !isText(b.id) || !isNum(b.number) || !Array.isArray(b.rows)) return null
    const rows: RugRow[] = []
    for (const r of b.rows as unknown[]) {
      if (!isObj(r) || !isText(r.id) || !isText(r.serial) || !isNum(r.qty) || !isNum(r.lengthCm) || !isNum(r.widthCm)) return null
      const spec = emptySpec()
      if (isObj(r.spec)) for (const f of SPEC_FIELDS) if (isText(r.spec[f])) spec[f] = r.spec[f]
      rows.push({ id: r.id, serial: r.serial, qty: r.qty, lengthCm: r.lengthCm, widthCm: r.widthCm, spec, ...cleanPrevNo(isText(r.prevNo) ? r.prevNo : ''), ...readPhotos(r.photos) })
    }
    bales.push({ id: b.id, number: b.number, rows, ...readPhotos(b.photos) })
  }
  const now = new Date().toISOString()
  return {
    schema: SCHEMA,
    id: d.id,
    title: isText(d.title) ? d.title : '',
    date: d.date,
    targetM2: isNum(d.targetM2) && d.targetM2 >= 0 ? d.targetM2 : DEFAULT_TARGET_M2,
    createdAt: isText(d.createdAt) ? d.createdAt : now,
    updatedAt: isText(d.updatedAt) ? d.updatedAt : now,
    currentBaleId: isText(d.currentBaleId) && bales.some((b) => b.id === d.currentBaleId) ? d.currentBaleId : bales[bales.length - 1].id,
    bales,
    exportedAt: isText(d.exportedAt) ? d.exportedAt : null,
    sentShipmentNumber: isNum(d.sentShipmentNumber) ? d.sentShipmentNumber : null,
  }
}
