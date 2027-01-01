/**
 * قرارداد جای ذخیرهٔ دفتر. دو پیاده‌سازی دارد: مرورگر (`storage/browser.ts`، IndexedDB) و برنامهٔ ویندوز
 * (`storage/desktop.ts`، فایل روی دیسک از راه پل WebView2). صفحه هیچ‌وقت نمی‌داند کدام است.
 *
 * `save` فقط وقتی برمی‌گردد که داده واقعاً نشسته باشد؛ «ذخیره شد» روی صفحه از همین می‌آید.
 */
import type { BaleDoc } from './model'

export interface DocSummary {
  id: string
  title: string
  date: string
  updatedAt: string
  bales: number
  pieces: number
}

export interface BaleDayStore {
  readonly kind: 'browser' | 'desktop'
  /** تازه‌ترین اول. */
  list(): Promise<DocSummary[]>
  /**
   * شناسهٔ دفترهایی که آخرین `list` دید ولی نتوانست بخواند (قفل، خراب، نسخهٔ دیگر برنامه). اگر خالی نباشد، فهرست کامل
   * نیست: صفحه نباید دفتر خالی باز کند یا روی دفتری بنویسد، چون کاربر گمان می‌کند کارش پاک شده و دوباره می‌زند.
   */
  unreadable?(): readonly string[]
  load(id: string): Promise<BaleDoc | null>
  save(doc: BaleDoc): Promise<void>
  /** از فهرست برمی‌دارد؛ نسخهٔ دیسک به پوشهٔ حذف‌شده‌ها می‌برد، نه نابودی. */
  remove(id: string): Promise<void>
  /**
   * فایل خروجی را به دست کاربر می‌دهد. برنامهٔ ویندوز مسیر فایل را برمی‌گرداند («روی دسکتاپ، …»)؛ مرورگر null (دانلود).
   */
  exportFile(fileName: string, bytes: Uint8Array, mime: string): Promise<string | null>
  /** نبودنش یعنی اینجا عکس نداریم؛ صفحه دکمهٔ عکس را نشان نمی‌دهد و بقیهٔ کار همان است. */
  readonly photos?: PhotoStore
}

/**
 * عکس‌ها، جدا از دفتر. هیچ کار این بخش نباید ذخیرهٔ دفتر را منتظر بگذارد یا خراب کند: صف و قفل خودش را دارد و خطایش فقط
 * خطای همان عکس است.
 */
export interface PhotoStore {
  /** وقتی برمی‌گردد عکس واقعاً نشسته است؛ شناسه بعد از آن در دفتر می‌رود. JPEG کوچک‌شده می‌گیرد. */
  save(docId: string, photoId: string, jpeg: Blob): Promise<void>
  /** null یعنی فایلش نیست (صفحه جای خالی نشان می‌دهد). */
  load(docId: string, photoId: string): Promise<Blob | null>
  /**
   * همهٔ عکس‌ها با نام خوانا. برنامهٔ ویندوز پوشه‌ای کنار خروجی اکسل می‌سازد و مسیرش را برمی‌گرداند؛ مرورگر یک zip دانلود
   * می‌کند و `path` آن null است. عکسی که فایلش نیست در `missing` شمرده می‌شود و بقیه را متوقف نمی‌کند.
   */
  exportAll(docId: string, name: string, files: readonly { photoId: string; fileName: string }[]): Promise<{ path: string | null; missing: number }>
}
