import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

/**
 * «دفتر عدل‌بندی»: برنامهٔ کوچک و مستقلی که بی سرور و بی اینترنت کار می‌کند. خروجی در wwwroot/baleday می‌نشیند؛ همان پوشه
 * هم از سایت باز می‌شود (/baleday/index.html) و هم داخل برنامهٔ ویندوز (src/BaleDay.Desktop) بسته‌بندی می‌شود، پس همهٔ
 * نشانی‌ها نسبی‌اند.
 */
const dir = (path: string) => fileURLToPath(new URL(path, import.meta.url))

/**
 * نصب‌پذیری و کار بی‌اینترنت: پیوند manifest را به صفحه می‌گذارد و بعد از ساخت، فهرست فایل‌ها و اثر محتوایشان را در
 * sw.js می‌نویسد. با همین، هر انتشار تازه sw.js تازه دارد و هیچ شماره‌ای دستی بالا نمی‌رود.
 */
function offlineShell(outDir: string): Plugin {
  return {
    name: 'baleday-offline-shell',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: () => [
        { tag: 'link', attrs: { rel: 'manifest', href: './manifest.webmanifest' }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'icon', type: 'image/png', href: './icons/icon-192.png' }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: './icons/icon-180.png' }, injectTo: 'head' },
      ],
    },
    writeBundle() {
      const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name !== 'sw.js')
        .map((entry) => `${entry.parentPath}/${entry.name}`.replace(/\\/g, '/').slice(outDir.replace(/\\/g, '/').length + 1))
        .sort()
      const hash = createHash('sha256')
      for (const file of files) hash.update(file).update(readFileSync(`${outDir}/${file}`))

      const path = `${outDir}/sw.js`
      const source = readFileSync(path, 'utf8')
      const built = source
        .replace('__BALEDAY_VERSION__', hash.digest('hex').slice(0, 12))
        .replace("['__BALEDAY_FILES__']", JSON.stringify(files))
      if (built.includes('__BALEDAY_')) throw new Error('جای نسخه یا فهرست فایل‌ها در sw.js پیدا نشد.')
      writeFileSync(path, built)
    },
  }
}

const outDir = dir('../wwwroot/baleday')

export default defineConfig({
  root: dir('./src/baleday'),
  publicDir: dir('./src/baleday/public'),
  base: './',
  plugins: [vue(), tailwindcss(), offlineShell(outDir)],
  resolve: { alias: { '@': dir('./src') } },
  build: { outDir, emptyOutDir: true },
  // فونت و آیکون از wwwroot خودِ سایت برداشته می‌شوند تا دو نسخه نگه نداریم
  server: { port: 5175, strictPort: true, fs: { allow: [dir('.'), dir('../wwwroot')] } },
})
