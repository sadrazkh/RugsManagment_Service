<script setup lang="ts">
/**
 * «افزودن عکس‌های عدل‌بندی» در زبانهٔ نگله‌ها (`/Shipments/{id}`، Floor؛ props `{ shipmentId }`): عکس‌هایی که «دفتر عدل‌بندی» با
 * نام خوانا بیرون داده («عدل 3 - فرش 3911 تا 3960 - 1.jpg») به فرش‌های همین محموله می‌رسند. اول پیدا شده‌ها و نشده‌ها دیده
 * می‌شوند، بعد با یک دکمه یکی‌یکی به گالری هر فرش می‌روند (همان `RugImagesApiController`؛ تکراری نمی‌رود، photoUpload.ts).
 */
import { computed, ref, shallowRef } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import Button from '@/components/ui/Button.vue'
import Modal from '@/components/ui/Modal.vue'
import { matchPhotos, type PhotoMatch } from '@/baleday/photoMatch'
import { usePhotoRun } from '@/baleday/photoUpload'
import { api, errorMessage } from '@/lib/api'
import { faNumber, toPersianDigits } from '@/lib/format'
import type { Bale } from '@/lib/types/shipments'

const props = defineProps<{ shipmentId: string }>()

const open = ref(false)
const reading = ref(false)
const problem = ref('')
const match = shallowRef<PhotoMatch<File> | null>(null)
const filesInput = ref<HTMLInputElement | null>(null)
const folderInput = ref<HTMLInputElement | null>(null)

const run = usePhotoRun(async () => document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') ?? '')
const { rows, running, finished, failed, sent, already } = run

const rugs = computed(() => new Set(match.value?.matched.map((m) => m.rugId)).size)

async function onPick(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  // تا انتخاب دوبارهٔ همان‌ها هم رویداد بدهد
  input.value = ''
  if (files.length === 0) return
  reading.value = true
  problem.value = ''
  match.value = null
  rows.value = []
  try {
    // همین حالا خوانده می‌شود، نه هنگام باز شدن صفحه: شاید تازه فرشی اضافه شده باشد
    const bales = await api.get<Bale[]>(`/api/shipments/${props.shipmentId}/bales`)
    match.value = matchPhotos(files, (f) => f.name, bales.flatMap((b) => b.rows))
  } catch (e) {
    problem.value = errorMessage(e)
  } finally {
    reading.value = false
  }
}

function send() {
  void run.start(match.value!.matched.map(({ item, rugId }) => ({ fileName: item.name, rugId, read: async () => item })))
}

const STATE_TEXT = { waiting: 'در صف', sending: 'در حال رفتن…', done: 'رسید', already: 'از قبل بود', failed: 'نرفت' } as const
</script>

<template>
  <div class="mt-4">
    <Button icon="image" @click="open = true">افزودن عکس‌های عدل‌بندی</Button>

    <Modal
      v-model:open="open"
      title="افزودن عکس‌های عدل‌بندی"
      description="عکس‌هایی را که «دفتر عدل‌بندی» ذخیره کرده انتخاب کنید؛ فرشِ هر عکس از نام فایلش پیدا می‌شود."
      size="lg"
      :close-on-backdrop="false"
    >
      <input ref="filesInput" type="file" accept=".jpg,.jpeg,image/jpeg" multiple hidden @change="onPick" />
      <input ref="folderInput" type="file" webkitdirectory hidden @change="onPick" />

      <div class="flex flex-wrap gap-3">
        <Button icon="image" :disabled="running" :loading="reading" @click="filesInput?.click()">انتخاب عکس‌ها</Button>
        <Button icon="package" :disabled="running || reading" @click="folderInput?.click()">انتخاب پوشه</Button>
      </div>
      <p class="mt-2 text-sm text-on-surface-variant">اگر عکس‌ها در یک فایل zip‌اند، اول بازش کنید. نام عکس‌ها را عوض نکنید.</p>
      <p v-if="problem" role="alert" class="mt-3 text-error">{{ problem }}</p>

      <div v-if="match" class="mt-4 max-h-[50vh] space-y-4 overflow-y-auto" data-numeric>
        <section>
          <h3 class="flex items-center gap-2 font-semibold" role="status">
            <AppIcon :name="match.matched.length > 0 ? 'check' : 'warning'" class="h-5 w-5" />
            <template v-if="match.matched.length > 0">{{ faNumber(match.matched.length) }} عکس برای {{ faNumber(rugs) }} فرش این محموله</template>
            <template v-else>هیچ عکسی برای فرش‌های این محموله پیدا نشد.</template>
          </h3>
          <ul v-if="match.matched.length > 0" class="mt-2 divide-y divide-outline-variant rounded-lg border border-outline-variant text-sm">
            <li v-for="(m, i) in match.matched" :key="i" class="flex flex-wrap items-center gap-x-3 px-3 py-2">
              <span class="font-medium">فرش <bdi>{{ toPersianDigits(m.serial) }}</bdi></span>
              <span class="min-w-0 flex-1 truncate text-on-surface-variant" dir="auto">{{ m.item.name }}</span>
              <span v-if="rows[i]" :class="rows[i].state === 'failed' ? 'text-error' : rows[i].state === 'done' || rows[i].state === 'already' ? 'text-success' : 'text-on-surface-variant'">{{ STATE_TEXT[rows[i].state] }}</span>
              <span v-if="rows[i]?.message" class="w-full text-error">{{ rows[i].message }}</span>
            </li>
          </ul>
        </section>

        <section v-for="group in [
          { title: 'عکس عدل؛ در سامانه جایی ندارد', files: match.bales },
          { title: 'فرشش در این محموله پیدا نشد؛ فرستاده نمی‌شود', files: match.unknown },
        ].filter((g) => g.files.length > 0)" :key="group.title">
          <h3 class="flex items-center gap-2 font-semibold text-warning"><AppIcon name="info" class="h-5 w-5" />{{ group.title }} ({{ faNumber(group.files.length) }})</h3>
          <ul class="mt-1 space-y-1 text-sm text-on-surface-variant">
            <li v-for="(file, i) in group.files" :key="i" class="truncate" dir="auto">{{ file.name }}</li>
          </ul>
        </section>
      </div>

      <template #footer="{ close }">
        <p v-if="rows.length > 0" class="me-auto self-center text-sm" role="status" data-numeric>
          <template v-if="running">{{ faNumber(finished) }} از {{ faNumber(rows.length) }}</template>
          <template v-else>{{ faNumber(sent) }} رسید<template v-if="already > 0">، {{ faNumber(already) }} از قبل بود</template><template v-if="failed.length > 0">، {{ faNumber(failed.length) }} نرفت</template></template>
        </p>
        <Button @click="close">بستن</Button>
        <Button v-if="failed.length > 0 && !running" variant="primary" icon="undo" @click="run.retry()">دوبارهٔ {{ faNumber(failed.length) }} عکس</Button>
        <Button v-else-if="match && match.matched.length > 0 && (rows.length === 0 || running)" variant="primary" icon="upload" :loading="running" @click="send">فرستادن {{ faNumber(match.matched.length) }} عکس</Button>
      </template>
    </Modal>
  </div>
</template>
