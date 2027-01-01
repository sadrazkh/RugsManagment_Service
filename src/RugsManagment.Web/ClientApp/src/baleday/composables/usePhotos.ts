/**
 * عکس گرفتن و برداشتن برای یک فرش یا کل عدل. اصل: عکس اختیاری است و هیچ خطایش به ثبت فرش، ذخیرهٔ دفتر یا خروجی اکسل
 * نمی‌رسد؛ پس اینجا چیزی throw نمی‌شود و نتیجهٔ `add` یک پیام فارسی یا null است.
 */
import { getCurrentScope, onScopeDispose, ref, shallowReactive } from 'vue'
import { newId } from '@/lib/ids'
import { attachPhoto, detachPhoto, findRow, MAX_PHOTOS, photosOf, type BaleDoc, type PhotoTarget } from '../model'
import type { BaleDaySession } from '../session'
import type { PhotoStore } from '../store'
import { fa, faSerial } from './fa'
import { PhotoError, shrinkImage } from './shrinkImage'

/** بیشتر از این عکس هم‌زمان در حافظه نمی‌ماند؛ یک صفحه هم نباید بیشتر از این نشان بدهد. */
export const MAX_URLS = 24

export interface PhotoView {
  /** `missing` یعنی فایلش نیست یا خوانده نشد: جای خالی نشان داده می‌شود. */
  state: 'loading' | 'ready' | 'missing'
  url: string
}

const LOADING: PhotoView = { state: 'loading', url: '' }
const MISSING: PhotoView = { state: 'missing', url: '' }

export const FULL = `برای هر فرش یا عدل ${fa(MAX_PHOTOS)} عکس جا هست و پر شده.`

const CHANGED = 'دفتر عوض شد؛ عکس ضمیمه نشد.'

/** «۳۹۱۱» یا «عدل ۳»؛ null یعنی دیگر در دفتر نیست. */
function nameOf(doc: BaleDoc, target: PhotoTarget): string | null {
  if (target.kind === 'row') {
    const serial = findRow(doc, target.id)?.row.serial
    return serial === undefined ? null : faSerial(serial)
  }
  const bale = doc.bales.find((b) => b.id === target.id)
  return bale ? `عدل ${fa(bale.number)}` : null
}

/** فقط پیام فارسی (از خودمان یا انبار) به کاربر می‌رسد، نه خطای انگلیسی مرورگر. */
function reasonOf(error: unknown): string {
  return error instanceof Error && /[\u0600-\u06ff]/.test(error.message) ? error.message : ''
}

export function usePhotos(session: BaleDaySession, photos: PhotoStore) {
  /** چند عکس هنوز در راه است */
  const saving = ref(0)
  let closed = false
  let queue: Promise<unknown> = Promise.resolve()

  // ── افزودن و برداشتن ──

  async function saveAndAttach(docId: string, target: PhotoTarget, source: Blob): Promise<string | null> {
    try {
      if (closed) return CHANGED
      if (photosOf(session.doc.value, target).length >= MAX_PHOTOS) return FULL
      const jpeg = await shrinkImage(source)
      const photoId = newId()
      await photos.save(docId, photoId, jpeg)

      // از اینجا تا commit هیچ انتظاری نیست: شاید وسط ذخیرهٔ عکس فرش ثبت شده باشد و باید روی همان سند تازه بنشیند.
      // دفتری که بسته شده هم نباید با سند کهنه‌اش دوباره نوشته شود.
      const doc = session.doc.value
      if (closed || doc.id !== docId) return CHANGED
      const name = nameOf(doc, target)
      if (name === null) return target.kind === 'row' ? 'این فرش دیگر در دفتر نیست؛ عکس ضمیمه نشد.' : 'این عدل دیگر در دفتر نیست؛ عکس ضمیمه نشد.'
      const next = attachPhoto(doc, target, photoId)
      if (next === doc) return FULL
      session.commit(next, `عکس ${name}`)
      return null
    } catch (error) {
      if (error instanceof PhotoError) return error.message
      return `عکس ذخیره نشد. ${reasonOf(error) || 'دوباره امتحان کنید.'}`
    }
  }

  /** null یعنی شد؛ وگرنه پیام فارسی. عکس‌ها یکی‌یکی می‌روند تا ترتیبشان بماند و حافظه پر نشود. */
  async function add(target: PhotoTarget, source: Blob): Promise<string | null> {
    const docId = session.doc.value.id
    saving.value++
    const turn = queue.then(() => saveAndAttach(docId, target, source))
    queue = turn
    try {
      return await turn
    } finally {
      saving.value--
    }
  }

  /** فقط از دفتر برمی‌دارد؛ فایل می‌ماند تا «برگردان» چیزی برای برگرداندن داشته باشد. */
  function remove(target: PhotoTarget, photoId: string): void {
    const doc = session.doc.value
    session.commit(detachPhoto(doc, target, photoId), `برداشتن عکس ${nameOf(doc, target) ?? ''}`.trim())
  }

  // ── نشان دادن ──

  const views = shallowReactive(new Map<string, PhotoView>())
  const loading = new Set<string>()
  /** کهنه‌ترین استفاده اول؛ جدا از `views` تا خواندن در قالب، خودش صفحه را دوباره نکشد */
  const used = new Set<string>()

  function touch(photoId: string) {
    used.delete(photoId)
    used.add(photoId)
  }

  function forget(photoId: string) {
    const view = views.get(photoId)
    if (view?.url) URL.revokeObjectURL(view.url)
    views.delete(photoId)
    used.delete(photoId)
  }

  async function load(photoId: string) {
    loading.add(photoId)
    let blob: Blob | null = null
    try {
      blob = await photos.load(session.doc.value.id, photoId)
    } catch {
      // مثل نبودنِ فایل: جای خالی
    }
    loading.delete(photoId)
    if (closed) return
    views.set(photoId, blob ? { state: 'ready', url: URL.createObjectURL(blob) } : MISSING)
    touch(photoId)
    while (used.size > MAX_URLS) forget(used.values().next().value!)
  }

  /** در قالب صدا زده می‌شود؛ بار اول `loading` است و خودش تازه می‌شود. */
  function url(photoId: string): PhotoView {
    const view = views.get(photoId)
    if (view) touch(photoId)
    else if (!closed && !loading.has(photoId)) void load(photoId)
    return view ?? LOADING
  }

  function dispose() {
    closed = true
    for (const photoId of [...views.keys()]) forget(photoId)
  }
  if (getCurrentScope()) onScopeDispose(dispose)

  return { saving, add, remove, url, dispose }
}
