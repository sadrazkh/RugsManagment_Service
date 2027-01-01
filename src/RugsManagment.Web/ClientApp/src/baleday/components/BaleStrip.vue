<script setup lang="ts">
/** همهٔ عدل‌ها در یک نوار؛ عدل جاری همیشه جلوی چشم می‌آید. */
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import { baleLoad, totalsOf, type BaleDoc, type BaleEntry } from '../model'
import { fa, faArea } from '../composables/fa'
import { LOAD_BAR, LOAD_WORD, barWidth } from './load'

const props = defineProps<{ doc: BaleDoc }>()
const emit = defineEmits<{ select: [baleId: string] }>()
const strip = useTemplateRef('strip')

const info = (b: BaleEntry) => {
  const t = totalsOf(b.rows)
  return { ...t, load: baleLoad(t.area, props.doc.targetM2) }
}

/**
 * بی حرکت نرم: پیمایش نرم با هر تغییر بعدی نیمه‌کاره می‌ماند و عدل جاری بیرون از دید می‌شد. با چرخاندن تبلت و بار اول هم
 * پهنای نوار عوض می‌شود، پس خود اندازه هم پاییده می‌شود.
 */
const reveal = () => strip.value?.querySelector('[aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'instant' })
watch(() => [props.doc.currentBaleId, props.doc.bales.length], reveal, { flush: 'post' })

const resized = new ResizeObserver(reveal)
onMounted(() => {
  reveal()
  resized.observe(strip.value!)
})
onBeforeUnmount(() => resized.disconnect())
</script>

<template>
  <nav ref="strip" class="bd-strip flex shrink-0 gap-2 overflow-x-auto [scrollbar-width:thin] overscroll-contain border-b border-outline-variant bg-surface-container px-3 py-2" aria-label="عدل‌ها">
    <template v-for="b in doc.bales" :key="b.id">
      <button
        v-for="t in [info(b)]"
        :key="t.load"
        type="button"
        class="relative flex h-[var(--bd-tile)] w-34 shrink-0 flex-col justify-center overflow-hidden rounded-xl border-[3px] px-3 pb-2 text-start leading-tight"
        :class="b.id === doc.currentBaleId ? 'border-primary bg-secondary-container' : 'border-outline-variant bg-surface-container-lowest active:bg-surface-container-high'"
        :aria-current="b.id === doc.currentBaleId ? 'true' : undefined"
        :aria-label="`عدل ${fa(b.number)}، ${fa(t.pieces)} تخته، ${faArea(t.area)} متر، ${LOAD_WORD[t.load]}`"
        @click="emit('select', b.id)"
      >
        <span class="flex items-baseline justify-between gap-1">
          <b class="text-2xl">{{ fa(b.number) }}</b>
          <span class="text-base">{{ t.pieces ? `${fa(t.pieces)} تخته` : 'خالی' }}</span>
        </span>
        <span v-if="t.pieces" class="text-base">{{ faArea(t.area) }} متر</span>
        <span class="absolute inset-x-0 bottom-0 h-2 bg-surface-container-highest"><i class="block h-full" :class="LOAD_BAR[t.load]" :style="{ width: barWidth(t.area, doc.targetM2) }" /></span>
      </button>
    </template>
  </nav>
</template>
