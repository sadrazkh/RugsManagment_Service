/**
 * ارسال مستقیم دفتر به سامانه، از همان راه «ورود از اکسل»: بارگذاری ← بازبینی ← ثبت. هیچ درِ تازه‌ای برای نوشتن باز
 * نمی‌شود؛ فقط فایل را به‌جای دست کاربر خودِ صفحه می‌دهد.
 *
 * «دو محموله از یک دفتر» نباید ممکن باشد، حتی وقتی اینترنت درست وسط ثبت قطع شود و جواب نرسد:
 *   ۱) شناسهٔ ورود هر دفتر در همین مرورگر می‌ماند و ارسال دوباره اول وضعیت همان را می‌پرسد؛
 *   ۲) اگر این یادداشت هم نباشد (مرورگر دیگر)، سامانه فایل یکسان را از SHA-256 می‌شناسد (`duplicateOf`)؛
 *   ۳) تکرار «ثبت» با همان نسخه بی‌خطر است: ورودی که ثبت شده فقط ۴۰۹ می‌دهد.
 */
import { toPersianDigits } from '@/lib/format'
import { request, RequestFailure } from './http'
import { docTotals, type BaleDoc } from './model'
import { isDesktop } from './storage/desktop'
import { buildWorkbook, exportFileName, XLSX_MIME } from './xlsx'
import { crc32 } from './zip'

/** `unsupported` یعنی داخل برنامهٔ ویندوزیم (بی سرور) و دکمهٔ ارسال نباید دیده شود. */
export type SendAvailability = 'ready' | 'signed-out' | 'forbidden' | 'offline' | 'unsupported'

export type SendResult =
  | { ok: true; shipmentNumber: number; shipmentUrl: string }
  /** `importUrl`: بازبینی همان فایل در سامانه، وقتی ردیفی تصمیم می‌خواهد */
  | { ok: false; message: string; importUrl: string | null }

const TEXT = {
  offline: 'به سامانه وصل نیست. فرش‌ها در همین دستگاه ذخیره‌اند؛ اینترنت که وصل شد دوباره بفرستید.',
  signedOut: 'اول وارد سامانه شوید، بعد دوباره بفرستید. فرش‌ها در همین دستگاه ذخیره‌اند.',
  forbidden: 'با این حساب نمی‌شود فرستاد؛ با حساب بازرگان یا مدیر کارگاه وارد شوید.',
  unknown: 'اینترنت وسط ثبت قطع شد و معلوم نیست ثبت شد یا نه. وصل که شد دوباره «ارسال» را بزنید؛ محمولهٔ دوم ساخته نمی‌شود.',
  empty: 'هنوز فرشی در دفتر نیست.',
  desktop: 'از برنامهٔ ویندوز نمی‌شود مستقیم فرستاد؛ فایل اکسل را بگیرید و در «ورود از اکسل» سامانه بدهید.',
  server: 'سامانه جواب درستی نداد و چیزی ثبت نشد؛ کمی بعد دوباره بفرستید.',
  busy: 'درخواست‌ها پشت سر هم زیاد شد؛ نیم دقیقه صبر کنید و دوباره بفرستید.',
  incomplete: 'سامانه همهٔ ردیف‌های این دفتر را نخواند؛ برای اینکه فرشی جا نماند چیزی ثبت نشد. فایل را در سامانه بازبینی کنید.',
} as const

// ── پاسخ‌های سامانه (فقط آنچه این‌جا لازم است) ─────────────────────────────

const PREVIEWED = 1
const COMMITTED = 2

interface SentImport { status: number; shipmentId: string | null; shipmentNumber: number | null }
interface Job { id: string; sheets: string[]; duplicateOf: { id: string } | null }
interface Issue { code: string; severity: string; message: string }
interface Preview {
  counts: { lines: number; pieces: number; errors: number }
  rows: { values: Record<string, string | null>; issues: Issue[] }[]
  version: number
}
interface Committed { shipmentId: string | null; shipmentNumber: number | null }

// ── درخواست ─────────────────────────────────────────────────────────────

function messageFor({ status, said }: RequestFailure): string {
  if (status === 0) return TEXT.offline
  if (status === 401) return TEXT.signedOut
  if (status === 403) return TEXT.forbidden
  if (status === 429) return TEXT.busy
  return status >= 500 || !said ? TEXT.server : said
}

/** صفحه ایستا و بی‌کاربر است، پس توکن ضد CSRF را (که به کاربر جاری بسته است) از سامانه می‌گیرد. */
export const openSession = () => request<{ token: string }>('/api/baleday/session')

const sentImport = (jobId: string) => request<SentImport>(`/api/baleday/imports/${jobId}`)

