<script setup lang="ts">
/** دوربین کوچک با شمار عکس‌ها؛ اختیاری است، پس کم‌رنگ می‌ماند مگر عکسی باشد. */
import CameraIcon from './photos/CameraIcon.vue'
import { fa } from '../composables/fa'

defineProps<{ count: number; of: string }>()
</script>

<template>
  <button type="button" class="relative flex shrink-0 items-center justify-center rounded-xl active:bg-secondary-container" :class="count ? 'text-primary' : 'text-on-surface-variant'" :aria-label="count ? `${fa(count)} عکس ${of}` : `عکس ${of}`">
    <CameraIcon />
    <b v-if="count" class="absolute end-0 top-0 min-w-6 rounded-full bg-primary px-1 text-center text-base leading-6 text-on-primary">{{ fa(count) }}</b>
  </button>
</template>
