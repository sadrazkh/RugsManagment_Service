import '@/styles/app.css'
import './style.css'
import { createApp } from 'vue'
import App from './App.vue'
import { createBrowserStore } from './storage/browser'
import { createDesktopStore, isDesktop } from './storage/desktop'

createApp(App, { store: isDesktop() ? createDesktopStore() : createBrowserStore() }).mount('#app')

// در برنامهٔ ویندوز فایل‌ها همین حالا روی دیسک‌اند؛ هنگام توسعه هم کش جلوی دیدن تغییرها را می‌گیرد
if (import.meta.env.PROD && !isDesktop() && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => undefined)
}
