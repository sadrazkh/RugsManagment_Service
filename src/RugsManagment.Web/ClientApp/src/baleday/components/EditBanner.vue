<script setup lang="ts">
import Icon from './Icon.vue'
import { fa, faSerial } from '../composables/fa'
import type { BaleEntry, RugRow } from '../model'

defineProps<{ row: RugRow; bale: BaleEntry }>()
const emit = defineEmits<{ cancel: []; remove: []; move: [] }>()

const button = 'flex h-14 shrink-0 items-center gap-2 rounded-xl bg-surface-container-lowest px-4 text-lg font-semibold active:bg-surface-container-high'
</script>

<template>
  <div class="flex min-h-16 items-center gap-2 rounded-xl bg-tertiary px-3 text-on-tertiary" role="status">
    <Icon name="edit" class="!h-7 !w-7" />
    <p class="min-w-0 flex-1 leading-tight">
      <b class="block truncate text-xl">ویرایش {{ faSerial(row.serial) }}</b><span class="text-lg">در عدل {{ fa(bale.number) }}</span>
    </p>
    <button type="button" :class="button" class="text-error" @click="emit('remove')"><Icon name="trash" />حذف</button>
    <button type="button" :class="button" class="text-on-surface" @click="emit('move')"><Icon name="move" />عدل دیگر</button>
    <button type="button" :class="button" class="text-on-surface" @click="emit('cancel')"><Icon name="close" />انصراف</button>
  </div>
</template>
