/**
 * عکس‌ها در دیتابیس جدای خودشان («baleday-photos»)، نه کنار دفترها: پر شدن جا، خرابی یا تغییر ساختارش فقط عکس را از کار
 * می‌اندازد و ذخیرهٔ دفتر حتی خبردار نمی‌شود.
 *
 * کلید هر عکس شناسهٔ خودش است (یکتا در همه‌جا)، نه «دفتر + عکس»: «هر دو بماند» و بازیابی، رونوشتی با شناسهٔ دفتر تازه
 * می‌سازند که به همان عکس‌ها اشاره می‌کند و باید پیدایشان کند.
 */
import type { PhotoStore } from '../store'
import { crc32, ZipHeaders } from '../zip'
import { connect } from './idb'

export interface PhotoRecord {
  photoId: string
  docId: string
  jpeg: Blob
}

/** درز آزمون. */
export interface PhotoTable {
  get(photoId: string): Promise<PhotoRecord | undefined>
  put(record: PhotoRecord): Promise<void>
  idsOf(docId: string): Promise<string[]>
  delete(photoIds: readonly string[]): Promise<void>
}

export interface BrowserPhotos extends PhotoStore {
  /** عکس‌های دفتر حذف‌شده، جز آن‌هایی که `stillUsed` در دفتر دیگری می‌بیند. */
  forget(docId: string, photoIds: readonly string[], stillUsed: (photoId: string) => boolean): Promise<void>
}

const FULL = 'جای خالی روی دستگاه کم است.'

export function createBrowserPhotos(table: PhotoTable = photoTable(), download = downloadBlob): BrowserPhotos {
  return {
    async save(docId, photoId, jpeg) {
      if (jpeg.size === 0) throw new Error('این عکس خالی است.')
      await table.put({ photoId, docId, jpeg })
    },

    async load(_docId, photoId) {
      return (await table.get(photoId))?.jpeg ?? null
    },

    async exportAll(_docId, name, files) {
      const zip = new ZipHeaders()
      const parts: BlobPart[] = []
      let missing = 0
      for (const { photoId, fileName } of files) {
        try {
          const jpeg = (await table.get(photoId))?.jpeg
          if (!jpeg) throw new Error(photoId)
          // هر بار فقط یک عکس در حافظه است: برای CRC خوانده می‌شود و خودِ بسته به فایل روی دیسک اشاره می‌کند
          const crc = crc32(new Uint8Array(await jpeg.arrayBuffer()))
          parts.push(zip.entry(fileName, jpeg.size, crc) as Uint8Array<ArrayBuffer>, jpeg)
        } catch {
          missing++
        }
      }
      if (parts.length > 0) {
        parts.push(zip.end() as Uint8Array<ArrayBuffer>)
        download(`${name}.zip`, new Blob(parts, { type: 'application/zip' }))
      }
      return { path: null, missing }
    },

    async forget(docId, photoIds, stillUsed) {
      const ids = new Set([...(await table.idsOf(docId)), ...photoIds])
      const unused = [...ids].filter((id) => !stillUsed(id))
      if (unused.length > 0) await table.delete(unused)
    },
  }
}

export function downloadBlob(fileName: string, blob: Blob): void {
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = fileName
  link.rel = 'noopener'
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  // پیش از پایان دانلود آزاد نشود
  setTimeout(() => URL.revokeObjectURL(href), 60_000)
}

const STORE = 'photos'
const BY_DOC = 'docId'

function photoTable(): PhotoTable {
  const db = connect('baleday-photos', (d) => {
    d.createObjectStore(STORE, { keyPath: 'photoId' }).createIndex(BY_DOC, 'docId')
  })
  return {
    get: (photoId) => db.read(STORE, (s) => s.get(photoId) as IDBRequest<PhotoRecord | undefined>),
    put: (record) => db.write(STORE, FULL, (s) => { s.put(record) }),
    idsOf: (docId) => db.read(STORE, (s) => s.index(BY_DOC).getAllKeys(docId) as IDBRequest<string[]>),
    delete: (photoIds) => db.write(STORE, FULL, (s) => { for (const id of photoIds) s.delete(id) }),
  }
}
