/** اتصال IndexedDB با پیام فارسی؛ دفترها و عکس‌ها هر کدام دیتابیس خودشان را با همین باز می‌کنند. */

const BLOCKED = 'مرورگر اجازهٔ ذخیره روی این دستگاه را نمی‌دهد. پنجرهٔ «خصوصی» را ببندید و از پنجرهٔ معمولی باز کنید.'

export interface Connection {
  read<T>(store: string, query: (store: IDBObjectStore) => IDBRequest<T>): Promise<T>
  /**
   * کار `work` در یک تراکنش: یا همه‌اش روی دیسک می‌نشیند یا هیچ‌کدام. برای رد کردن، `refuse(خطا)` تراکنش را برمی‌گرداند و
   * همان خطا بیرون می‌آید؛ بقیهٔ شکست‌ها با پیام `failed`.
   */
  write(store: string, failed: string, work: (store: IDBObjectStore, refuse: (reason: unknown) => void) => void): Promise<void>
}

export function connect(name: string, create: (db: IDBDatabase) => void): Connection {
  let opening: Promise<IDBDatabase> | null = null

  function open(): Promise<IDBDatabase> {
    opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1)
      request.onupgradeneeded = () => create(request.result)
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        // مرورگر گاهی اتصال را خودش می‌بندد (خواب دستگاه، پاک کردن داده)؛ کار بعدی دوباره باز می‌کند
        const forget = () => { opening = null }
        db.onclose = forget
        db.onversionchange = () => { db.close(); forget() }
        resolve(db)
      }
    }).catch((error: unknown) => {
      opening = null
      throw new Error(BLOCKED, { cause: error })
    })
    return opening
  }

  return {
    async read(store, query) {
      const db = await open()
      return new Promise((resolve, reject) => {
        const request = query(db.transaction(store, 'readonly').objectStore(store))
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(new Error(BLOCKED, { cause: request.error }))
      })
    },
    async write(store, failed, work) {
      const db = await open()
      await new Promise<void>((resolve, reject) => {
        // strict: «ذخیره شد» یعنی روی دیسک، نه در حافظهٔ سیستم که با خاموش شدن سرفیس می‌پرد
        const tx = db.transaction(store, 'readwrite', { durability: 'strict' })
        let refused: unknown
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(refused ?? new Error(failed, { cause: tx.error }))
        work(tx.objectStore(store), (reason) => {
          refused = reason
          tx.abort()
        })
      })
    },
  }
}
