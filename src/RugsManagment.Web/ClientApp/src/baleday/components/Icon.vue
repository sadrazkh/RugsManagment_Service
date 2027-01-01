<script setup lang="ts">
/** اسپرایت از راه Vite می‌آید: داخل برنامهٔ ویندوز نشانی مطلق `/icons.svg` وجود ندارد. */
import sprite from '../../../../wwwroot/icons.svg?url'

defineProps<{ name: string }>()
</script>

<template>
  <svg class="h-6 w-6 shrink-0" aria-hidden="true" focusable="false"><use :href="`${sprite}#${name}`" /></svg>
</template>
