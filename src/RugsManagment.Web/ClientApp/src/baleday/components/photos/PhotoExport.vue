<script setup lang="ts">
/** «ذخیرهٔ عکس‌ها» در پایان کار؛ دفتر بی‌عکس اصلاً نمی‌بیندش. جدا از خروجی اکسل است تا خطایش به آن نرسد. */
import { computed, ref, shallowRef } from 'vue'
import Icon from '../Icon.vue'
import { fa } from '../../composables/fa'
import { photoFiles } from '../../model'
import type { BaleDaySession } from '../../session'
import type { PhotoStore } from '../../store'

const props = defineProps<{ session: BaleDaySession; photos: PhotoStore; name: string }>()

const files = computed(() => photoFiles(props.session.doc.value))
const working = ref(false)
const result = shallowRef<{ ok: boolean; text: string } | null>(null)

async function save() {
  working.value = true
  result.value = null
  const all = files.value
  try {
    const { path, missing } = await props.photos.exportAll(props.session.doc.value.id, props.name, all)
    if (missing >= all.length) {
      result.value = { ok: false, text: 'فایل هیچ‌کدام از عکس‌ها پیدا نشد. فرش‌ها سر جایشان‌اند.' }
      return
    }
    const what = missing > 0 ? `${fa(missing)} عکس پیدا نشد؛ بقیه` : 'عکس‌ها'
    result.value = { ok: missing === 0, text: path ? `${what} اینجاست: ${path}` : `${what} در پوشهٔ دانلودها نشست.` }
  } catch {
    result.value = { ok: false, text: 'عکس‌ها ذخیره نشد. فرش‌ها و فایل اکسل سر جایشان‌اند؛ دوباره بزنید.' }
  } finally {
    working.value = false
  }
}
</script>

<template>
  <section v-if="files.length > 0" class="rounded-2xl border-2 border-outline-variant bg-surface-container-lowest p-4">
    <div class="flex items-center gap-3">
      <p class="flex min-w-0 flex-1 items-center gap-2 text-2xl font-bold"><Icon name="image" class="!h-8 !w-8" />{{ fa(files.length) }} عکس</p>
      <button type="button" class="h-16 shrink-0 rounded-xl border-2 border-outline px-5 text-xl font-bold active:bg-secondary-container" :disabled="working" @click="save">
        {{ working ? 'در حال ذخیره…' : 'ذخیرهٔ عکس‌ها' }}
      </button>
    </div>
    <p v-if="result" role="status" class="mt-3 rounded-xl p-3 text-lg font-semibold break-words" :class="result.ok ? 'bg-surface-container text-success' : 'bg-error-container text-on-error-container'">{{ result.text }}</p>
  </section>
</template>
