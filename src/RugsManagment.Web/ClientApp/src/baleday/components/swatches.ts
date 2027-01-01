/** رنگ نمونهٔ کنار نام رنگ؛ داده است نه پوسته، پس توکن ندارد. رنگ ناشناخته نمونه نمی‌گیرد. */
const SWATCHES: Record<string, string> = {
  لاکی: '#9b1c2b',
  کرم: '#efe0bd',
  سفید: '#ffffff',
  'سرمه‌ای': '#1c2a55',
  'سرمه ای': '#1c2a55',
  آبی: '#3a78b5',
  سبز: '#4a7a3c',
  زرد: '#e6b93a',
  شتری: '#c19a6b',
  طوسی: '#a3a6a8',
  'قهوه‌ای': '#6f4426',
  'قهوه ای': '#6f4426',
  مسی: '#b5652f',
  خاکستری: '#75797c',
  الوان: 'conic-gradient(#9b1c2b, #e6b93a, #4a7a3c, #3a78b5, #9b1c2b)',
}

export const swatchOf = (name: string): string | null => SWATCHES[name] ?? null
