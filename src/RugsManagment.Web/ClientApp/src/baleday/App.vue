<script setup lang="ts">
/** پوستهٔ دفتر: کدام دفتر باز است، صفحهٔ «دفترها»، و نوشتن آخرین تغییر وقتی پنجره کنار می‌رود. */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import NotebooksScreen from './components/NotebooksScreen.vue'
import Workbench from './components/Workbench.vue'
import { faJalaliLong, iranTodayIso } from '@/lib/jalali'
import { fa } from './composables/fa'
import { useNotebooks } from './composables/useNotebooks'
import type { BaleDayStore } from './store'

const props = defineProps<{ store: BaleDayStore }>()
const notebooks = useNotebooks(props.store)
const { phase, failure, session, saveProblem, recovered, openCount, list } = notebooks

const choosing = ref(false)
const message = ref('')

/** دفتر روز دیگری خودش باز شده؛ فصل بعد نباید بی‌خبر روی بار قبلی فرش بزند. */
const oldDate = ref<string | null>(null)
const showOld = computed(() => oldDate.value !== null && session.value?.doc.value.date === oldDate.value)

async function start() {
  await notebooks.start()
  const doc = session.value?.doc.value
  oldDate.value = doc && doc.date !== iranTodayIso() && doc.bales.some((b) => b.rows.length > 0) ? doc.date : null
}

async function attempt(work: () => Promise<string | null>) {
  message.value = (await work()) ?? ''
}

async function freshForToday() {
  await attempt(notebooks.create)
  if (!message.value) oldDate.value = null
}

const flush = () => void session.value?.flush().catch(() => undefined)
const onHide = () => document.visibilityState === 'hidden' && flush()
function onLeave(e: BeforeUnloadEvent) {
  if (!session.value || session.value.saveState.value === 'saved') return
  flush()
  e.preventDefault()
}

onMounted(() => {
  document.addEventListener('visibilitychange', onHide)
  window.addEventListener('beforeunload', onLeave)
  window.addEventListener('pagehide', flush)
  void start()
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onHide)
  window.removeEventListener('beforeunload', onLeave)
  window.removeEventListener('pagehide', flush)
})

const button = 'h-14 rounded-xl px-5 text-lg font-bold active:opacity-80'
</script>

<template>
  <Workbench v-if="phase === 'ready' && session" :key="openCount" :session="session" :store="store" :save-problem="saveProblem" @notebooks="choosing = true">
    <div v-if="recovered" class="bd-notice flex shrink-0 items-center gap-3 bg-secondary-container px-4 py-2 text-on-secondary-container" role="status">
      <p class="min-w-0 flex-1 text-xl font-semibold">{{ recovered }}</p>
      <button type="button" :class="button" class="bg-surface-container-lowest" @click="recovered = ''">باشد</button>
    </div>
    <div v-if="showOld" class="bd-notice flex shrink-0 flex-wrap items-center gap-3 bg-secondary-container px-4 py-2 text-on-secondary-container" role="status">
      <p class="min-w-0 flex-1 text-xl font-semibold">{{ message || `این دفترِ ${faJalaliLong(oldDate)} است.` }}</p>
      <button type="button" :class="button" class="bg-surface-container-lowest" @click="oldDate = null">همین را ادامه می‌دهم</button>
      <button type="button" :class="button" class="bg-primary text-on-primary" @click="freshForToday">دفتر تازه برای امروز</button>
    </div>
  </Workbench>

  <main v-else-if="phase === 'failed'" class="mx-auto flex h-full max-w-2xl flex-col justify-center gap-4 overflow-y-auto p-6">
    <h1 class="text-3xl font-bold text-error">{{ failure }}</h1>
    <p v-if="message" role="alert" class="text-xl font-semibold text-error">{{ message }}</p>
    <button type="button" class="h-18 rounded-xl bg-primary text-2xl font-bold text-on-primary active:opacity-80" @click="start">دوباره امتحان کن</button>
    <button v-for="d in list" :key="d.id" type="button" class="min-h-16 rounded-xl border-2 border-outline px-4 text-xl font-semibold" @click="attempt(() => notebooks.open(d.id))">
      باز کردن «{{ d.title || faJalaliLong(d.date) }}» ({{ fa(d.pieces) }} تخته)
    </button>
    <button type="button" class="h-16 rounded-xl border-2 border-outline text-xl font-semibold" @click="attempt(notebooks.create)">فعلاً با یک دفتر تازه کار می‌کنم</button>
  </main>

  <p v-else class="flex h-full items-center justify-center text-2xl font-semibold" role="status">دفتر باز می‌شود…</p>

  <NotebooksScreen v-if="choosing" :notebooks="notebooks" :store="store" @close="choosing = false" />
</template>
