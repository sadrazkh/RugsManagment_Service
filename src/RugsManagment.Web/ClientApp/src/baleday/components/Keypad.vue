<script setup lang="ts">
/**
 * صفحه‌کلید عددی. کلیدها با `pointerdown` کار می‌کنند نه `click`: کسی که تند می‌زند انگشت دوم را پیش از برداشتن اولی
 * می‌گذارد و مرورگر آن click را دور می‌اندازد. click فقط برای Enter/Space روی کلید (detail صفر) می‌ماند.
 */
import Icon from './Icon.vue'
import { fa } from '../composables/fa'

defineProps<{ special: '٫' | 'تا' | '/' | null; action: string; submit: boolean }>()
const emit = defineEmits<{ type: [text: string]; backspace: []; clear: []; action: [] }>()

const SPECIAL = {
  '٫': { text: '.', label: 'ممیز' },
  تا: { text: ' - ', label: 'تا، برای چند شمارهٔ پشت سر هم' },
  '/': { text: '/', label: 'خط کج' },
}

const press = (run: () => void) => ({
  pointerdown: (e: PointerEvent) => {
    if (e.button === 0) run()
  },
  click: (e: MouseEvent) => {
    if (e.detail === 0) run()
  },
})

const key = 'flex min-h-12 items-center justify-center rounded-xl border border-outline-variant bg-surface-container-lowest font-bold shadow-sm active:bg-secondary-container active:shadow-none'
</script>

<template>
  <div class="grid min-h-0 grid-cols-4 grid-rows-4 gap-2" dir="ltr" role="group" aria-label="صفحه‌کلید عددی" @mousedown.prevent @contextmenu.prevent>
    <template v-for="(row, r) in [[1, 2, 3], [4, 5, 6], [7, 8, 9]]" :key="r">
      <button v-for="n in row" :key="n" type="button" tabindex="-1" :class="key" class="text-4xl" v-on="press(() => emit('type', String(n)))">{{ fa(n) }}</button>
      <button v-if="r === 0" type="button" tabindex="-1" :class="key" aria-label="پاک کردن یک رقم" v-on="press(() => emit('backspace'))"><Icon name="arrow-left" class="!h-8 !w-8" /></button>
      <button v-if="r === 1" type="button" tabindex="-1" :class="key" class="text-xl" v-on="press(() => emit('clear'))">پاک</button>
      <button
        v-if="r === 2"
        type="button"
        tabindex="-1"
        class="row-span-2 flex items-center justify-center rounded-xl text-2xl font-bold shadow-sm active:opacity-80"
        :class="submit ? 'bg-primary text-on-primary' : 'bg-tertiary text-on-tertiary'"
        v-on="press(() => emit('action'))"
      >
        {{ action }}
      </button>
    </template>
    <button
      type="button"
      tabindex="-1"
      :class="key"
      class="text-3xl"
      :disabled="!special"
      :aria-label="SPECIAL[special ?? '٫'].label"
      v-on="press(() => special && emit('type', SPECIAL[special].text))"
    >
      {{ special ?? '٫' }}
    </button>
    <button type="button" tabindex="-1" :class="key" class="col-span-2 text-4xl" v-on="press(() => emit('type', '0'))">{{ fa(0) }}</button>
  </div>
</template>
