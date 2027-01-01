import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { uploadPhotos, usePhotoRun, type PhotoUpload } from './photoUpload'

vi.mock('@/lib/imageResize', () => ({
  thumbnailOf: async (image: Blob) => {
    if ((await image.text()).startsWith('broken')) throw new Error('decode')
    return { thumbnail: new Blob(['t']), width: 4, height: 3 }
  },
}))

/** گالری ساختگی با همان رفتار سامانه: بایت‌ها دست‌نخورده می‌مانند و نام فایل گم می‌شود. */
let galleries: Record<string, string[]>
let posts: number
/** پیش از جواب آپلود؛ `after` یعنی عکس نشسته ولی جواب نرسیده */
let disturb: (n: number) => Response | 'before' | 'after' | null

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const image = (rug: string, i: number) => ({ url: `/images/${rug}/${i}`, sizeBytes: new Blob([galleries[rug][i]]).size })

async function server(url: string, init: RequestInit): Promise<Response> {
  const file = /^\/images\/(\w+)\/(\d+)$/.exec(url)
  if (file) return new Response(galleries[file[1]][Number(file[2])])
  const rug = /^\/api\/rugs\/(\w+)\/images$/.exec(url)![1]
  const gallery = (galleries[rug] ??= [])
  if (init.method !== 'POST') return json(gallery.map((_, i) => image(rug, i)))

  expect((init.headers as Record<string, string>)['X-CSRF-TOKEN']).toBe('tok')
  const act = disturb(++posts)
  if (act === 'before') throw new TypeError('Failed to fetch')
  if (act instanceof Response) return act
  const form = init.body as FormData
  expect([form.get('width'), form.get('height')]).toEqual(['4', '3'])
  gallery.push(await (form.get('file') as File).text())
  if (act === 'after') throw new TypeError('Failed to fetch')
  return json(image(rug, gallery.length - 1))
}

const photo = (rugId: string, content: string | null): PhotoUpload => ({
  fileName: `${content}.jpg`, rugId, read: async () => (content === null ? null : new Blob([content])),
})

async function upload(photos: PhotoUpload[]): Promise<string[]> {
  const last: string[] = []
  await uploadPhotos(photos, async () => 'tok', (i, state) => { last[i] = state })
  return last
}

beforeEach(() => {
  galleries = {}
  posts = 0
  disturb = () => null
  vi.stubGlobal('fetch', server)
})
afterEach(() => vi.unstubAllGlobals())

describe('فرستادن عکس‌ها', () => {
  it('بار دوم هیچ عکسی دوباره نمی‌رود؛ عکس هم‌اندازه ولی متفاوت می‌رود', async () => {
    const photos = [photo('a', 'one'), photo('a', 'two'), photo('b', 'one')]
    expect(await upload(photos)).toEqual(['done', 'done', 'done'])
    expect(await upload([...photos, photo('a', 'six')])).toEqual(['already', 'already', 'already', 'done'])
    expect(galleries).toEqual({ a: ['one', 'two', 'six'], b: ['one'] })
  })

  it('جوابِ گم‌شده: عکس نشسته بود، پس «دوباره» تکراری نمی‌سازد؛ بقیه بی‌خود منتظر نمی‌مانند', async () => {
    disturb = (n) => (n === 1 ? 'after' : null)
    const run = usePhotoRun(async () => 'tok')
    await run.start([photo('a', 'one'), photo('b', 'two')])
    expect(run.failed.value.map((r) => r.message)).toEqual([expect.stringContaining('وصل نشد'), expect.stringContaining('وصل نشد')])
    expect(posts).toBe(1)
    await run.retry()
    expect([run.already.value, run.sent.value, run.failed.value.length]).toEqual([1, 1, 0])
    expect(galleries).toEqual({ a: ['one'], b: ['two'] })
  })

  it('خطای یک عکس (پر بودن گالری، فایل گم‌شده، عکس خراب) جلوی بقیه را نمی‌گیرد', async () => {
    disturb = (n) => (n === 1 ? json({ message: 'هر فرش حداکثر ۱۲ عکس می‌تواند داشته باشد.' }, 400) : null)
    const run = usePhotoRun(async () => 'tok')
    await run.start([photo('a', 'one'), photo('b', null), photo('b', 'broken'), photo('b', 'two')])
    expect(run.rows.value.map((r) => r.state)).toEqual(['failed', 'failed', 'failed', 'done'])
    expect(run.failed.value.map((r) => r.message)).toEqual(['هر فرش حداکثر ۱۲ عکس می‌تواند داشته باشد.', 'فایل این عکس پیدا نشد.', 'این فایل عکس سالمی نیست.'])
  })

  it('اگر نشود فهمید عکس هست یا نه، فرستاده نمی‌شود', async () => {
    galleries = { a: ['one'] }
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => (url.startsWith('/images/') ? new Response('', { status: 502 }) : server(url, init)))
    expect(await upload([photo('a', 'one')])).toEqual(['failed'])
    expect(galleries.a).toEqual(['one'])
  })

  it('بی‌ورود، همان اول می‌ایستد و پیام ورود می‌دهد', async () => {
    vi.stubGlobal('fetch', async () => json({ message: 'x' }, 401))
    const run = usePhotoRun(async () => 'tok')
    await run.start([photo('a', 'one'), photo('b', 'two')])
    expect(run.failed.value.map((r) => r.message)).toEqual(['اول دوباره وارد سامانه شوید.', 'اول دوباره وارد سامانه شوید.'])
  })
})