export async function checkSend(): Promise<SendAvailability> {
  if (isDesktop()) return 'unsupported'
  try {
    await openSession()
    return 'ready'
  } catch (error) {
    const status = error instanceof RequestFailure ? error.status : 0
    return status === 401 ? 'signed-out' : status === 403 ? 'forbidden' : 'offline'
  }
}

// ── یادداشت «این دفتر را با کدام ورود فرستادم» ──────────────────────────────

interface Attempt { jobId: string; mark: string }

const attemptKey = (docId: string) => `baleday.sent.${docId}`

/** اثر انگشت محتوا؛ فایل برای دفتر یکسان بایت‌به‌بایت یکی است. */
const markOf = (bytes: Uint8Array) => `${bytes.length}-${crc32(bytes).toString(16)}`

function recall(docId: string): Attempt | null {
  try {
    const raw = JSON.parse(localStorage.getItem(attemptKey(docId)) ?? 'null') as Partial<Attempt> | null
    return raw && typeof raw.jobId === 'string' && typeof raw.mark === 'string' ? { jobId: raw.jobId, mark: raw.mark } : null
  } catch {
    return null
  }
}

function remember(docId: string, attempt: Attempt) {
  try {
    localStorage.setItem(attemptKey(docId), JSON.stringify(attempt))
  } catch {
    // بی این یادداشت هم `duplicateOf` و یکتایی شمارهٔ فرش جلوی محمولهٔ دوم را می‌گیرند
  }
}

/** محموله‌ای که این دفتر با آن فرستاده شد؛ null یعنی فرستاده نشده، برگردانده شده یا از این مرورگر نبوده. */
export async function sentShipmentId(docId: string): Promise<string | null> {
  const before = recall(docId)
  const sent = before ? await statusOf(before.jobId) : null
  return sent?.status === COMMITTED ? sent.shipmentId : null
}

// ── ارسال ───────────────────────────────────────────────────────────────

const running = new Map<string, Promise<SendResult>>()

/** دو بار زدن دکمه یک ارسال است. */
export function sendToSystem(doc: BaleDoc): Promise<SendResult> {
  const current = running.get(doc.id)
  if (current) return current
  const task = send(doc)
    .catch((error: unknown) => fail(error instanceof RequestFailure ? messageFor(error) : TEXT.server))
    .finally(() => running.delete(doc.id))
  running.set(doc.id, task)
  return task
}

const fail = (message: string, importUrl: string | null = null): SendResult => ({ ok: false, message, importUrl })

const importUrlOf = (jobId: string) => `/Import?id=${jobId}`

/** ورودِ ثبت‌شده‌ای که محموله‌اش هنوز هست؛ وگرنه null (ثبت‌نشده، برگردانده‌شده یا محمولهٔ حذف‌شده). */
function shipmentOf(sent: SentImport | Committed): SendResult | null {
  if (sent.shipmentId === null || sent.shipmentNumber === null) return null
  return { ok: true, shipmentNumber: sent.shipmentNumber, shipmentUrl: `/Shipments/${sent.shipmentId}` }
}

/** وضعیت یک ورود؛ null یعنی دیگر نیست (یا مال کارگاه دیگری است که با همین مرورگر وارد شده بود). */
async function statusOf(jobId: string): Promise<SentImport | null> {
  try {
    return await sentImport(jobId)
  } catch (error) {
    if (error instanceof RequestFailure && error.status === 404) return null
    throw error
  }
}

async function send(doc: BaleDoc): Promise<SendResult> {
  if (isDesktop()) return fail(TEXT.desktop)
  const totals = docTotals(doc)
  if (totals.rows === 0) return fail(TEXT.empty)

  const bytes = buildWorkbook(doc)
  const mark = markOf(bytes)
  const { token } = await openSession()

  const before = recall(doc.id)
  const earlier = before ? await statusOf(before.jobId) : null
  if (before && earlier?.status === COMMITTED) {
    const done = shipmentOf(earlier)
    if (done && before.mark === mark) return done
    if (done) {
      return fail(
        `این دفتر قبلاً محمولهٔ ${toPersianDigits(earlier.shipmentNumber!)} شده و بعد از آن عوض شده است. `
        + 'یا تغییر را در خودِ محموله بزنید، یا آن ورود را در سامانه برگردانید و دوباره بفرستید.',
        importUrlOf(before.jobId),
      )
    }
  }

  const { id: jobId, sheets, duplicateOf } = await upload(doc, bytes, token)
  // همین فایل را شاید خودمان پیش‌تر داده‌ایم و جوابش نرسیده
  const twins = [before?.mark === mark ? before.jobId : null, duplicateOf?.id]
  const alreadyDone = async (): Promise<SendResult | null> => {
    for (const id of new Set(twins)) {
      const twin = id ? await statusOf(id) : null
      const done = twin?.status === COMMITTED ? shipmentOf(twin) : null
      if (!done) continue
      remember(doc.id, { jobId: id!, mark })
      return done
    }
    return null
  }
  const sentBefore = await alreadyDone()
  if (sentBefore) return sentBefore
  remember(doc.id, { jobId, mark })

  // «وصل کن»: فرشی که از قبل با همین شماره و تعداد در انبار است همان می‌ماند و فقط اندازهٔ نهایی‌اش از دفتر می‌آید.
  // تعداد یا بازهٔ دیگر، یا فرشی که در محموله‌ای است، خطای همان ردیف می‌شود و تصمیمش با آدم است.
  const preview = await request<Preview>(`/api/imports/${jobId}/preview`, token, {
    sheet: sheets[0],
    options: { mode: 0, existingSerialPolicy: 0 },
  })
  if (preview.counts.errors > 0) {
    // شاید ثبتِ قبلی هنوز در راه بود و تازه نشست؛ آن وقت «شماره تکراری است» یعنی «رسیده»
    return (await alreadyDone()) ?? fail(explainErrors(preview), importUrlOf(jobId))
  }
  if (preview.counts.lines !== totals.rows || preview.counts.pieces !== totals.pieces) return fail(TEXT.incomplete, importUrlOf(jobId))

  return commit(jobId, token, preview.version)
}

