<script setup lang="ts">
/** پنل ورود: خانه‌ها، مشخصات ماندگار، صفحه‌کلید عددی و «ثبت». حالت‌هایش در `useEntry` است؛ اینجا فقط چیدن است. */
import { computed, ref } from 'vue'
import EditBanner from './EditBanner.vue'
import EntryField from './EntryField.vue'
import Keypad from './Keypad.vue'
import LastEntry from './LastEntry.vue'
import PrevNoField from './PrevNoField.vue'
import QtyBox from './QtyBox.vue'
import SpecChips from './SpecChips.vue'
import { fa, faArea, faMeters } from '../composables/fa'
import type { Entry, EntryField as Field } from '../composables/useEntry'
import type { BaleDoc, PhotoTarget, SpecField } from '../model'

const props = defineProps<{ entry: Entry; doc: BaleDoc; photos: boolean }>()
const emit = defineEmits<{ edit: [rowId: string]; cancel: []; remove: [rowId: string]; move: [rowId: string]; spec: [field: SpecField]; goto: [rowId: string]; openPhotos: [target: PhotoTarget] }>()
const { draft, active, fresh, problem, editing, serialText, lengthCm, widthCm, qty, area, nextField } = props.entry

const tick = ref(0)
function focus(field: Field) {
  props.entry.focus(field)
  tick.value++
}

const SMALL_CM = 30
const LARGE_CM = 700

/** آنچه فهمیده شد، کنار آنچه زده شد: «۲۰۸» یعنی «۲٫۰۸ متر». اندازهٔ عجیب فقط پرسیده می‌شود، جلویش گرفته نمی‌شود. */
function sizeHint(text: string, cm: number | null): { text: string; warn: boolean } {
  if (!text) return { text: '', warn: false }
  if (cm === null) return text.length >= 4 ? { text: 'اندازه نیست', warn: true } : { text: '…', warn: false }
  if (cm < SMALL_CM) return { text: `فقط ${fa(cm)} سانت؟`, warn: true }
  return cm > LARGE_CM ? { text: `${faMeters(cm)} متر؟`, warn: true } : { text: `${faMeters(cm)} متر`, warn: false }
}

const lengthHint = computed(() => sizeHint(draft.value.length, lengthCm.value))
const widthHint = computed(() => sizeHint(draft.value.width, widthCm.value))
const serialHint = computed(() => (draft.value.serial === null && serialText.value ? 'شمارهٔ بعدی' : ''))

const errorOf = (field: Field) => (problem.value?.field === field ? fa(problem.value.message) : null)
const submitLabel = computed(() => (editing.value ? 'ذخیره' : qty.value > 1 ? `ثبت ${fa(qty.value)} تخته` : 'ثبت'))
const special = computed(() => (active.value === 'serial' ? 'تا' : active.value === 'qty' ? null : active.value === 'prevNo' ? '/' : '٫'))
</script>

<template>
  <section class="bd-entry rounded-2xl border-2" :class="editing ? 'border-tertiary bg-surface-container-high' : 'border-outline-variant bg-surface-container-low'" aria-label="ورود فرش">
    <EditBanner v-if="editing" :row="editing.row" :bale="editing.bale" @cancel="emit('cancel')" @remove="emit('remove', editing.row.id)" @move="emit('move', editing.row.id)" />
    <LastEntry v-else :entry="entry" :doc="doc" :photos="photos" @open-photos="emit('openPhotos', $event)" @edit="emit('edit', $event)" @repeat="entry.repeatLast()" />

    <div class="grid grid-cols-[1.15fr_1fr_1fr_0.85fr] gap-2">
      <EntryField
        label="شماره"
        :value="serialText"
        :active="active === 'serial'"
        :fresh="fresh"
        :hint="serialHint"
        :error="errorOf('serial')"
        error-spot="start-0 max-w-[35rem]"
        :focus-tick="tick"
        @focus="focus('serial')"
        @text="entry.setText('serial', $event)"
      >
        <template #error>
          <button v-if="problem?.conflictRowId" type="button" class="h-13 shrink-0 rounded-lg bg-surface-container-lowest px-4 text-lg font-bold text-error active:opacity-80" @click="emit('goto', problem.conflictRowId)">
            نشانم بده
          </button>
        </template>
      </EntryField>
      <EntryField
        label="طول"
        :value="draft.length"
        :active="active === 'length'"
        :fresh="fresh"
        :hint="lengthHint.text"
        :warn="lengthHint.warn"
        :error="errorOf('length')"
        error-spot="start-0 max-w-[25rem]"
        :focus-tick="tick"
        @focus="focus('length')"
        @text="entry.setText('length', $event)"
      >
        <template #error>
          <button v-if="problem?.serialGuess" type="button" class="h-13 shrink-0 rounded-lg bg-surface-container-lowest px-4 text-lg font-bold text-error active:opacity-80" @click="entry.useAsSerial()">بگذار در شماره</button>
        </template>
      </EntryField>
      <EntryField
        label="عرض"
        :value="draft.width"
        :active="active === 'width'"
        :fresh="fresh"
        :hint="widthHint.text"
        :warn="widthHint.warn"
        :error="errorOf('width')"
        error-spot="end-0 max-w-[27rem]"
        :focus-tick="tick"
        @focus="focus('width')"
        @text="entry.setText('width', $event)"
      >
        <template #error>
          <button v-if="problem?.serialGuess" type="button" class="h-13 shrink-0 rounded-lg bg-surface-container-lowest px-4 text-lg font-bold text-error active:opacity-80" @click="entry.useAsSerial()">بگذار در شماره</button>
        </template>
      </EntryField>
      <div class="flex min-w-0 flex-col items-center justify-center rounded-xl bg-surface-container px-1 text-center" aria-live="off">
        <span class="text-lg text-on-surface-variant">مساحت</span>
        <b class="text-3xl" :class="{ 'text-on-surface-variant': area === null }">{{ area === null ? '—' : faArea(area * Math.max(1, qty)) }}</b>
        <span class="text-base text-on-surface-variant">{{ area !== null && qty > 1 ? `${fa(qty)} تا ${faArea(area)}` : 'متر مربع' }}</span>
      </div>
    </div>

    <SpecChips :spec="draft.spec" @open="emit('spec', $event)" />

    <div class="bd-pad">
      <Keypad
        :special="special"
        :action="nextField ? 'بعدی' : editing ? 'ذخیره' : 'ثبت'"
        :submit="!nextField"
        @type="entry.type($event)"
        @backspace="entry.backspace()"
        @clear="entry.clear()"
        @action="entry.next()"
      />
      <div class="flex min-h-0 flex-col gap-2">
        <QtyBox :entry="entry" />
        <PrevNoField :value="draft.prevNo" :active="active === 'prevNo'" :fresh="fresh" :focus-tick="tick" @focus="focus('prevNo')" @text="entry.setText('prevNo', $event)" />
        <button
          type="button"
          class="min-h-16 flex-1 rounded-2xl px-2 text-3xl leading-tight font-bold shadow-md active:opacity-80"
          :class="editing ? 'bg-tertiary text-on-tertiary' : 'bg-primary text-on-primary'"
          @click="entry.submit()"
        >
          {{ submitLabel }}
        </button>
      </div>
    </div>
  </section>
</template>
