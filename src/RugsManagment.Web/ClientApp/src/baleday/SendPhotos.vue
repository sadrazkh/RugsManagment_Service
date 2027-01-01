<script setup lang="ts">
/**
 * «عکس‌ها را هم بفرست» بعد از ارسال موفق دفتر. جدا از نتیجهٔ ارسال: هر خطایی این‌جا فقط خطای عکس است و محموله سر جایش
 * ساخته شده. دفتر بی‌عکس اصلاً نمی‌بیندش.
 */
import { computed, ref } from 'vue'
import Icon from './components/Icon.vue'
import { fa } from './composables/fa'
import { request, RequestFailure } from './http'
import { photoFiles, type BaleDoc } from './model'
import { matchPhotos, type ShipmentRow } from './photoMatch'
import { usePhotoRun } from './photoUpload'
import { openSession, sentShipmentId } from './send'
import type { PhotoStore } from './store'

const props = defineProps<{ doc: BaleDoc; photos: PhotoStore }>()

const files = computed(() => photoFiles(props.doc))
const ofBales = computed(() => files.value.filter((f) => f.serial === null).length)
const ofRugs = computed(() => files.value.length - ofBales.value)

const run = usePhotoRun(async () => (await openSession()).token)
const { rows, running, finished, failed, sent, already } = run
const preparing = ref(false)
const problem = ref('')
/** عکس فرشی که در محموله پیدا نشد (در سامانه برداشته یا شماره‌اش عوض شده) */
const notFound = ref(0)
/** چند عکس فرش هنگام زدن دکمه بود؛ عکسی که بعدش اضافه شود دکمه را برمی‌گرداند */
const startedWith = ref(0)
const complete = computed(() => finished.value > 0 && !running.value && failed.value.length === 0 && startedWith.value === ofRugs.value)

async function start() {
  if (preparing.value || running.value) return
  preparing.value = true
  problem.value = ''
  const { id } = props.doc
  const list = files.value
  startedWith.value = ofRugs.value
  try {
    const shipmentId = await sentShipmentId(id)
    if (shipmentId === null) {
      problem.value = 'محمولهٔ این دفتر پیدا نشد. «ذخیرهٔ عکس‌ها» را بزنید و از صفحهٔ محموله اضافه‌شان کنید.'
      return
    }
    const bales = await request<{ rows: ShipmentRow[] }[]>(`/api/shipments/${shipmentId}/bales`)
    const match = matchPhotos(list, (f) => f.fileName, bales.flatMap((b) => b.rows))
    notFound.value = match.unknown.length
    preparing.value = false
    await run.start(match.matched.map(({ item, rugId }) => ({
      fileName: item.fileName,
      rugId,
      read: () => props.photos.load(id, item.photoId),
    })))
  } catch (error) {
    const status = error instanceof RequestFailure ? error.status : 0
    problem.value = status === 401 || status === 403
      ? 'اول با حساب بازرگان یا مدیر کارگاه وارد سامانه شوید، بعد دوباره بزنید.'
      : 'به سامانه وصل نشد. محموله سر جایش است؛ وصل که شد دوباره بزنید.'
  } finally {
    preparing.value = false
  }
}
</script>

<template>
  <section v-if="files.length > 0" class="mt-3 grid gap-3 rounded-xl border-2 border-outline-variant p-3 text-lg">
    <template v-if="ofRugs > 0">
      <p class="flex items-center gap-2 font-bold"><Icon name="image" />{{ fa(ofRugs) }} عکس فرش هم هست؛ اختیاری است.</p>
      <button
        v-if="!complete"
        type="button"
        class="flex h-16 items-center justify-center gap-2 rounded-xl border-2 border-outline text-xl font-bold active:bg-secondary-container"
        :disabled="preparing || running"
        @click="failed.length > 0 ? run.retry() : start()"
      >
        {{ running ? `در حال فرستادن ${fa(Math.min(finished + 1, rows.length))} از ${fa(rows.length)}…` : preparing ? 'کمی صبر کنید…' : failed.length > 0 ? `دوباره (${fa(failed.length)} عکس)` : 'عکس‌ها را هم بفرست' }}
      </button>
    </template>
    <div v-if="!running" role="status" class="grid gap-1">
      <p v-if="complete" class="font-semibold text-success">{{ fa(sent + already) }} عکس در سامانه است.</p>
      <p v-if="failed.length > 0" class="font-semibold text-error">{{ fa(failed.length) }} عکس نرفت: {{ failed[0].message }} فرش‌ها و محموله سر جایشان‌اند.</p>
      <p v-if="problem" class="font-semibold text-error">{{ problem }}</p>
      <p v-if="notFound > 0" class="text-warning">فرشِ {{ fa(notFound) }} عکس در محموله پیدا نشد.</p>
    </div>
    <p v-if="ofBales > 0" class="text-on-surface-variant">{{ fa(ofBales) }} عکسِ کل عدل فقط در همین دستگاه می‌ماند؛ در سامانه جایی ندارد. با «ذخیرهٔ عکس‌ها» نگهشان دارید.</p>
  </section>
</template>
