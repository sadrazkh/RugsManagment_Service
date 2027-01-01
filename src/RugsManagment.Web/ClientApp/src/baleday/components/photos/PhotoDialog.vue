<script setup lang="ts">
/**
 * عکس‌های یک فرش یا کل عدل: دیدن، گرفتن با دوربین، آوردن از فایل و برداشتن. دوربین فقط با لمس باز می‌شود.
 * خطای عکس همین‌جا گفته می‌شود و پشت این پنجره چیزی را عوض نمی‌کند.
 */
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue'
import BaseDialog from '../BaseDialog.vue'
import ConfirmDialog from '../ConfirmDialog.vue'
import Icon from '../Icon.vue'
import CameraIcon from './CameraIcon.vue'
import PhotoImage from './PhotoImage.vue'
import { useCamera } from './useCamera'
import { fa } from '../../composables/fa'
import { PhotoError } from '../../composables/shrinkImage'
import { FULL, MAX_URLS, usePhotos } from '../../composables/usePhotos'
import { MAX_PHOTOS, photosOf, type PhotoTarget } from '../../model'
import type { BaleDaySession } from '../../session'
import type { PhotoStore } from '../../store'

const props = defineProps<{ target: PhotoTarget; title: string; session: BaleDaySession; photos: PhotoStore }>()
const emit = defineEmits<{ close: [] }>()

const { saving, add, remove, url } = usePhotos(props.session, props.photos)
const camera = useCamera()
const { state: cameraState, cameras } = camera

const ids = computed(() => photosOf(props.session.doc.value, props.target).slice(0, MAX_URLS))
/** عکس‌های در راه هم جا گرفته‌اند، وگرنه چند لمس پشت هم از سقف می‌گذشت */
const full = computed(() => ids.value.length + saving.value >= MAX_PHOTOS)

const message = ref('')
const problem = computed(() => message.value || camera.problem.value)

// ── دوربین ──
const video = useTemplateRef<HTMLVideoElement>('video')
watch([video, camera.stream], ([el, stream]) => el && (el.srcObject = stream), { flush: 'post' })

const shooting = ref(false)
/** «گرفته شد» چند لحظه می‌ماند؛ شماره‌اش برای هر عکس عوض می‌شود تا نور هر بار بزند */
const taken = ref(0)

function openCamera() {
  message.value = ''
  taken.value = 0
  void camera.start()
}

async function shoot() {
  if (!video.value || shooting.value || full.value) return
  shooting.value = true
  message.value = ''
  try {
    const shot = await camera.capture(video.value)
    taken.value++
    void save([shot])
  } catch (error) {
    message.value = error instanceof PhotoError ? error.message : 'عکس گرفته نشد؛ دوباره بزنید.'
  } finally {
    shooting.value = false
  }
}

// ── فایل ──
const picker = useTemplateRef<HTMLInputElement>('picker')

function pick() {
  message.value = ''
  picker.value?.click()
}

function picked(e: Event) {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  // وگرنه انتخاب دوبارهٔ همان فایل رویدادی نمی‌فرستد
  input.value = ''
  void save(files)
}

async function save(sources: Blob[]) {
  const results = await Promise.all(sources.map((source) => add(props.target, source)))
  const failures = results.filter((r): r is string => r !== null)
  if (failures.length > 0) message.value = failures.length === 1 ? failures[0] : `${fa(failures.length)} عکس اضافه نشد. ${failures[0]}`
  if (!closing.value || saving.value > 0) return
  // پیام ناکامی باید دیده شود؛ پس فقط بی‌پیام خودش بسته می‌شود
  if (message.value) closing.value = false
  else emit('close')
}

// ── دیدن و برداشتن ──
const large = ref<string | null>(null)
const removing = ref(false)
const largeAt = computed(() => (large.value === null ? -1 : ids.value.indexOf(large.value)))

function show(id: string) {
  message.value = ''
  camera.stop()
  large.value = id
}

function drop() {
  removing.value = false
  if (large.value !== null) remove(props.target, large.value)
  large.value = null
}

// ── بستن ──
/** عکسی که هنوز نوشته نشده با بستن گم می‌شد؛ پس کمی صبر می‌کنیم، ولی هیچ‌وقت راه برگشت به کار را نمی‌بندیم. */
const closing = ref(false)
function close() {
  camera.stop()
  if (saving.value === 0) emit('close')
  else closing.value = true
}

// مرورگر گاهی (Esc دوباره، بی هیچ لمسی) پنجره را بی‌اجازه می‌بندد؛ آن‌وقت دوربین پشت صفحه روشن می‌ماند
const body = useTemplateRef<HTMLElement>('body')
onMounted(() => body.value?.closest('dialog')?.addEventListener('close', () => {
  camera.stop()
  emit('close')
}))

const big = 'flex min-h-20 items-center justify-center gap-3 rounded-2xl px-4 text-2xl font-bold active:opacity-80 disabled:opacity-50'
const plain = 'flex min-h-16 items-center justify-center gap-2 rounded-xl border-2 border-outline bg-surface-container-lowest px-4 text-xl font-bold text-on-surface active:bg-surface-container disabled:opacity-50'
</script>

