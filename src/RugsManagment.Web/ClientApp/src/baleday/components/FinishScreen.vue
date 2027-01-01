<script setup lang="ts">
/** پایان کار: جمع‌ها، یادآوری‌های نرم، فایل اکسل و ارسال مستقیم. یادآوری‌ها جلوی هیچ‌کدام را نمی‌گیرند. */
import { computed, onMounted, ref, shallowRef } from 'vue'
import BaseDialog from './BaseDialog.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import Icon from './Icon.vue'
import SaveBanner from './SaveBanner.vue'
import SendPhotos from '../SendPhotos.vue'
import { SPEC_LABELS, baleLoad, docTotals, totalsOf, type SpecField } from '../model'
import { checkSend, sendToSystem, type SendAvailability, type SendResult } from '../send'
import type { BaleDaySession } from '../session'
import type { BaleDayStore } from '../store'
import { heavyBales, missingSpecs } from '../composables/checks'
import { changedSinceExport } from '../composables/exportMark'
import { fa, faArea, faTarget } from '../composables/fa'
import { useExport } from '../composables/useExport'
import { LOAD_TEXT, LOAD_WORD } from './load'
import PhotoExport from './photos/PhotoExport.vue'
import { exportFileName } from '../xlsx'

const props = defineProps<{ session: BaleDaySession; store: BaleDayStore; saveProblem: string }>()
const emit = defineEmits<{ close: []; inspect: [baleId: string, rowIds: readonly string[]]; fill: [field: SpecField, rowIds: string[]] }>()
const { doc } = props.session

const totals = computed(() => docTotals(doc.value))
const bales = computed(() =>
  doc.value.bales
    .filter((b) => b.rows.length > 0)
    .map((b) => {
      const t = totalsOf(b.rows)
      return { id: b.id, number: b.number, ...t, load: baleLoad(t.area, doc.value.targetM2) }
    })
    .sort((a, b) => a.number - b.number),
)
const missing = computed(() => missingSpecs(doc.value))
const heavy = computed(() => heavyBales(doc.value))
const empty = computed(() => totals.value.rows === 0)

// ── اکسل ──
const { exporting, exported, exportExcel } = useExport(props.session, props.store)
const changed = computed(() => changedSinceExport(doc.value))

/** همان نام فایل اکسل، تا کنار هم پیدا شوند */
const photosName = computed(() => `عکس‌های ${exportFileName(doc.value).replace(/\.xlsx$/, '')}`)

// ── ارسال ──
const availability = ref<SendAvailability | 'checking'>('checking')
const sending = ref(false)
const confirmAgain = ref(false)
const result = shallowRef<SendResult | null>(null)
const SEND_NOTE: Partial<Record<SendAvailability | 'checking', string>> = {
  checking: 'ببینیم به سامانه وصل هستیم…',
  offline: 'الان به سامانه وصل نیستیم. اینترنت که وصل شد «دوباره ببین» را بزنید؛ یا فایل اکسل را بگیرید.',
  'signed-out': 'اول در همین مرورگر وارد سامانه شوید، بعد «دوباره ببین» را بزنید.',
  forbidden: 'این حساب اجازهٔ ثبت محموله ندارد. فایل اکسل را بگیرید و به مدیر کارگاه بدهید.',
}

async function check() {
  availability.value = 'checking'
  availability.value = await checkSend().catch((): SendAvailability => 'offline')
}
onMounted(check)

async function send() {
  confirmAgain.value = false
  sending.value = true
  result.value = null
  try {
    const sent = await sendToSystem(doc.value)
    result.value = sent
    if (sent.ok) props.session.replace({ ...doc.value, sentShipmentNumber: sent.shipmentNumber })
  } catch {
    result.value = { ok: false, message: 'فرستاده نشد. فرش‌ها سر جایشان‌اند؛ کمی بعد دوباره بزنید.', importUrl: null }
  } finally {
    sending.value = false
  }
}
const askSend = () => (doc.value.sentShipmentNumber === null ? void send() : (confirmAgain.value = true))

const card = 'rounded-2xl border-2 border-outline-variant bg-surface-container-lowest p-4'
const small = 'h-14 shrink-0 rounded-xl border-2 border-outline px-4 text-lg font-bold active:bg-secondary-container'
</script>

