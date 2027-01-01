/** صفحه‌کلید واقعی (Type Cover، بارکدخوان) → کارِ صفحهٔ ورود. */
import { normalizeDigits } from '@/lib/money'

export type KeyIntent = { do: 'undo' | 'redo' | 'next' | 'backspace' | 'clear' | 'cancel' } | { do: 'type'; text: string }

type KeyLike = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'repeat'>

export function keyIntent(e: KeyLike): KeyIntent | null {
  if (e.ctrlKey || e.metaKey) {
    if (e.altKey) return null
    // با چیدمان فارسی، `key` کلید Z «ظ» است؛ جای فیزیکی کلید (code) ملاک است
    if (e.code === 'KeyZ') return { do: e.shiftKey ? 'redo' : 'undo' }
    return e.code === 'KeyY' ? { do: 'redo' } : null
  }
  if (e.altKey) return null
  switch (e.key) {
    case 'Enter':
      // نگه داشتن Enter نباید پشت سر هم ثبت کند
      return e.repeat ? null : { do: 'next' }
    case 'Backspace':
      return { do: 'backspace' }
    case 'Delete':
      return { do: 'clear' }
    case 'Escape':
      return { do: 'cancel' }
  }
  return [...e.key].length === 1 ? { do: 'type', text: normalizeDigits(e.key) } : null
}
