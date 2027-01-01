/** خروجی اکسل؛ هم دکمهٔ «پایان کار» است و هم راه نجات وقتی ذخیره کار نمی‌کند. */
import { ref, shallowRef } from 'vue'
import type { BaleDaySession } from '../session'
import type { BaleDayStore } from '../store'
import { XLSX_MIME, buildWorkbook, exportFileName } from '../xlsx'
import { rememberExport } from './exportMark'

export function useExport(session: BaleDaySession, store: BaleDayStore) {
  const exporting = ref(false)
  const exported = shallowRef<{ ok: boolean; text: string } | null>(null)

  async function exportExcel() {
    exporting.value = true
    const snapshot = session.doc.value
    try {
      const path = await store.exportFile(exportFileName(snapshot), buildWorkbook(snapshot), XLSX_MIME)
      rememberExport(snapshot)
      session.replace({ ...session.doc.value, exportedAt: new Date().toISOString() })
      exported.value = { ok: true, text: path ? `فایل اینجاست: ${path}` : 'فایل در پوشهٔ دانلودها نشست.' }
    } catch {
      exported.value = { ok: false, text: 'فایل اکسل ساخته نشد. فرش‌ها سر جایشان‌اند؛ دوباره بزنید.' }
    } finally {
      exporting.value = false
    }
  }

  return { exporting, exported, exportExcel }
}
