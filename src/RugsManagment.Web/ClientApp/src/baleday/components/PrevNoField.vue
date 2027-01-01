<script setup lang="ts">
/**
 * «شمارهٔ قبلی»: شمارهٔ فرش در پرونده‌های قدیمی. عمداً دور از «شماره»، کوچک‌تر و کم‌رنگ‌تر است تا این دو جای هم زده نشوند،
 * و سر راه «بعدی» هم نیست. رقم‌ها از همان صفحه‌کلید روی صفحه می‌آیند؛ برای حرف، «حروف» صفحه‌کلید لمسی ویندوز را می‌آورد
 * که نصف صفحه را می‌گیرد و برای همین خودش باز نمی‌شود.
 */
import { nextTick, ref, useId, useTemplateRef, watch } from 'vue'
import { fa } from '../composables/fa'

const props = defineProps<{ value: string; active: boolean; fresh: boolean; focusTick: number }>()
const emit = defineEmits<{ focus: []; text: [value: string] }>()

const input = useTemplateRef('input')
const id = useId()
const letters = ref(false)

watch(
  () => [props.active, props.focusTick] as const,
  ([active]) => {
    if (active) void nextTick(() => input.value?.focus({ preventScroll: true }))
    else letters.value = false
  },
  { immediate: true },
)

async function openLetters() {
  letters.value = true
  // ویندوز صفحه‌کلیدش را فقط موقع گرفتن فوکوس نشان می‌دهد
  input.value?.blur()
  await nextTick()
  input.value?.focus({ preventScroll: true })
}

function onInput(e: Event) {
  const el = e.target as HTMLInputElement
  emit('text', el.value)
  void nextTick(() => (el.value = fa(props.value)))
}
</script>

<template>
  <div
    class="flex h-12 shrink-0 cursor-text items-center gap-2 overflow-hidden rounded-xl border-2 ps-3"
    :class="active ? 'border-primary bg-surface-container-lowest' : value ? 'border-outline bg-surface-container-lowest' : 'border-dashed border-outline bg-transparent'"
    @pointerdown.prevent="emit('focus')"
    @mousedown.prevent
  >
    <label :for="id" class="shrink-0 text-base" :class="active ? 'font-semibold text-primary' : 'text-on-surface-variant'">شمارهٔ قبلی</label>
    <input
      :id="id"
      ref="input"
      class="h-full min-w-0 flex-1 bg-transparent pe-3 text-right text-xl [unicode-bidi:plaintext] font-semibold outline-none"
      :class="{ 'bd-replace-line': active && fresh && value }"
      type="text"
      :inputmode="letters ? 'text' : 'none'"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      :placeholder="active ? '' : 'اختیاری'"
      :value="fa(value)"
      @focus="!active && emit('focus')"
      @input="onInput"
    />
    <button v-if="active && !letters" type="button" class="h-full shrink-0 bg-surface-container-high px-3 text-base font-semibold active:bg-surface-container-highest" @pointerdown.stop @click="openLetters">حروف</button>
  </div>
</template>
