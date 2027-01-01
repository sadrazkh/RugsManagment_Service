<script setup lang="ts">
/**
 * پنجره روی `<dialog>` خودِ مرورگر: فوکوس داخلش می‌ماند، Esc می‌بندد و پشتش بی‌کار می‌شود، بی هیچ کد اضافه.
 * `screen` تمام صفحه است (دفترها، پایان کار).
 */
import { nextTick, onMounted, useId, useTemplateRef } from 'vue'
import Icon from './Icon.vue'

defineProps<{ title: string; screen?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const el = useTemplateRef('el')
const titleId = useId()

onMounted(() => el.value?.showModal())

// مرورگر با چند Esc پشت هم پنجره را بی `cancel` می‌بندد؛ بی این، صفحه گمان می‌کرد هنوز باز است و دیگر باز نمی‌شد.
// اگر والد با این خبر نبستش (کار نیمه‌تمام)، دوباره باز می‌شود تا صفحه و حالتش یکی بمانند.
async function closedByBrowser() {
  emit('close')
  await nextTick()
  if (el.value?.isConnected && !el.value.open) el.value.showModal()
}

/** لمس بیرون پنجره یعنی انصراف */
function backdrop(e: MouseEvent) {
  if (e.target === el.value) emit('close')
}
</script>

<template>
  <dialog
    ref="el"
    :class="screen ? 'bd-screen' : 'bd-dialog w-full'"
    :aria-labelledby="titleId"
    @cancel.self.prevent="emit('close')"
    @close.self="closedByBrowser"
    @click="backdrop"
  >
    <div class="flex flex-col" :class="screen ? 'h-full' : 'max-h-[calc(100dvh-1.5rem)]'">
      <header class="flex shrink-0 items-center gap-3 border-b border-outline-variant px-4 py-2">
        <!-- فوکوس اول روی عنوان است، نه حلقهٔ پررنگ دور «بستن» -->
        <h2 :id="titleId" tabindex="-1" autofocus class="min-w-0 flex-1 text-2xl font-bold !outline-none">{{ title }}</h2>
        <slot name="header" />
        <button
          type="button"
          class="flex h-14 items-center gap-2 rounded-xl bg-surface-container-high px-5 text-lg font-semibold active:bg-surface-container-highest"
          @click="emit('close')"
        >
          <Icon name="close" />{{ screen ? 'برگشت به کار' : 'بستن' }}
        </button>
      </header>
      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4"><slot /></div>
    </div>
  </dialog>
</template>
