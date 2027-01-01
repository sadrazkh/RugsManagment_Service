<script setup lang="ts">
/** مشخصات فعلی که روی فرش‌های بعدی هم می‌ماند؛ هر کدام با یک لمس باز می‌شود. */
import { SPEC_FIELDS, SPEC_LABELS, type RugSpec, type SpecField } from '../model'
import { swatchOf } from './swatches'

defineProps<{ spec: RugSpec }>()
const emit = defineEmits<{ open: [field: SpecField] }>()
</script>

<template>
  <div class="grid grid-cols-5 gap-2" role="group" aria-label="مشخصات فرش">
    <button
      v-for="f in SPEC_FIELDS"
      :key="f"
      type="button"
      class="flex h-[var(--bd-chip)] min-w-0 flex-col items-center justify-center rounded-xl border-2 px-1 leading-tight active:bg-secondary-container"
      :class="spec[f] ? 'border-outline bg-surface-container-lowest' : 'border-dashed border-outline bg-surface-container-low'"
      @click="emit('open', f)"
    >
      <span class="text-base text-on-surface-variant">{{ SPEC_LABELS[f] }}</span>
      <span class="flex max-w-full items-center gap-1.5 text-xl font-bold" :class="{ 'font-normal text-on-surface-variant': !spec[f] }">
        <i v-if="swatchOf(spec[f])" class="h-4 w-4 shrink-0 rounded-full border border-outline" :style="{ background: swatchOf(spec[f])! }" />
        <span class="truncate">{{ spec[f] || 'نگفته' }}</span>
      </span>
    </button>
  </div>
</template>