<template>
  <BaseDialog title="پایان کار" screen @close="emit('close')">
    <SaveBanner v-if="session.saveState.value === 'error'" class="mb-4 rounded-2xl" :session="session" :store="store" :reason="saveProblem" />
    <div class="mx-auto grid max-w-7xl items-start gap-4 landscape:grid-cols-[1fr_1.15fr]">
      <section :class="card">
        <div class="mb-3 grid grid-cols-3 text-center leading-tight">
          <p><b class="block text-4xl">{{ fa(totals.bales) }}</b><span class="text-lg">عدل</span></p>
          <p><b class="block text-4xl">{{ fa(totals.pieces) }}</b><span class="text-lg">تخته</span></p>
          <p><b class="block text-4xl">{{ faArea(totals.area) }}</b><span class="text-lg">متر مربع</span></p>
        </div>
        <table class="w-full text-xl">
          <thead class="bg-surface-container text-lg">
            <tr><th class="p-2 text-start">عدل</th><th class="p-2 text-start">تخته</th><th class="p-2 text-start">متر</th><th class="p-2"><span class="sr-only">وضعیت</span></th></tr>
          </thead>
          <tbody>
            <tr v-for="b in bales" :key="b.id" class="border-b border-outline-variant">
              <td class="p-2 font-bold">{{ fa(b.number) }}</td>
              <td class="p-2">{{ fa(b.pieces) }}</td>
              <td class="p-2">{{ faArea(b.area) }}</td>
              <td class="p-2 text-end text-lg font-semibold" :class="LOAD_TEXT[b.load]">{{ LOAD_WORD[b.load] }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="empty" class="p-6 text-center text-xl text-on-surface-variant">هنوز فرشی ثبت نشده است.</p>
      </section>

      <div class="grid gap-4">
        <section :class="card">
          <button
            type="button"
            class="flex h-20 w-full items-center justify-center gap-3 rounded-2xl bg-primary text-3xl font-bold text-on-primary active:opacity-80"
            :disabled="empty || exporting"
            @click="exportExcel"
          >
            <Icon name="spreadsheet" class="!h-9 !w-9" />{{ exporting ? 'در حال ساختن…' : 'خروجی اکسل' }}
          </button>
          <p v-if="exported" role="status" class="mt-3 rounded-xl p-3 text-lg font-semibold break-words" :class="exported.ok ? 'bg-surface-container text-success' : 'bg-error-container text-on-error-container'">{{ exported.text }}</p>
          <p v-if="changed" class="mt-3 flex items-center gap-2 text-lg font-bold text-warning"><Icon name="warning" />بعد از آخرین خروجی تغییر کرده؛ دوباره خروجی بگیرید.</p>
        </section>

        <PhotoExport v-if="store.photos" :session="session" :photos="store.photos" :name="photosName" />

        <section v-if="availability !== 'unsupported'" :class="card">
          <button
            v-if="availability === 'ready'"
            type="button"
            class="flex h-18 w-full items-center justify-center gap-3 rounded-2xl bg-tertiary text-2xl font-bold text-on-tertiary active:opacity-80"
            :disabled="empty || sending"
            @click="askSend"
          >
            <Icon name="ship" class="!h-8 !w-8" />{{ sending ? 'در حال فرستادن…' : 'بفرست به سامانه' }}
          </button>
          <div v-else class="flex items-center gap-3">
            <p class="flex-1 text-lg leading-relaxed">{{ SEND_NOTE[availability] }}</p>
            <a v-if="availability === 'signed-out'" href="/Account/Login?ReturnUrl=%2Fbaleday%2Findex.html" target="_blank" rel="noopener" :class="small" class="flex items-center">ورود</a>
            <button type="button" :class="small" :disabled="availability === 'checking'" @click="check">دوباره ببین</button>
          </div>
          <div v-if="result" role="status" class="mt-3 rounded-xl p-3 text-lg font-semibold" :class="result.ok ? 'bg-surface-container text-success' : 'bg-error-container text-on-error-container'">
            <template v-if="result.ok">رسید! محمولهٔ شمارهٔ {{ fa(result.shipmentNumber) }} ساخته شد.</template>
            <template v-else>{{ result.message }}</template>
            <a v-if="result.ok || result.importUrl" :href="result.ok ? result.shipmentUrl : result.importUrl!" target="_blank" rel="noopener" class="mt-2 flex h-14 items-center justify-center rounded-xl bg-surface-container-lowest text-lg font-bold text-primary underline">
              {{ result.ok ? 'باز کردن محموله' : 'بازبینی در سامانه' }}
            </a>
          </div>
          <p v-else-if="doc.sentShipmentNumber !== null" class="mt-3 text-lg font-semibold text-success">این دفتر فرستاده شده: محمولهٔ شمارهٔ {{ fa(doc.sentShipmentNumber) }}</p>
          <SendPhotos v-if="store.photos && doc.sentShipmentNumber !== null && !sending" :doc="doc" :photos="store.photos" />
        </section>

        <section :class="card">
          <h3 class="mb-2 text-xl font-bold">یادآوری‌ها</h3>
          <p v-if="missing.length === 0 && heavy.length === 0" class="flex items-center gap-2 text-lg text-success"><Icon name="check" />چیزی جا نمانده.</p>
          <ul class="grid gap-2">
            <li v-for="b in heavy" :key="b.id" class="flex items-center gap-3">
              <p class="min-w-0 flex-1 text-lg">عدل {{ fa(b.number) }} سنگین است: <b>{{ faArea(totalsOf(b.rows).area) }}</b> متر، هدف {{ faTarget(doc.targetM2) }}</p>
              <button type="button" :class="small" @click="emit('inspect', b.id, [])">نشانم بده</button>
            </li>
            <li v-for="m in missing" :key="m.field" class="flex items-center gap-2">
              <p class="min-w-0 flex-1 text-lg"><b>{{ SPEC_LABELS[m.field] }}</b> در {{ fa(m.rowIds.length) }} ردیف خالی است</p>
              <button type="button" :class="small" @click="emit('inspect', m.baleId, m.rowIds)">نشانم بده</button>
              <button type="button" :class="small" @click="emit('fill', m.field, m.rowIds)">پر کردن همه</button>
            </li>
          </ul>
        </section>
      </div>
    </div>

    <ConfirmDialog
      v-if="confirmAgain"
      title="دوباره فرستاده شود؟"
      :text="`این دفتر قبلاً فرستاده شده و محمولهٔ شمارهٔ ${fa(doc.sentShipmentNumber ?? '')} از آن ساخته شده است. باز هم فرستاده شود؟`"
      confirm="دوباره بفرست"
      @confirm="send"
      @close="confirmAgain = false"
    />
  </BaseDialog>
</template>
