<script setup lang="ts">
/** آخرین فرش، همیشه جلوی چشم: هم تأیید ثبت است، هم راه کوتاه اصلاح و تکرار. */
import { computed } from 'vue'
import Icon from './Icon.vue'
import PhotoButton from './PhotoButton.vue'
import { findRow, type BaleDoc, type PhotoTarget } from '../model'
import { fa, faArea, faSerial, faSize, rowArea, shortSpec } from '../composables/fa'
import type { Entry } from '../composables/useEntry'

const props = defineProps<{ entry: Entry; doc: BaleDoc; photos: boolean }>()
const emit = defineEmits<{ edit: [rowId: string]; repeat: []; openPhotos: [target: PhotoTarget] }>()
const { lastRow, saved, suggestion, repeatBlock } = props.entry

/** دکمهٔ بسته دلیلش را همان‌جا می‌گوید */
const repeatNote = computed(() => {
  if (repeatBlock.value === 'draft') return 'اول این یکی را ثبت کنید'
  return repeatBlock.value === 'serial' ? 'شماره را خودتان بزنید' : `شمارهٔ ${faSerial(suggestion.value)}`
})

const row = computed(() => {
  const ids = saved.value?.ids ?? []
  // بعد از ویرایش، همان ردیف ویرایش‌شده نشان داده می‌شود؛ بعد از حذف و برگردان، آخرین فرش واقعی
  return saved.value?.kind === 'edit' ? (findRow(props.doc, ids[0])?.row ?? lastRow.value) : lastRow.value
})
const title = computed(() => {
  if (!row.value || !saved.value?.ids.includes(row.value.id)) return 'آخرین فرش'
  if (saved.value.kind === 'edit') return 'ویرایش شد'
  return saved.value.ids.length > 1 ? `${fa(saved.value.ids.length)} ردیف ثبت شد` : 'ثبت شد'
})
const isNew = computed(() => title.value !== 'آخرین فرش')
const bale = computed(() => {
  const hit = row.value && findRow(props.doc, row.value.id)
  return hit && hit.bale.id !== props.doc.currentBaleId ? `عدل ${fa(hit.bale.number)}` : ''
})
</script>

<template>
  <div class="flex min-h-16 items-stretch gap-2">
    <div v-if="!row" class="flex flex-1 items-center rounded-xl bg-surface-container px-4 text-xl font-semibold">اولین فرش را بزنید: شماره، طول، عرض</div>
    <template v-else>
      <div
        :key="saved ? saved.ids.join() + title : row.id"
        class="flex min-w-0 flex-1 items-center gap-2 rounded-xl border-2 px-3"
        :class="isNew ? 'bd-flash border-success bg-surface-container-lowest' : 'border-outline-variant bg-surface-container-low'"
      >
        <Icon v-if="isNew" name="check" class="!h-8 !w-8 text-success" />
        <div class="min-w-0 flex-1 leading-snug" aria-live="polite" aria-atomic="true">
          <p class="truncate text-lg">
            <span :class="isNew ? 'font-bold text-success' : 'text-on-surface-variant'">{{ title }}</span>
            <b class="ms-2 text-2xl">{{ faSerial(row.serial) }}</b>
            <span v-if="bale" class="ms-2 text-on-surface-variant">{{ bale }}</span>
          </p>
          <p class="truncate text-base text-on-surface-variant">
            <b class="text-on-surface">{{ faSize(row) }}</b> · {{ faArea(rowArea(row)) }} متر<template v-if="row.prevNo"> · قبلی: {{ fa(row.prevNo) }}</template><template v-if="shortSpec(row.spec)"> · {{ shortSpec(row.spec) }}</template>
          </p>
        </div>
        <PhotoButton v-if="photos" class="h-13 w-13" :count="row.photos?.length ?? 0" :of="`فرش ${faSerial(row.serial)}`" @click="emit('openPhotos', { kind: 'row', id: row.id })" />
        <button type="button" class="flex h-13 shrink-0 items-center gap-2 rounded-xl bg-surface-container-high px-3 text-lg font-semibold active:bg-surface-container-highest" @click="emit('edit', row.id)">
          <Icon name="edit" />ویرایش
        </button>
      </div>
      <button
        type="button"
        class="flex w-44 shrink-0 min-[1200px]:w-51 flex-col items-center justify-center rounded-xl border-2 leading-tight"
        :class="repeatBlock ? 'border-outline-variant bg-surface-container text-on-surface-variant !opacity-100' : 'border-primary bg-surface-container-lowest text-primary active:bg-secondary-container'"
        :aria-disabled="repeatBlock !== null"
        @click="emit('repeat')"
      >
        <span class="flex items-center gap-2 text-lg font-bold"><Icon name="copy" class="max-[1199px]:hidden" />یکی دیگر مثل قبلی</span>
        <span class="text-base">{{ repeatNote }}</span>
      </button>
    </template>
  </div>
</template>
