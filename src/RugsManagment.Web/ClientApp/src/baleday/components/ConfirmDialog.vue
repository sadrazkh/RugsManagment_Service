<script setup lang="ts">
import BaseDialog from './BaseDialog.vue'

defineProps<{ title: string; text: string; confirm: string }>()
const emit = defineEmits<{ confirm: []; close: [] }>()
</script>

<template>
  <BaseDialog :title="title" class="!max-w-xl" @close="emit('close')">
    <p class="text-xl leading-loose">{{ text }}</p>
    <div class="mt-5 grid grid-cols-2 gap-3">
      <button type="button" class="h-16 rounded-xl bg-error text-xl font-bold text-on-error active:opacity-80" @click="emit('confirm')">{{ confirm }}</button>
      <button type="button" autofocus class="h-16 rounded-xl border-2 border-outline text-xl font-semibold active:bg-surface-container" @click="emit('close')">نه، بماند</button>
    </div>
  </BaseDialog>
</template>
