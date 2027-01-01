<script setup lang="ts">
import BaseDialog from './BaseDialog.vue'
import Icon from './Icon.vue'
import { nextBaleNumber, totalsOf, type BaleDoc } from '../model'
import { fa, faArea } from '../composables/fa'

/** `from`: عدلی که همهٔ ردیف‌ها همین حالا در آن‌اند؛ رفتن به خودش معنا ندارد. */
defineProps<{ doc: BaleDoc; title: string; from: string | null }>()
const emit = defineEmits<{ pick: [target: string]; close: [] }>()
</script>

<template>
  <BaseDialog :title="title" @close="emit('close')">
    <div class="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
      <button type="button" class="flex min-h-20 items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary text-xl font-bold text-primary active:bg-secondary-container" @click="emit('pick', 'new')">
        <Icon name="plus" />عدل تازه ({{ fa(nextBaleNumber(doc)) }})
      </button>
      <template v-for="b in doc.bales" :key="b.id">
        <button v-if="b.id !== from" type="button" class="min-h-20 rounded-xl border-2 border-outline-variant bg-surface-container-lowest leading-snug active:bg-secondary-container" @click="emit('pick', b.id)">
          <b class="block text-2xl">عدل {{ fa(b.number) }}</b>
          <span class="text-base">{{ b.rows.length ? `${fa(totalsOf(b.rows).pieces)} تخته، ${faArea(totalsOf(b.rows).area)} متر` : 'خالی' }}</span>
        </button>
      </template>
    </div>
  </BaseDialog>
</template>