<template>
  <BaseDialog :title="`عکس ${title}`" screen @close="close">
    <div ref="body" class="mx-auto flex h-full max-w-7xl flex-col gap-3">
      <p v-if="problem" role="alert" class="shrink-0 rounded-xl bg-error-container p-3 text-xl font-semibold text-on-error-container">{{ problem }}</p>

      <div v-if="closing" role="status" class="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        <p class="text-2xl font-bold">عکس دارد ذخیره می‌شود؛ خودش بسته می‌شود.</p>
        <button type="button" :class="plain" @click="emit('close')">صبر نمی‌کنم؛ این عکس نماند</button>
      </div>

      <!-- دوربین -->
      <div v-else-if="cameraState !== 'off'" class="flex min-h-0 flex-1 flex-col gap-3 landscape:flex-row">
        <div class="relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-2xl bg-black">
          <video v-show="cameraState === 'live'" ref="video" autoplay playsinline muted class="absolute inset-0 h-full w-full object-contain" />
          <p v-if="cameraState === 'starting'" role="status" class="flex h-full items-center justify-center text-2xl font-bold text-white">دوربین باز می‌شود…</p>
          <span v-if="taken > 0" :key="taken" class="photo-flash pointer-events-none absolute inset-0 bg-white" />
          <p v-if="taken > 0" :key="`t${taken}`" role="status" class="photo-taken pointer-events-none absolute inset-x-0 top-4 mx-auto flex w-fit items-center gap-2 rounded-full bg-surface-container-lowest px-6 py-3 text-2xl font-bold text-success">
            <Icon name="check" />عکس گرفته شد
          </p>
        </div>
        <div class="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 landscape:w-52 landscape:grid-cols-1 landscape:content-center landscape:gap-6">
          <button type="button" :class="[plain, { invisible: cameras.length < 2 }]" :disabled="cameraState !== 'live'" @click="camera.next()">عوض کردن دوربین</button>
          <div class="flex flex-col items-center gap-2">
            <button
              type="button"
              aria-label="گرفتن عکس"
              class="flex h-28 w-28 items-center justify-center rounded-full border-4 border-primary bg-surface-container-lowest active:scale-95 disabled:opacity-50"
              :disabled="cameraState !== 'live' || shooting || full"
              @click="shoot"
            >
              <span class="flex h-22 w-22 items-center justify-center rounded-full bg-primary text-on-primary"><CameraIcon class="!h-11 !w-11" /></span>
            </button>
            <p class="text-center text-lg font-semibold">{{ full ? 'جا پر شد' : `${fa(ids.length + saving)} از ${fa(MAX_PHOTOS)} عکس` }}</p>
          </div>
          <button type="button" :class="plain" @click="camera.stop()"><Icon name="check" />تمام شد</button>
        </div>
      </div>

      <!-- یک عکس، بزرگ -->
      <template v-else-if="large !== null">
        <div class="min-h-0 flex-1 overflow-hidden rounded-2xl bg-surface-container">
          <PhotoImage :view="url(large)" whole :alt="`عکس ${fa(largeAt + 1)} از ${title}`" />
        </div>
        <div class="grid shrink-0 grid-cols-2 gap-3">
          <button type="button" :class="plain" @click="large = null">برگشت به عکس‌ها</button>
          <button type="button" :class="[plain, '!border-error !text-error']" @click="removing = true"><Icon name="trash" />حذف این عکس</button>
        </div>
      </template>

      <!-- همهٔ عکس‌ها -->
      <template v-else>
        <div class="min-h-0 flex-1 overflow-y-auto">
          <div v-if="ids.length > 0" class="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3">
            <button
              v-for="(id, i) in ids"
              :key="id"
              type="button"
              class="aspect-[4/3] overflow-hidden rounded-2xl border-2 border-outline-variant active:opacity-80"
              :aria-label="`عکس ${fa(i + 1)}، بزرگ نشان بده`"
              @click="show(id)"
            >
              <PhotoImage :view="url(id)" alt="" />
            </button>
          </div>
          <div v-else-if="saving === 0" class="flex h-full flex-col items-center justify-center gap-3 text-center text-on-surface-variant">
            <CameraIcon class="!h-16 !w-16" />
            <p class="text-2xl font-bold">هنوز عکسی ندارد.</p>
            <p class="text-xl">عکس گذاشتن لازم نیست؛ هر وقت خواستید.</p>
          </div>
        </div>
        <p v-if="saving > 0" role="status" class="shrink-0 text-center text-xl font-semibold">عکس ذخیره می‌شود…</p>
        <p v-else-if="full" class="shrink-0 text-center text-xl font-semibold">{{ FULL }}</p>
        <div class="grid shrink-0 grid-cols-[2fr_1fr] gap-3">
          <button type="button" :class="[big, 'bg-primary text-on-primary']" :disabled="full" @click="openCamera"><CameraIcon class="!h-9 !w-9" />عکس بگیر</button>
          <button type="button" :class="[big, 'border-2 border-outline']" :disabled="full" @click="pick"><Icon name="image" class="!h-8 !w-8" />از فایل</button>
        </div>
      </template>

      <!-- cancelِ انتخاب فایل بالا می‌رود و `dialog` آن را «بستن» می‌فهمد -->
      <input ref="picker" type="file" accept="image/*" multiple class="hidden" tabindex="-1" aria-hidden="true" @change="picked" @cancel.stop />
    </div>

    <ConfirmDialog v-if="removing" title="این عکس حذف شود؟" text="فرش‌ها سر جایشان می‌مانند. اگر پشیمان شدید «برگردان» را بزنید." confirm="حذف کن" @confirm="drop" @close="removing = false" />
  </BaseDialog>
</template>

<style scoped>
@keyframes photo-flash {
  from {
    opacity: 0.9;
  }
  to {
    opacity: 0;
  }
}

@keyframes photo-taken {
  0%, 75% {
    opacity: 1;
  }
  100% {
    opacity: 0;
  }
}

.photo-flash {
  animation: photo-flash 0.35s ease-out forwards;
}

.photo-taken {
  animation: photo-taken 2s ease-out forwards;
}
</style>