function upload(doc: BaleDoc, bytes: Uint8Array, token: string): Promise<Job> {
  const form = new FormData()
  form.append('file', new Blob([bytes as Uint8Array<ArrayBuffer>], { type: XLSX_MIME }), exportFileName(doc))
  return request<Job>('/api/imports', token, form)
}

const RECHECK_MS = [0, 2_000, 5_000]

/**
 * ثبت نهایی. اگر جواب نیامد، وضعیت همان ورود پرسیده می‌شود و فقط اگر ثبت نشده بود همان ثبت (با همان نسخه) تکرار
 * می‌شود؛ سامانه ثبت‌ها را پشت قفل کارگاه یکی‌یکی می‌کند، پس حتی درخواست اولی که هنوز در راه است دوتا نمی‌سازد.
 */
async function commit(jobId: string, token: string, version: number): Promise<SendResult> {
  for (const wait of [...RECHECK_MS, null]) {
    try {
      const done = shipmentOf(await request<Committed>(`/api/imports/${jobId}/commit`, token, { saveMapping: false, version }))
      return done ?? fail(TEXT.server, importUrlOf(jobId))
    } catch (error) {
      if (!(error instanceof RequestFailure)) throw error
      if (!error.unknownOutcome && error.status !== 409) return fail(messageFor(error), importUrlOf(jobId))

      const sent = await statusOf(jobId).catch((e: unknown) => {
        if (e instanceof RequestFailure && e.unknownOutcome) return undefined
        throw e
      })
      const done = sent?.status === COMMITTED ? shipmentOf(sent) : null
      if (done) return done
      // ۴۰۹ و ثبت‌نشده: همین ورود در پنجرهٔ دیگری دوباره بازبینی یا برگردانده شده
      if (error.status === 409 && sent !== undefined) return fail(messageFor(error), importUrlOf(jobId))
      if (sent === null || (sent && sent.status !== PREVIEWED)) return fail(TEXT.server, importUrlOf(jobId))
      if (wait === null) return fail(TEXT.unknown)
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
  return fail(TEXT.unknown)
}

// ── توضیح خطاها ─────────────────────────────────────────────────────────

/** خطاهایی که متن کوتاه سامانه برای پسری که پای گوشی است کافی نیست. */
const EXPLAIN: Record<string, string> = {
  E_SERIAL_EXISTS: 'از قبل در سامانه هست (در محموله‌ای دیگر، یا با تعداد و بازهٔ متفاوت)',
  E_SERIAL_LOCKED: 'در محمولهٔ قطعی‌شده است',
}

function explainErrors(preview: Preview): string {
  const byCode = new Map<string, { message: string; serials: string[] }>()
  let rows = 0
  for (const row of preview.rows) {
    const errors = row.issues.filter((i) => i.severity === 'error')
    if (errors.length > 0) rows++
    for (const issue of errors) {
      const group = byCode.get(issue.code) ?? { message: EXPLAIN[issue.code] ?? issue.message, serials: [] }
      group.serials.push(row.values.serial || '؟')
      byCode.set(issue.code, group)
    }
  }
  const reasons = [...byCode.values()].map(({ message, serials }) => {
    const shown = serials.slice(0, 3).join('، ') + (serials.length > 3 ? ` و ${serials.length - 3} شمارهٔ دیگر` : '')
    return `${shown}: ${message.replace(/\.$/, '')}.`
  })
  return toPersianDigits(`چیزی ثبت نشد؛ ${rows} ردیف تصمیم شما را می‌خواهد. ${reasons.join(' ')}`)
}
