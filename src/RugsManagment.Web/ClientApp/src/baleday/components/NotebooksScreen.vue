<script setup lang="ts">
/** دفترها: مشخصات دفتر باز، پشتیبان، و رفتن به دفتر دیگر. */
import { computed, onMounted, ref, shallowRef } from 'vue'
import BaseDialog from './BaseDialog.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import Icon from './Icon.vue'
import { addIsoDays, faJalali, faJalaliLong, iranTodayIso, isoToJalali, jalaliWeekday, JALALI_WEEKDAYS } from '@/lib/jalali'
import { docTotals, serializeDoc, type BaleDoc } from '../model'
import type { BaleDayStore, DocSummary } from '../store'
import { fa, faTarget } from '../composables/fa'
import type { Notebooks } from '../composables/useNotebooks'

const props = defineProps<{ notebooks: Notebooks; store: BaleDayStore }>()
const emit = defineEmits<{ close: [] }>()
const { session, list } = props.notebooks

const busy = ref(false)
const message = shallowRef<{ ok: boolean; text: string } | null>(null)
const doc = computed(() => session.value?.doc.value ?? null)
const others = computed(() => list.value.filter((d) => d.id !== doc.value?.id))

onMounted(async () => {
  if (!(await props.notebooks.refresh())) message.value = { ok: false, text: 'فهرست دفترهای دیگر خوانده نشد. چیزی پاک نشده است.' }
})

/** کار ناموفق صفحه را باز نگه می‌دارد تا پیامش خوانده شود. */
async function run(work: () => Promise<string | null>, closeAfter: boolean) {
  busy.value = true
  message.value = null
  const error = await work()
  busy.value = false
  if (error) message.value = { ok: false, text: error }
  else if (closeAfter) emit('close')
}

const patch = (change: Partial<BaleDoc>) => {
  const s = session.value
  if (s) s.replace({ ...s.doc.value, ...change })
}
const weekday = (iso: string) => {
  const j = isoToJalali(iso)
  return j ? JALALI_WEEKDAYS[jalaliWeekday(j)] : ''
}
const shiftDate = (days: number) => {
  const next = doc.value && addIsoDays(doc.value.date, days)
  if (next) patch({ date: next })
}
const shiftTarget = (by: number) => doc.value && patch({ targetM2: Math.min(99, Math.max(1, doc.value.targetM2 + by)) })

const removing = shallowRef<DocSummary | null>(null)
function remove() {
  const target = removing.value
  removing.value = null
  if (target) void run(() => props.notebooks.remove(target.id), false)
}

