<script setup lang="ts">
import { computed } from 'vue'
import Icon from './Icon.vue'
import { docTotals, type BaleDoc } from '../model'
import type { SaveState } from '../session'
import { faJalaliLong } from '@/lib/jalali'
import { fa, faArea } from '../composables/fa'

const props = defineProps<{ doc: BaleDoc; saveState: SaveState; undoLabel: string | null; redoLabel: string | null }>()
const emit = defineEmits<{ notebooks: []; finish: []; undo: []; redo: [] }>()
const totals = computed(() => docTotals(props.doc))
const button = 'flex h-14 shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-lg font-bold'
</script>

<template>
  <header class="flex shrink-0 items-center gap-2 border-b border-outline-variant bg-surface-container-lowest px-3 py-2">
    <button type="button" :class="button" class="min-w-0 !shrink bg-surface-container active:bg-surface-container-highest" aria-label="دفترها" @click="emit('notebooks')">
      <Icon name="menu" />
      <span class="min-w-0 text-start leading-tight">
        <span class="block truncate">{{ doc.title || 'دفترها' }}</span>
        <span class="block truncate text-base font-normal">{{ faJalaliLong(doc.date) }}</span>
      </span>
    </button>
    <p class="min-w-0 flex-1 px-1 text-center leading-tight">
      <span class="block truncate text-lg"><b class="text-xl">{{ fa(totals.bales) }}</b> عدل · <b class="text-xl">{{ fa(totals.pieces) }}</b> تخته · <b class="text-xl">{{ faArea(totals.area) }}</b> متر</span>
      <span class="text-base" :class="saveState === 'error' ? 'font-bold text-error' : saveState === 'saved' ? 'text-success' : 'text-on-surface-variant'">{{
        saveState === 'saved' ? 'ذخیره شد' : saveState === 'saving' ? 'در حال ذخیره…' : 'ذخیره نشد'
      }}</span>
    </p>
    <button type="button" :class="button" class="w-44 !justify-start border-2 border-outline bg-surface-container-lowest active:bg-secondary-container" :disabled="!undoLabel" @click="emit('undo')">
      <Icon name="undo" />
      <span class="min-w-0 text-start leading-tight"><span class="block">برگردان</span><span v-if="undoLabel" class="block truncate text-base font-normal">{{ undoLabel }}</span></span>
    </button>
    <button type="button" :class="button" class="border-2 border-outline-variant active:bg-secondary-container" :disabled="!redoLabel" :aria-label="redoLabel ? `دوباره: ${redoLabel}` : 'دوباره'" @click="emit('redo')">
      <Icon name="undo" class="-scale-x-100" />
    </button>
    <button type="button" :class="button" class="bg-tertiary text-on-tertiary active:opacity-80" @click="emit('finish')"><Icon name="spreadsheet" />پایان کار</button>
  </header>
</template>
