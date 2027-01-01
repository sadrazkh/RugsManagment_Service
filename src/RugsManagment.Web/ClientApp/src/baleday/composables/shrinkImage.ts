/**
 * عکس دوربین یا فایل → JPEG کوچک برای نگه‌داری کنار دفتر. عکس خام گوشی ۵ تا ۱۵ مگابایت است؛ صد تای آن هم ذخیره را کند
 * می‌کند و هم پشتیبان را سنگین، و برای شناختن فرش ۱۶۰۰ نقطه بس است.
 */

export const MAX_SIDE = 1600
export const MAX_SOURCE_BYTES = 40 * 1024 * 1024
const QUALITY = 0.8

/** پیامش فارسی است و همان‌طور به کاربر نشان داده می‌شود. */
export class PhotoError extends Error {}

/** اندازهٔ تازه با همان نسبت؛ عکس کوچک بزرگ نمی‌شود. */
export function fitWithin(width: number, height: number, max = MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** تصویر (عکس بازشده یا یک قاب دوربین) را با اندازهٔ داده‌شده JPEG می‌کند. */
export async function toJpeg(image: CanvasImageSource, width: number, height: number, quality = QUALITY): Promise<Blob> {
  const canvas = document.createElement('canvas')
  try {
    canvas.width = width
    canvas.height = height
    const paint = canvas.getContext('2d')
    if (!paint) throw new PhotoError('حافظهٔ دستگاه برای این عکس کم است.')
    // JPEG شفافیت ندارد؛ بی این، زمینهٔ PNG شفاف سیاه می‌شد
    paint.fillStyle = '#fff'
    paint.fillRect(0, 0, width, height)
    paint.imageSmoothingQuality = 'high'
    paint.drawImage(image, 0, 0, width, height)
    const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (!jpeg) throw new PhotoError('حافظهٔ دستگاه برای این عکس کم است.')
    return jpeg
  } finally {
    // حافظهٔ canvas همین حالا آزاد شود، نه هر وقت مرورگر سراغش رفت
    canvas.width = 0
    canvas.height = 0
  }
}

export async function shrinkImage(source: Blob): Promise<Blob> {
  if (source.size === 0) throw new PhotoError('این فایل خالی است.')
  // نوع خالی یعنی ویندوز پسوند را نمی‌شناسد؛ باز کردنش معلوم می‌کند عکس هست یا نه
  if (source.type && !source.type.startsWith('image/')) throw new PhotoError('این فایل عکس نیست.')
  if (source.size > MAX_SOURCE_BYTES) throw new PhotoError('این عکس خیلی سنگین است.')

  let bitmap: ImageBitmap
  try {
    // عکس گوشی اغلب خوابیده ذخیره شده و جهت درستش فقط در EXIF است
    bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' })
  } catch {
    throw new PhotoError('این عکس باز نشد؛ شاید خراب است یا نوعش ناآشناست.')
  }
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height)
    return await toJpeg(bitmap, width, height)
  } finally {
    bitmap.close()
  }
}
