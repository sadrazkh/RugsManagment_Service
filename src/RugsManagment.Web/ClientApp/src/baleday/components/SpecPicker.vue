<script setup lang="ts">
/** جدول دکمه‌های یک مشخصه. «مورد دیگر» تنها جایی است که صفحه‌کلید لمسی خودِ ویندوز درست است. */
import { nextTick, ref, useTemplateRef } from 'vue'
import BaseDialog from './BaseDialog.vue'
import Icon from './Icon.vue'
import { SPEC_LABELS, type SpecField } from '../model'
import { swatchOf } from './swatches'

const props = defineProps<{
  field: SpecField
  /** null یعنی چند ردیف با مقدارهای جورواجور */
  current: string | null
  values: string[]
  /** رنگ متن، وقتی رنگ حاشیه انتخاب می‌شود */
  likeBackground?: string
  note?: string
}>()
const emit = defineEmits<{ pick: [value: string]; close: [] }>()

const typing = ref(false)
const text = ref('')
const input = useTemplateRef('input')

function other() {
  typing.value = true
  text.value = props.current ?? ''
  void nextTick(() => input.value?.focus())
}

function accept() {
  const value = text.value.trim()
  if (value) emit('pick', value)
}

const option = 'flex min-h-16 items-center justify-center gap-2 rounded-xl border-2 px-2 text-xl leading-tight active:bg-secondary-container'
</script>

<template>
  <BaseDialog :title="SPEC_LABELS[field]" @close="emit('close')">
    <p v-if="note" class="mb-3 text-lg text-on-surface-variant">{{ note }}</p>

    <form v-if="typing" class="flex gap-3" @submit.prevent="accept">
      <input
        ref="input"
        v-model="text"
        type="text"
        maxlength="200"
        autocomplete="off"
        :aria-label="SPEC_LABELS[field]"
        class="h-16 min-w-0 flex-1 rounded-xl border-[3px] border-primary bg-surface-container-lowest px-4 text-2xl font-semibold"
      />
      <button type="submit" class="h-16 rounded-xl bg-primary px-8 text-xl font-bold text-on-primary active:opacity-80" :disabled="!text.trim()">همین</button>
      <button type="button" class="h-16 rounded-xl border-2 border-outline px-6 text-xl" @click="typing = false">برگشت</button>
    </form>

    <div v-else class="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3">
      <button v-if="likeBackground" type="button" :class="option" class="border-tertiary bg-surface-container-low font-semibold" @click="emit('pick', likeBackground)">
        مثل متن ({{ likeBackground }})
      </button>
      <button
        v-for="v in values"
        :key="v"
        type="button"
        :class="[option, v === current ? 'border-primary bg-secondary-container font-bold' : 'border-outline-variant bg-surface-container-lowest font-semibold']"
        :aria-pressed="v === current"
        @click="emit('pick', v)"
      >
        <i v-if="swatchOf(v)" class="h-7 w-7 shrink-0 rounded-full border border-outline" :style="{ background: swatchOf(v)! }" />
        {{ v }}
      </button>
      <button type="button" :class="option" class="border-dashed border-outline font-semibold" @click="other"><Icon name="edit" />مورد دیگر…</button>
      <button v-if="current !== ''" type="button" :class="option" class="border-outline-variant text-on-surface-variant" @click="emit('pick', '')">خالی بماند</button>
    </div>
  </BaseDialog>
</template>
