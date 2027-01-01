<script setup lang="ts">
/** تعداد: یک فرش، یا چند تختهٔ عین هم؛ انتخاب «دسته‌ای یا جدا» فقط وقتی معنا دارد دیده می‌شود. */
import Icon from './Icon.vue'
import { fa, faSerial } from '../composables/fa'
import type { Entry } from '../composables/useEntry'
import type { AddMode } from '../model'

const props = defineProps<{ entry: Entry }>()
const { draft, active, fresh, problem, editing, qty, lotSerial } = props.entry

const QUICK = [5, 10, 24, 50]
const step = 'flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border-2 border-outline bg-surface-container-lowest active:bg-secondary-container'
const choices = (): { mode: AddMode; title: string; detail: string }[] => [
  { mode: 'lot', title: 'یک دسته', detail: lotSerial.value ? faSerial(lotSerial.value) : `${fa(qty.value)} تخته` },
  { mode: 'separate', title: 'جدا جدا', detail: `${fa(qty.value)} ردیف` },
]
</script>

<template>
  <div class="relative flex flex-col gap-2" role="group" aria-label="تعداد">
    <div class="flex items-center gap-2">
      <span class="text-lg font-semibold text-on-surface-variant">تعداد</span>
      <button type="button" :class="step" aria-label="یکی کمتر" :disabled="qty <= 1" @click="entry.setQty(qty - 1)"><Icon name="minus" /></button>
      <button
        type="button"
        class="h-14 min-w-0 flex-1 rounded-xl border-[3px] bg-surface-container-lowest text-3xl leading-none font-bold"
        :class="problem?.field === 'qty' ? 'border-error' : active === 'qty' ? 'border-primary' : 'border-outline-variant'"
        :aria-label="`تعداد ${fa(draft.qty)}؛ برای زدن عدد لمس کنید`"
        @click="entry.focus('qty')"
      >
        <span class="rounded-md px-1" :class="{ 'bg-secondary-container': active === 'qty' && fresh }">{{ fa(draft.qty) || '…' }}</span>
      </button>
      <button type="button" :class="step" aria-label="یکی بیشتر" @click="entry.setQty(qty + 1)"><Icon name="plus" /></button>
    </div>

    <div v-if="qty <= 1 || editing" class="grid grid-cols-4 gap-2">
      <button
        v-for="n in QUICK"
        :key="n"
        type="button"
        class="h-12 rounded-xl border border-outline-variant bg-surface-container-low text-xl font-semibold active:bg-secondary-container"
        :aria-label="`${fa(n)} تخته`"
        @click="entry.setQty(n)"
      >
        {{ fa(n) }}
      </button>
    </div>
    <div v-else class="grid grid-cols-2 gap-2" role="radiogroup" aria-label="چند تخته چطور ثبت شود">
      <button
        v-for="c in choices()"
        :key="c.mode"
        type="button"
        role="radio"
        :aria-checked="draft.mode === c.mode"
        class="flex min-h-[var(--bd-choice)] flex-col items-center justify-center rounded-xl border-2 px-1 leading-tight"
        :class="draft.mode === c.mode ? 'border-primary bg-secondary-container font-bold' : 'border-outline-variant bg-surface-container-lowest'"
        @click="entry.setMode(c.mode)"
      >
        <span class="text-base">{{ c.title }}</span>
        <span class="text-base">{{ c.detail }}</span>
      </button>
    </div>

    <p v-if="problem?.field === 'qty'" role="alert" class="absolute inset-x-0 top-16 z-20 rounded-xl bg-error p-3 text-lg font-semibold text-on-error shadow-lg">{{ fa(problem.message) }}</p>
  </div>
</template>
