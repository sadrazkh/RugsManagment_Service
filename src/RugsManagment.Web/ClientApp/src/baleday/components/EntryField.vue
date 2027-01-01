<script setup lang="ts">
/**
 * یک خانهٔ بزرگ ورود. ورودی واقعی است (فوکوس، صفحه‌خوان، چسباندن) ولی `inputmode="none"` دارد تا صفحه‌کلید لمسی ویندوز
 * نصف صفحه را نگیرد؛ کلیدهای واقعی را Workbench می‌گیرد و اینجا فقط نتیجه دیده می‌شود.
 */
import { nextTick, useId, useTemplateRef, watch } from 'vue'
import Icon from './Icon.vue'
import { fa } from '../composables/fa'

const props = defineProps<{
  label: string
  value: string
  active: boolean
  fresh: boolean
  hint: string
  warn?: boolean
  error: string | null
  /** لبهٔ پیام طوری که از پنل ورود بیرون نزند */
  errorSpot: string
  /** با هر «برگرد به خانه» عوض می‌شود تا فوکوس واقعی هم برگردد */
  focusTick: number
}>()
const emit = defineEmits<{ focus: []; text: [value: string] }>()

const input = useTemplateRef('input')
const id = useId()

const shown = () => fa(props.value.replace(/^(\d+)\.(\d*)$/, '$1٫$2').replace(/ - /, ' تا '))

watch(
  () => [props.active, props.focusTick] as const,
  () => props.active && void nextTick(() => input.value?.focus({ preventScroll: true })),
  { immediate: true },
)

function onInput(e: Event) {
  const el = e.target as HTMLInputElement
  emit('text', el.value.replace(/ تا /, ' - '))
  void nextTick(() => (el.value = shown()))
}
</script>

<template>
  <div class="relative min-w-0">
    <div
      class="flex cursor-text flex-col rounded-xl border-[3px] px-3 py-1"
      :class="error ? 'border-error bg-error-container' : active ? 'border-primary bg-surface-container-lowest shadow-md' : 'border-outline-variant bg-surface-container-lowest'"
      @pointerdown.prevent="emit('focus')"
      @mousedown.prevent
    >
      <label :for="id" class="text-lg font-semibold" :class="active ? 'text-primary' : 'text-on-surface-variant'">{{ label }}</label>
      <div class="flex h-[calc(var(--bd-field)*1.35)] items-center overflow-hidden">
        <input
          :id="id"
          ref="input"
          class="bd-value leading-tight font-bold"
          :class="[{ 'bd-replace': active && fresh && value }, value.length > 7 ? 'text-[length:calc(var(--bd-field)*0.6)]' : 'text-[length:var(--bd-field)]']"
          type="text"
          inputmode="none"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          :value="shown()"
          :aria-invalid="error ? 'true' : undefined"
          :aria-describedby="`${id}-hint`"
          @focus="!active && emit('focus')"
          @input="onInput"
        />
      </div>
      <p :id="`${id}-hint`" class="h-7 truncate text-lg" :class="warn ? 'font-bold text-warning' : 'text-on-surface-variant'">{{ hint }}</p>
    </div>

    <!-- فقط روی ردیف مشخصات می‌افتد، نه روی صفحه‌کلید: جواب خطا زدن عدد تازه است -->
    <div
      v-if="error"
      :key="error"
      :class="errorSpot"
      role="alert"
      class="bd-shake absolute top-full z-20 mt-[var(--bd-gap)] flex min-h-16 w-max items-center gap-3 rounded-xl bg-error px-3 py-1.5 text-lg leading-snug font-semibold text-on-error shadow-lg"
    >
      <Icon name="warning" class="!h-8 !w-8" />
      <span>{{ error }}</span>
      <slot name="error" />
    </div>
  </div>
</template>