// ── پشتیبان ──
async function backup() {
  const d = doc.value
  if (!d) return
  try {
    const name = `پشتیبان ${d.title ? `${d.title.replace(/[<>:"/\\|?*]/g, ' ')} ` : 'عدل‌بندی '}${faJalali(d.date, '-')}.json`
    const path = await props.store.exportFile(name, new TextEncoder().encode(serializeDoc(d)), 'application/json')
    message.value = { ok: true, text: path ? `پشتیبان اینجاست: ${path}` : 'پشتیبان در پوشهٔ دانلودها نشست.' }
  } catch {
    message.value = { ok: false, text: 'پشتیبان گرفته نشد. دوباره بزنید.' }
  }
}

const conflict = shallowRef<{ file: BaleDoc; mine: DocSummary } | null>(null)
async function openFile(e: Event) {
  const el = e.target as HTMLInputElement
  const file = el.files?.[0]
  // همان فایل دوباره هم باید رویداد بدهد
  const text = file ? await file.text().catch(() => '') : null
  el.value = ''
  if (text === null) return
  busy.value = true
  message.value = null
  const step = await props.notebooks.importText(text)
  busy.value = false
  if (step.kind === 'done') emit('close')
  else if (step.kind === 'failed') message.value = { ok: false, text: step.message }
  else conflict.value = { file: step.file, mine: step.mine }
}

function settleConflict(how: 'file' | 'both') {
  const c = conflict.value
  conflict.value = null
  if (!c) return
  void run(async () => {
    const step = await (how === 'file' ? props.notebooks.importOver(c.file) : props.notebooks.importBeside(c.file))
    return step.kind === 'failed' ? step.message : null
  }, true)
}

const time = new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Tehran' })
const when = (iso: string) => {
  const t = new Date(iso)
  return Number.isNaN(t.getTime()) ? '' : `${faJalali(iranTodayIso(t))} ساعت ${time.format(t)}`
}
const count = (d: { bales: number; pieces: number }) => (d.pieces ? `${fa(d.bales)} عدل، ${fa(d.pieces)} تخته` : 'خالی')

const card = 'rounded-2xl border-2 border-outline-variant bg-surface-container-lowest p-4'
const button = 'flex h-16 items-center justify-center gap-2 rounded-xl border-2 border-outline px-4 text-xl font-bold active:bg-secondary-container'
const step = 'flex h-14 shrink-0 items-center justify-center rounded-xl border-2 border-outline px-4 text-lg font-semibold active:bg-secondary-container'
</script>

<template>
  <BaseDialog title="دفترها" screen @close="emit('close')">
    <div class="mx-auto grid max-w-7xl items-start gap-4 landscape:grid-cols-2">
      <section v-if="doc" :class="card" class="grid gap-4">
        <h3 class="text-2xl font-bold">همین دفتر <span class="text-lg font-normal text-on-surface-variant">{{ count(docTotals(doc)) }}</span></h3>
        <label class="grid gap-1 text-lg font-semibold">
          نام دفتر
          <input
            type="text"
            maxlength="120"
            autocomplete="off"
            placeholder="مثلاً بار آلمان"
            class="h-14 rounded-xl border-2 border-outline bg-surface-container-lowest px-4 text-xl font-normal"
            :value="doc.title"
            @input="patch({ title: ($event.target as HTMLInputElement).value })"
          />
        </label>
        <div>
          <p class="mb-1 text-lg font-semibold">روز عدل‌بندی</p>
          <div class="flex items-center gap-2">
            <button type="button" :class="step" @click="shiftDate(-1)">روز قبل</button>
            <p class="min-w-0 flex-1 text-center leading-tight"><b class="block text-xl">{{ faJalaliLong(doc.date) }}</b><span class="text-lg">{{ weekday(doc.date) }}</span></p>
            <button type="button" :class="step" @click="shiftDate(1)">روز بعد</button>
            <button v-if="doc.date !== iranTodayIso()" type="button" :class="step" @click="patch({ date: iranTodayIso() })">امروز</button>
          </div>
        </div>
        <div>
          <p class="mb-1 text-lg font-semibold">هر عدل حدود چند متر باشد؟</p>
          <div class="flex items-center gap-2">
            <button type="button" :class="step" class="w-16" aria-label="نیم متر کمتر" @click="shiftTarget(-0.5)"><Icon name="minus" /></button>
            <p class="min-w-0 flex-1 text-center text-2xl font-bold">{{ faTarget(doc.targetM2) }} متر</p>
            <button type="button" :class="step" class="w-16" aria-label="نیم متر بیشتر" @click="shiftTarget(0.5)"><Icon name="plus" /></button>
          </div>
        </div>
        <div class="grid grid-cols-[1fr_auto] gap-3">
          <button type="button" :class="button" @click="backup"><Icon name="download" />گرفتن پشتیبان</button>
          <button type="button" :class="button" class="!border-error text-error" :disabled="busy" @click="removing = list[0]"><Icon name="trash" />حذف</button>
        </div>
      </section>

      <section :class="card" class="grid gap-3">
        <div class="grid grid-cols-2 gap-3">
          <button type="button" class="flex min-h-16 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-xl font-bold text-on-primary active:opacity-80" :disabled="busy" @click="run(notebooks.create, true)"><Icon name="plus" />دفتر تازه</button>
          <label class="relative flex min-h-16 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-outline px-3 text-center text-lg leading-tight font-bold focus-within:outline-2 focus-within:outline-primary active:bg-secondary-container">
            <Icon name="upload" />باز کردن فایل پشتیبان
            <input type="file" accept=".json,application/json" class="absolute inset-0 cursor-pointer opacity-0" :disabled="busy" @change="openFile" />
          </label>
        </div>
        <h3 class="text-xl font-bold">دفترهای دیگر</h3>
        <p v-if="others.length === 0" class="text-lg text-on-surface-variant">دفتر دیگری نیست.</p>
        <ul class="grid gap-2">
          <li v-for="d in others" :key="d.id" class="flex gap-2">
            <button type="button" class="min-h-16 min-w-0 flex-1 rounded-xl border-2 border-outline-variant px-4 py-2 text-start leading-snug active:bg-secondary-container" :disabled="busy" @click="run(() => notebooks.open(d.id), true)">
              <b class="block truncate text-xl">{{ d.title || faJalaliLong(d.date) }}</b>
              <span class="text-base text-on-surface-variant"><template v-if="d.title">{{ faJalaliLong(d.date) }} · </template>{{ count(d) }}</span>
            </button>
            <button type="button" class="flex w-16 items-center justify-center rounded-xl text-on-surface-variant active:bg-error-container" :disabled="busy" :aria-label="`حذف دفتر ${d.title || faJalaliLong(d.date)}`" @click="removing = d"><Icon name="trash" /></button>
          </li>
        </ul>
      </section>

      <!-- پایین می‌نشیند تا آمدنش دکمه‌ها را زیر انگشت جابه‌جا نکند -->
      <p v-if="message" role="alert" class="sticky bottom-0 col-span-full rounded-xl p-4 shadow-lg text-xl font-semibold break-words" :class="message.ok ? 'bg-surface-container text-success' : 'bg-error-container text-on-error-container'">{{ message.text }}</p>
    </div>

    <ConfirmDialog
      v-if="removing"
      title="حذف دفتر"
      :text="`دفتر «${removing.title || faJalaliLong(removing.date)}» با ${removing.pieces ? count(removing) : 'هیچ فرشی'} حذف شود؟ این کار با «برگردان» برنمی‌گردد.`"
      confirm="حذف کن"
      @confirm="remove"
      @close="removing = null"
    />
    <BaseDialog v-if="conflict" title="این دفتر روی همین دستگاه هم هست" @close="conflict = null">
      <div class="grid gap-3">
        <button type="button" class="min-h-20 rounded-xl border-2 border-outline p-3 text-start active:bg-secondary-container" @click="conflict = null">
          <b class="block text-xl">همین که روی دستگاه است بماند</b><span class="text-lg">{{ count(conflict.mine) }}، آخرین تغییر {{ when(conflict.mine.updatedAt) }}</span>
        </button>
        <button type="button" class="min-h-20 rounded-xl border-2 border-outline p-3 text-start active:bg-secondary-container" @click="settleConflict('both')">
          <b class="block text-xl">هر دو بمانند</b><span class="text-lg">فایل، دفتر جدایی می‌شود و باز می‌شود</span>
        </button>
        <button type="button" class="min-h-20 rounded-xl border-2 border-error p-3 text-start active:bg-error-container" @click="settleConflict('file')">
          <b class="block text-xl text-error">نسخهٔ فایل جایش بنشیند</b><span class="text-lg">{{ count(docTotals(conflict.file)) }}، آخرین تغییر {{ when(conflict.file.updatedAt) }}</span>
        </button>
      </div>
    </BaseDialog>
  </BaseDialog>
</template>
