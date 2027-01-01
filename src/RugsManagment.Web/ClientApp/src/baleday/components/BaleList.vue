<script setup lang="ts">
/** عدل جاری: تازه‌ترین بالا، پر بودنش با کلمه، و حالت «انتخاب چندتا» برای کارهای گروهی. */
import { computed, nextTick, useTemplateRef, watch } from 'vue'
import Icon from './Icon.vue'
import PhotoButton from './PhotoButton.vue'
import CameraIcon from './photos/CameraIcon.vue'
import { baleLoad, currentBale, totalsOf, type BaleDoc, type PhotoTarget } from '../model'
import { fa, faArea, faSerial, faSize, faTarget, rowArea, shortSpec } from '../composables/fa'
import { BAR_SPAN, LOAD_BAR, LOAD_TEXT, LOAD_WORD, barWidth } from './load'

const props = defineProps<{
  doc: BaleDoc
  /** ردیف‌هایی که تازه نوشته شده‌اند */
  savedIds: readonly string[]
  editingId: string | null
  selecting: boolean
  selected: ReadonlySet<string>
  /** جای ذخیرهٔ عکس هست */
  photos: boolean
}>()
const emit = defineEmits<{
  open: [rowId: string]
  next: []
  removeBale: []
  selecting: [on: boolean]
  select: [ids: Set<string>]
  bulk: [action: 'move' | 'spec' | 'remove']
  openPhotos: [target: PhotoTarget]
}>()

const bale = computed(() => currentBale(props.doc))
const totals = computed(() => totalsOf(bale.value.rows))
const load = computed(() => baleLoad(totals.value.area, props.doc.targetM2))
const rows = computed(() => bale.value.rows.slice().reverse())
const allSelected = computed(() => rows.value.length > 0 && rows.value.every((r) => props.selected.has(r.id)))

function tap(id: string) {
  if (!props.selecting) return emit('open', id)
  const next = new Set(props.selected)
  if (!next.delete(id)) next.add(id)
  emit('select', next)
}

