/**
 * zip بی فشرده‌سازی، برای فایل اکسل و بستهٔ عکس‌ها. اکسل چند کیلوبایت است و JPEG خودش فشرده؛ فشردن دوباره فقط کند می‌کرد.
 *
 * هیچ زمانی در بسته نیست: سامانه فایل تکراری را از یکسانی بایت‌ها می‌شناسد.
 */
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** ۱۹۸۰/۱/۱، اولین تاریخی که zip می‌تواند بنویسد. */
const DOS_DATE = 0x0021
/** «نام‌ها UTF-8 اند»؛ بی آن ویندوز نام فارسی را به‌هم‌ریخته نشان می‌دهد. */
const UTF8_NAMES = 0x0800

/**
 * سربرگ‌های بسته، جدا از محتوا: صدازننده محتوای هر فایل را خودش پشت سربرگش می‌گذارد. پس صدها عکس لازم نیست یک‌جا به حافظه
 * بیایند؛ در `Blob` نهایی فقط ارجاع به فایل‌های روی دیسک می‌نشیند.
 */
export class ZipHeaders {
  private readonly central: Uint8Array[] = []
  private offset = 0

  entry(path: string, size: number, crc: number): Uint8Array {
    const name = new TextEncoder().encode(path)
    const flags = name.length === path.length ? 0 : UTF8_NAMES
    // نسخه، پرچم، روش (۰ = بی‌فشرده)، ساعت، تاریخ، CRC، اندازهٔ فشرده، اندازهٔ اصلی، طول نام، طول extra
    const common = [u16(20), u16(flags), u16(0), u16(0), u16(DOS_DATE), u32(crc), u32(size), u32(size), u16(name.length), u16(0)]
    const local = concat([u32(0x04034b50), ...common, name])
    this.central.push(concat([u32(0x02014b50), u16(20), ...common, u16(0), u16(0), u16(0), u32(0), u32(this.offset), name]))
    this.offset += local.length + size
    return local
  }

  end(): Uint8Array {
    const directory = concat(this.central)
    const count = u16(this.central.length)
    return concat([directory, u32(0x06054b50), u16(0), u16(0), count, count, u32(directory.length), u32(this.offset), u16(0)])
  }
}

export function zip(files: readonly (readonly [path: string, data: Uint8Array])[]): Uint8Array {
  const headers = new ZipHeaders()
  const parts = files.flatMap(([path, data]) => [headers.entry(path, data.length, crc32(data)), data])
  return concat([...parts, headers.end()])
}

const u16 = (n: number) => Uint8Array.of(n & 0xff, (n >>> 8) & 0xff)
const u32 = (n: number) => Uint8Array.of(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff)

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
