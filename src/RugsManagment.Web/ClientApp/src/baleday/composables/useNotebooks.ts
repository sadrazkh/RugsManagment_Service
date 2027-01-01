/**
 * دفترها: باز کردن، عوض کردن، ساختن، حذف و پشتیبان.
 *
 * اصل: تا وقتی دفتر قبلی «نوشته شده» برنگشته، از آن بیرون نمی‌رویم؛ و دفتری که خوانده نشد هرگز با دفتر خالی جایگزین
 * نمی‌شود (دفتر تازه همیشه شناسهٔ تازه دارد).
 */
import { computed, shallowRef, watch } from 'vue'
import { newId } from '@/lib/ids'
import { iranTodayIso } from '@/lib/jalali'
import { allRows, docTotals, newDoc, parseDoc, photoFiles, serializeDoc, type BaleDoc, type RugRow } from '../model'
import { openSession, type BaleDaySession } from '../session'
import type { BaleDayStore, DocSummary } from '../store'
import { fa } from './fa'
import { clearPending, forgetLocal, readPendings, writePending, type Pending } from './local'

export type Phase = 'loading' | 'ready' | 'failed'

export function summaryOf(doc: BaleDoc): DocSummary {
  const t = docTotals(doc)
  return { id: doc.id, title: doc.title, date: doc.date, updatedAt: doc.updatedAt, bales: t.bales, pieces: t.pieces }
}

export type ImportStep = { kind: 'done' } | { kind: 'failed'; message: string } | { kind: 'conflict'; file: BaleDoc; mine: DocSummary }

/** پیام خودِ انبار وقتی فارسی است («حافظه پر است»، «پنجرهٔ دیگر جلوتر است»)؛ خطای انگلیسی مرورگر به درد او نمی‌خورد. */
function reasonOf(error: unknown): string {
  return error instanceof Error && /[\u0600-\u06ff]/.test(error.message) ? error.message : ''
}

/** هر فرش `note`، با همین اندازه و مشخصات و عکس، در `doc` هم هست. */
function hasAllOf(doc: BaleDoc, note: BaleDoc): boolean {
  const mark = (r: RugRow) => JSON.stringify([r.id, r.serial, r.qty, r.lengthCm, r.widthCm, r.spec, r.prevNo ?? '', r.photos ?? []])
  const here = new Set(allRows(doc).map(mark))
  const balePhotos = new Set(doc.bales.flatMap((b) => b.photos ?? []))
  return allRows(note).every((r) => here.has(mark(r))) && note.bales.every((b) => (b.photos ?? []).every((p) => balePhotos.has(p)))
}

/** یکی بودن دو نسخهٔ یک دفتر، بی مهرهای زمان و عدل باز */
const sameContent = (a: BaleDoc, b: BaleDoc): boolean => {
  // از `parseDoc` رد می‌شود تا ترتیب کلیدها هم یکی باشد
  const bare = (d: BaleDoc) => {
    const p = parseDoc(serializeDoc(d)) ?? d
    return JSON.stringify([p.title, p.date, p.targetM2, p.bales])
  }
  return bare(a) === bare(b)
}

/**
 * عکس‌ها زیر شناسهٔ دفترند، پس نسخهٔ جدای یک دفتر عکس‌های خودش را لازم دارد. نشدنِ یک عکس فقط جای همان عکس را خالی
 * می‌گذارد و جلوی خود دفتر را نمی‌گیرد.
 */
async function copyPhotos({ photos }: BaleDayStore, fromId: string, doc: BaleDoc): Promise<void> {
  if (!photos) return
  for (const { photoId } of photoFiles(doc)) {
    try {
      const jpeg = await photos.load(fromId, photoId)
      if (jpeg) await photos.save(doc.id, photoId, jpeg)
    } catch {
      // همان عکس در نسخهٔ جدا «نیست» نشان داده می‌شود؛ اصلش سر جایش است
    }
  }
}

const UNSAVED = 'این دفتر هنوز ذخیره نشده؛ دفتر عوض نشد. کمی بعد دوباره بزنید.'

