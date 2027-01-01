<script setup lang="ts">
import Icon from './Icon.vue'

defineProps<{ text: string; undo: boolean }>()
const emit = defineEmits<{ undo: []; close: [] }>()
</script>

<template>
  <div class="mx-auto flex w-fit max-w-full items-center gap-2 rounded-2xl bg-tertiary py-2 ps-4 pe-2 text-on-tertiary shadow-xl">
    <span class="min-w-0 flex-1 text-lg leading-snug font-semibold">{{ text }}</span>
    <button v-if="undo" type="button" class="flex h-14 shrink-0 items-center gap-2 rounded-xl bg-surface-container-lowest px-5 text-xl font-bold text-tertiary active:opacity-80" @click="emit('undo')"><Icon name="undo" />برگردان</button>
    <button type="button" class="flex h-14 w-12 shrink-0 items-center justify-center rounded-xl active:bg-tertiary-container" aria-label="بستن" @click="emit('close')"><Icon name="close" /></button>
  </div>
</template>
