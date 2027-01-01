<script setup lang="ts">
/** یک عکس، یا جای خالی‌اش وقتی فایل نیست یا خراب است. */
import { ref, watch } from 'vue'
import Icon from '../Icon.vue'
import type { PhotoView } from '../../composables/usePhotos'

const props = defineProps<{ view: PhotoView; alt: string; whole?: boolean }>()
const broken = ref(false)
watch(() => props.view.url, () => (broken.value = false))
</script>

<template>
  <img v-if="view.state === 'ready' && !broken" :src="view.url" :alt="alt" draggable="false" class="h-full w-full" :class="whole ? 'object-contain' : 'object-cover'" @error="broken = true" />
  <span v-else class="flex h-full w-full flex-col items-center justify-center gap-2 bg-surface-container text-lg font-semibold text-on-surface-variant">
    <Icon name="image" class="!h-9 !w-9" />{{ view.state === 'loading' ? 'باز می‌شود…' : 'عکس پیدا نشد' }}
  </span>
</template>