const list = useTemplateRef('list')
const showRow = (id: string) => void nextTick(() => list.value?.querySelector(`[data-row="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' }))
watch(() => props.savedIds, (ids) => ids.length > 0 && showRow(ids[ids.length - 1]))
watch(() => props.editingId, (id) => id && showRow(id))

const bulk = 'flex h-16 min-w-0 items-center justify-center gap-2 rounded-xl text-lg font-bold active:opacity-80'
</script>

<template>
  <section class="flex min-h-0 flex-col rounded-2xl border-2 border-outline-variant bg-surface-container-lowest" aria-label="عدل جاری">
    <header class="shrink-0 border-b border-outline-variant p-3">
      <div class="flex items-center gap-3">
        <div class="min-w-0 flex-1 leading-tight">
          <h1 class="truncate text-3xl font-bold">عدل {{ fa(bale.number) }}</h1>
          <p class="text-xl">{{ fa(totals.pieces) }} تخته</p>
        </div>
        <button v-if="doc.bales.length > 1 || rows.length > 0" type="button" class="flex h-14 w-14 items-center justify-center rounded-xl text-on-surface-variant active:bg-error-container" :aria-label="`حذف عدل ${fa(bale.number)}`" @click="emit('removeBale')"><Icon name="trash" /></button>
        <button
          type="button"
          class="flex h-16 shrink-0 items-center gap-2 rounded-xl border-[3px] border-primary px-5 text-2xl font-bold active:opacity-80"
          :class="load === 'full' || load === 'over' ? 'bg-primary text-on-primary' : 'bg-surface-container-lowest text-primary'"
          @click="emit('next')"
        >
          عدل بعدی<Icon name="chevron-left" />
        </button>
      </div>
      <div class="mt-2 flex items-baseline justify-between gap-2 text-lg">
        <span><b class="text-2xl">{{ faArea(totals.area) }}</b> از {{ faTarget(doc.targetM2) }} متر</span>
        <b class="text-xl" :class="LOAD_TEXT[load]">{{ LOAD_WORD[load] }}</b>
      </div>
      <div class="relative mt-1 h-4 overflow-hidden rounded-full bg-surface-container-highest" aria-hidden="true">
        <i class="block h-full rounded-full transition-[width] duration-300" :class="LOAD_BAR[load]" :style="{ width: barWidth(totals.area, doc.targetM2) }" />
        <i class="absolute inset-y-0 w-1 bg-on-surface" :style="{ insetInlineStart: `${100 / BAR_SPAN}%` }" />
      </div>
    </header>

    <div v-if="rows.length > 1 || selecting || photos" class="flex shrink-0 items-center justify-between gap-2 border-b border-outline-variant px-3 py-1">
      <span class="text-lg text-on-surface-variant">{{ selecting ? `${fa(selected.size)} ردیف انتخاب شد` : `${fa(rows.length)} ردیف` }}</span>
      <div class="flex gap-2">
        <button v-if="selecting" type="button" class="h-12 rounded-xl px-4 text-lg font-semibold active:bg-surface-container" @click="emit('select', allSelected ? new Set() : new Set(rows.map((r) => r.id)))">{{ allSelected ? 'هیچ‌کدام' : 'همه' }}</button>
        <button v-else-if="photos" type="button" class="flex h-12 items-center gap-2 rounded-xl bg-surface-container px-3 text-lg font-semibold active:bg-surface-container-highest" @click="emit('openPhotos', { kind: 'bale', id: bale.id })">
          <CameraIcon />عکس عدل<b v-if="bale.photos?.length" class="min-w-6 rounded-full bg-primary px-1 text-center text-base leading-6 text-on-primary">{{ fa(bale.photos.length) }}</b>
        </button>
        <button v-if="rows.length > 1 || selecting" type="button" class="flex h-12 items-center gap-2 rounded-xl px-4 text-lg font-semibold active:bg-surface-container-highest" :class="selecting ? 'bg-tertiary text-on-tertiary' : 'bg-surface-container'" @click="emit('selecting', !selecting)">
          {{ selecting ? 'تمام' : 'انتخاب چندتا' }}
        </button>
      </div>
    </div>

    <ul ref="list" class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <li v-if="rows.length === 0" class="p-6 text-center text-xl leading-loose text-on-surface-variant">این عدل هنوز خالی است.<br />هر فرشی ثبت شود همین‌جا می‌آید.</li>
      <li v-for="r in rows" :key="r.id" :data-row="r.id" class="flex border-b border-outline-variant">
        <button
          type="button"
          class="flex min-h-[var(--bd-row)] min-w-0 flex-1 items-center gap-3 px-3 py-1 text-start leading-snug active:bg-surface-container-high"
          :class="[
            r.id === editingId ? 'bg-tertiary text-on-tertiary' : selected.has(r.id) ? 'bg-secondary-container' : '',
            savedIds.includes(r.id) && !selecting ? 'bd-flash' : '',
          ]"
          :aria-pressed="selecting ? selected.has(r.id) : undefined"
          @click="tap(r.id)"
        >
          <span v-if="selecting" class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-[3px]" :class="selected.has(r.id) ? 'border-primary bg-primary text-on-primary' : 'border-outline'"><Icon v-if="selected.has(r.id)" name="check" /></span>
          <span class="min-w-0 flex-1">
            <span class="flex flex-wrap items-baseline gap-x-3">
              <b class="text-2xl">{{ faSerial(r.serial) }}</b>
              <b v-if="r.qty > 1" class="rounded-lg bg-primary px-2 text-base text-on-primary">{{ fa(r.qty) }} تخته</b>
            </span>
            <span v-if="shortSpec(r.spec)" class="block truncate text-base opacity-80">{{ shortSpec(r.spec) }}</span>
            <span v-if="r.prevNo" class="block truncate text-base opacity-80">قبلی: {{ fa(r.prevNo) }}</span>
          </span>
          <span class="shrink-0 text-end">
            <span class="block text-xl font-semibold">{{ faSize(r) }}</span>
            <span class="block text-base opacity-80">{{ faArea(rowArea(r)) }} متر</span>
          </span>
        </button>
        <PhotoButton v-if="photos && !selecting" class="my-1 w-13" :count="r.photos?.length ?? 0" :of="`فرش ${faSerial(r.serial)}`" @click="emit('openPhotos', { kind: 'row', id: r.id })" />
      </li>
    </ul>

    <footer v-if="selecting" class="grid shrink-0 grid-cols-3 gap-2 border-t border-outline-variant p-2">
      <button type="button" :class="bulk" class="bg-tertiary text-on-tertiary" :disabled="selected.size === 0" @click="emit('bulk', 'move')"><Icon name="move" />عدل دیگر</button>
      <button type="button" :class="bulk" class="bg-tertiary text-on-tertiary" :disabled="selected.size === 0" @click="emit('bulk', 'spec')"><Icon name="edit" />مشخصات</button>
      <button type="button" :class="bulk" class="border-2 border-error text-error" :disabled="selected.size === 0" @click="emit('bulk', 'remove')"><Icon name="trash" />حذف</button>
    </footer>
  </section>
</template>
