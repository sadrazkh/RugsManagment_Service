/**
 * فرستادن عکس‌ها به گالری فرش، یکی‌یکی؛ هم از صفحهٔ محموله و هم بعد از ارسال مستقیم دفتر.
 *
 * تکراری نشدن: سامانه نام فایل اصلی را نگه نمی‌دارد، ولی بایت‌های عکس را دست‌نخورده نگه می‌دارد. پس عکس هم دست‌نخورده
 * فرستاده می‌شود (فقط بندانگشتی این‌جا ساخته می‌شود) و پیش از هر آپلود، عکسِ هم‌اندازهٔ همان فرش خوانده و بایت‌به‌بایت مقایسه
 * می‌شود. این سنجش از خودِ گالری است، نه یادداشت این دستگاه؛ اجرای دوباره، قطع شدن وسط کار یا گوشی دیگر فرقی نمی‌کند.
 */
import { computed, ref } from 'vue'
import { thumbnailOf } from '@/lib/imageResize'
import { request, RequestFailure } from './http'

export interface PhotoUpload {
  fileName: string
  rugId: string
  /** null یعنی فایلش نیست */
  read(): Promise<Blob | null>
}

export type UploadState = 'waiting' | 'sending' | 'done' | 'already' | 'failed'

interface RugImage {
  url: string
  sizeBytes: number
}

const TEXT = {
  offline: 'به سامانه وصل نشد. وصل که شد «دوباره» را بزنید؛ عکس رسیده دو بار نمی‌رود.',
  signedOut: 'اول دوباره وارد سامانه شوید.',
  forbidden: 'این حساب اجازهٔ افزودن عکس ندارد.',
  server: 'سامانه این عکس را نگرفت؛ دوباره بزنید.',
  missing: 'فایل این عکس پیدا نشد.',
  broken: 'این فایل عکس سالمی نیست.',
} as const

/** پیام یک شکست، و اینکه بقیهٔ عکس‌ها هم به همان می‌خورند یا نه. */
function explain(error: unknown): { message: string; stop: boolean } {
  if (!(error instanceof RequestFailure)) return { message: error instanceof Error ? error.message : TEXT.server, stop: false }
  if (error.status === 0) return { message: TEXT.offline, stop: true }
  if (error.status === 401) return { message: TEXT.signedOut, stop: true }
  if (error.status === 403) return { message: TEXT.forbidden, stop: true }
  return { message: error.status < 500 && error.said ? error.said : TEXT.server, stop: false }
}

async function isSame(image: RugImage, bytes: Uint8Array): Promise<boolean> {
  if (image.sizeBytes !== bytes.length) return false
  let stored: Uint8Array
  try {
    const response = await fetch(image.url, { credentials: 'same-origin', signal: AbortSignal.timeout(60_000) })
    // رکوردی که فایلش گم شده، عکس را ندارد
    if (response.status === 404) return false
    if (!response.ok) throw new RequestFailure(response.status)
    stored = new Uint8Array(await response.arrayBuffer())
  } catch (error) {
    // ندانستن «هست یا نیست» یعنی نفرستادن؛ وگرنه شاید دو بار برود
    throw error instanceof RequestFailure ? error : new RequestFailure(0)
  }
  return stored.length === bytes.length && stored.every((b, i) => b === bytes[i])
}

/** همه را به ترتیب می‌فرستد و هیچ‌وقت throw نمی‌کند؛ نتیجهٔ هر عکس با `report` می‌آید. */
export async function uploadPhotos(
  photos: readonly PhotoUpload[],
  getToken: () => Promise<string>,
  report: (index: number, state: UploadState, message: string) => void,
): Promise<void> {
  const galleries = new Map<string, RugImage[]>()
  let token: string | null = null
  let stopped: string | null = null

  for (const [index, photo] of photos.entries()) {
    if (stopped !== null) {
      report(index, 'failed', stopped)
      continue
    }
    report(index, 'sending', '')
    try {
      const jpeg = await photo.read().catch(() => null)
      if (!jpeg) throw new Error(TEXT.missing)
      token ??= await getToken()
      const url = `/api/rugs/${photo.rugId}/images`
      const gallery = galleries.get(photo.rugId) ?? await request<RugImage[]>(url)
      galleries.set(photo.rugId, gallery)

      if (await hasPhoto(gallery, jpeg)) {
        report(index, 'already', '')
        continue
      }
      const { thumbnail, width, height } = await thumbnailOf(jpeg).catch(() => { throw new Error(TEXT.broken) })
      const form = new FormData()
      form.append('file', jpeg, 'photo.jpg')
      form.append('thumbnail', thumbnail, 'thumb')
      form.append('width', String(width))
      form.append('height', String(height))
      gallery.push(await request<RugImage>(url, token, form))
      report(index, 'done', '')
    } catch (error) {
      // شاید عکس نشسته و فقط جوابش نرسیده؛ بار بعد گالری از نو خوانده می‌شود
      galleries.delete(photo.rugId)
      const { message, stop } = explain(error)
      if (stop) stopped = message
      report(index, 'failed', message)
    }
  }
}

async function hasPhoto(gallery: readonly RugImage[], jpeg: Blob): Promise<boolean> {
  if (!gallery.some((image) => image.sizeBytes === jpeg.size)) return false
  const bytes = new Uint8Array(await jpeg.arrayBuffer())
  for (const image of gallery) if (await isSame(image, bytes)) return true
  return false
}

export interface UploadRow extends PhotoUpload {
  state: UploadState
  message: string
}

/** یک نوبت فرستادن برای نشان دادن روی صفحه: پیشرفت، شمارش و «دوباره» فقط برای آن‌هایی که نرفتند. */
export function usePhotoRun(getToken: () => Promise<string>) {
  const rows = ref<UploadRow[]>([])
  const running = ref(false)
  const count = (...states: UploadState[]) => rows.value.filter((r) => states.includes(r.state)).length

  async function run(todo: UploadRow[]) {
    if (running.value || todo.length === 0) return
    running.value = true
    for (const row of todo) Object.assign(row, { state: 'waiting', message: '' })
    try {
      await uploadPhotos(todo, getToken, (i, state, message) => Object.assign(todo[i], { state, message }))
    } finally {
      running.value = false
    }
  }

  return {
    rows,
    running,
    sent: computed(() => count('done')),
    already: computed(() => count('already')),
    finished: computed(() => count('done', 'already', 'failed')),
    failed: computed(() => rows.value.filter((r) => r.state === 'failed')),
    start(photos: readonly PhotoUpload[]) {
      rows.value = photos.map((p) => ({ ...p, state: 'waiting', message: '' }))
      return run(rows.value)
    },
    retry: () => run(rows.value.filter((r) => r.state === 'failed')),
  }
}