export function useNotebooks(store: BaleDayStore, today: () => string = iranTodayIso) {
  const phase = shallowRef<Phase>('loading')
  const failure = shallowRef('')
  const session = shallowRef<BaleDaySession | null>(null)
  /** چرا آخرین ذخیره نشد؛ نشست فقط می‌گوید «نشد» */
  const saveProblem = shallowRef('')
  /** با هر باز شدن دفتر عوض می‌شود، حتی اگر شناسهٔ دفتر همان باشد (بازیابی پشتیبان) */
  const openCount = shallowRef(0)
  const stored = shallowRef<DocSummary[]>([])

  /** فهرست با حالت زندهٔ دفتر باز؛ خلاصهٔ انبار همیشه یک ذخیره عقب است. */
  const list = computed<DocSummary[]>(() => {
    const live = session.value ? summaryOf(session.value.doc.value) : null
    return live ? [live, ...stored.value.filter((d) => d.id !== live.id)] : stored.value
  })

  /** تغییرهایی که دفعهٔ پیش به انبار نرسیده بود و حالا برگشت */
  const recovered = shallowRef('')

  /** نسخه‌های این دفتر که همین پنجره در انبار دیده یا فرستاده */
  let known: string[] = []
  /** آخرین ذخیره پذیرفته نشد */
  let refused = false
  let stopJournal = () => {}

  const watched: Pick<BaleDayStore, 'save'> = {
    async save(doc) {
      // پیش از فرستادن یادداشت شود: شاید انبار بنویسد و برنامه پیش از شنیدن جواب بسته شود
      known = [...known, doc.updatedAt]
      writePending(session.value?.doc.value.id === doc.id ? session.value.doc.value : doc, known, refused)
      try {
        await store.save(doc)
        saveProblem.value = ''
        known = [doc.updatedAt]
        refused = false
        const latest = session.value?.doc.value
        if (latest && latest.id === doc.id && latest !== doc) writePending(latest, known)
        else clearPending(doc.id)
      } catch (error) {
        saveProblem.value = reasonOf(error)
        refused = true
        writePending(session.value?.doc.value.id === doc.id ? session.value.doc.value : doc, known, refused)
        throw error
      }
    },
  }

  /** دلیل آخرین خواندن ناموفق */
  let readProblem = ''

  async function refresh(): Promise<boolean> {
    try {
      stored.value = await store.list()
      return true
    } catch (error) {
      readProblem = reasonOf(error)
      return false
    }
  }

  /** دفترهایی که هستند ولی خوانده نشدند؛ تا هستند هیچ دفتری خودبه‌خود جایشان باز نمی‌شود */
  const hidden = () => store.unreadable?.().length ?? 0

  function adopt(doc: BaleDoc, seen: string[] = [doc.updatedAt]) {
    stopJournal()
    session.value?.dispose()
    saveProblem.value = ''
    known = seen
    refused = false
    const opened = openSession(watched, doc)
    session.value = opened
    // هم‌زمان با هر تغییر، پیش از نوبت انبار
    stopJournal = watch(opened.doc, (next) => writePending(next, known, refused), { flush: 'sync' })
    openCount.value++
    phase.value = 'ready'
  }

  function startFresh() {
    adopt(newDoc(today()), [])
    // همین حالا نوشته شود تا اگر جای ذخیره خراب است پیش از اولین فرش معلوم شود
    session.value!.replace({ ...session.value!.doc.value })
  }

  async function read(id: string): Promise<BaleDoc | null> {
    readProblem = ''
    try {
      return await store.load(id)
    } catch (error) {
      readProblem = reasonOf(error)
      return null
    }
  }

  /**
   * یادداشت‌های «هنوز ذخیره نشده» را به انبار می‌رساند. اگر باز هم ننوشت، همان برگردانده می‌شود تا باز شود و نشست
   * دنبالش برود.
   *
   * یادداشت خودش ممکن است کهنه باشد: مرورگر نوشته‌های این حافظه را چند ثانیه دیرتر روی دیسک می‌برد، پس اگر خود مرورگر
   * بیفتد انبار جلوتر است. آن یادداشت چیزی برای برگرداندن ندارد و دور ریخته می‌شود. دفتر جدا فقط وقتی ساخته می‌شود که
   * انبار واقعاً ننوشته بوده، نسخهٔ آن را کس دیگری جلو برده، و در یادداشت فرشی هست که در انبار نیست.
   */
  async function recover(): Promise<Pending | null> {
    let stuck: Pending | null = null
    let count = 0
    for (const note of readPendings()) {
      const { doc } = note
      let inStore: BaleDoc | null
      try {
        inStore = await store.load(doc.id)
      } catch {
        continue
      }
      const ours = !inStore || note.known.includes(inStore.updatedAt)
      if (inStore) {
        // نسخه‌ای که یادداشت آن را می‌شناسد از خودش قدیمی‌تر است، هر چه ساعت بگوید
        const behind = inStore.updatedAt > doc.updatedAt && !note.refused
        const nothingNew = serializeDoc(inStore) === serializeDoc(doc) || (!ours && (hasAllOf(inStore, doc) || behind))
        if (nothingNew) {
          clearPending(doc.id)
          continue
        }
      }
      try {
        if (ours) await store.save(doc)
        else {
          // شناسه از خود نسخه درمی‌آید: اگر وسط همین کار هم بسته شود، بار بعد دوباره ساخته نمی‌شود
          const id = `${doc.id.slice(0, 48)}-${Date.parse(doc.updatedAt).toString(36)}`
          if (!(await store.load(id))) {
            const copy = { ...doc, id, title: `${doc.title || 'دفتر'} (بازیابی‌شده)` }
            await store.save(copy)
            await copyPhotos(store, doc.id, copy)
          }
        }
        clearPending(doc.id)
        count++
      } catch {
        if (ours && (!stuck || stuck.doc.updatedAt < doc.updatedAt)) stuck = note
      }
    }
    if (count > 0) recovered.value = 'برنامه ناگهان بسته شده بود؛ آنچه ذخیره نشده بود برگشت.'
    return stuck
  }

  async function start(): Promise<void> {
    phase.value = 'loading'
    const stuck = await recover()
    if (stuck) {
      adopt(stuck.doc, stuck.known)
      session.value!.replace({ ...stuck.doc })
      await refresh()
      return
    }
    if (!(await refresh())) {
      failure.value = `فهرست دفترها خوانده نشد. چیزی پاک نشده است. ${readProblem}`.trim()
      phase.value = 'failed'
      return
    }
    if (hidden() > 0) {
      failure.value = `${hidden() > 1 ? `${fa(hidden())} دفتر هست` : 'دفتری هست'} که باز نشد. چیزی پاک نشده است؛ فرش‌ها را دوباره نزنید و اول «دوباره امتحان کن» را بزنید.`
      phase.value = 'failed'
      return
    }
    if (stored.value.length === 0) return startFresh()
    const doc = await read(stored.value[0].id)
    if (doc) return adopt(doc)
    failure.value = `آخرین دفتر باز نشد. چیزی پاک نشده است. ${readProblem}`.trim()
    phase.value = 'failed'
  }

  async function settle(): Promise<boolean> {
    try {
      await session.value?.flush()
      return true
    } catch {
      return false
    }
  }

  /** null یعنی شد؛ وگرنه پیام فارسی. */
  async function open(id: string): Promise<string | null> {
    if (session.value?.doc.value.id === id) return null
    if (!(await settle())) return UNSAVED
    const doc = await read(id)
    if (!doc) return `این دفتر باز نشد. چیزی پاک نشده است. ${readProblem}`.trim()
    adopt(doc)
    return null
  }

  async function create(): Promise<string | null> {
    if (!(await settle())) return UNSAVED
    startFresh()
    await refresh()
    return null
  }

  async function remove(id: string): Promise<string | null> {
    const isOpen = session.value?.doc.value.id === id
    // ذخیرهٔ عقب‌افتادهٔ دفتر باز نباید بعد از حذف دوباره زنده‌اش کند
    if (isOpen) await settle()
    try {
      await store.remove(id)
    } catch {
      return 'حذف نشد. دوباره بزنید.'
    }
    if (isOpen) {
      stopJournal()
      session.value?.dispose()
      session.value = null
    }
    forgetLocal(id)
    if (!(await refresh())) stored.value = stored.value.filter((d) => d.id !== id)
    if (isOpen) await start()
    return null
  }

  // ── پشتیبان ──
  async function importText(text: string): Promise<ImportStep> {
    const file = parseDoc(text)
    if (!file) return { kind: 'failed', message: 'این فایل پشتیبانِ دفتر عدل‌بندی نیست یا خراب است.' }
    // بی فهرست نمی‌دانیم این دفتر روی دستگاه هست یا نه؛ حدس زدن یعنی شاید رونویسی
    if (!(await refresh())) return { kind: 'failed', message: 'فهرست دفترها خوانده نشد؛ فایل باز نشد.' }
    if (hidden() > 0) return { kind: 'failed', message: 'دفتری روی این دستگاه هست که خوانده نشد؛ شاید همین باشد. فایل باز نشد تا چیزی رونویسی نشود.' }
    const mine = list.value.find((d) => d.id === file.id)
    if (!mine) return bringIn(file)
    const here = session.value?.doc.value.id === file.id ? session.value.doc.value : await read(file.id)
    if (!here || !sameContent(here, file)) return { kind: 'conflict', file, mine }
    const message = await open(file.id)
    return message ? { kind: 'failed', message } : { kind: 'done' }
  }

  async function bringIn(doc: BaleDoc): Promise<ImportStep> {
    if (!(await settle())) return { kind: 'failed', message: UNSAVED }
    try {
      await store.save(doc)
    } catch (error) {
      return { kind: 'failed', message: `فایل خوانده شد ولی ذخیره نشد. ${reasonOf(error)}`.trim() }
    }
    forgetLocal(doc.id)
    adopt(doc)
    await refresh()
    return { kind: 'done' }
  }

  /** همان شناسه روی دستگاه هست: نسخهٔ فایل جایش بنشیند، یا هر دو بمانند. */
  async function importOver(file: BaleDoc): Promise<ImportStep> {
    // انبار روی نسخه‌ای که این پنجره ندیده نمی‌نویسد؛ انتخاب همین حالا آگاهانه بوده، پس اول دیده شود
    if (!(await settle())) return { kind: 'failed', message: UNSAVED }
    await read(file.id)
    return bringIn(file)
  }
  async function importBeside(file: BaleDoc): Promise<ImportStep> {
    const copy = { ...file, id: newId(), title: `${file.title || 'دفتر'} (از فایل)`, updatedAt: new Date().toISOString() }
    await copyPhotos(store, file.id, copy)
    return bringIn(copy)
  }

  return { phase, failure, session, saveProblem, recovered, openCount, list, start, refresh, open, create, remove, importText, importOver, importBeside }
}

export type Notebooks = ReturnType<typeof useNotebooks>
