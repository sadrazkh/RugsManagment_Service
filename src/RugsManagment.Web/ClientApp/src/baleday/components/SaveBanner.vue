<script setup lang="ts">
/** ذخیره نشده: تا وقتی درست نشده می‌ماند و بستنی نیست؛ با اولین ذخیرهٔ موفق خودش می‌رود. */
import { ref } from 'vue'
import Icon from './Icon.vue'
import type { BaleDaySession } from '../session'
import type { BaleDayStore } from '../store'
import { useExport } from '../composables/useExport'

const props = defineProps<{ session: BaleDaySession; store: BaleDayStore; reason: string }>()
const { exporting, exported, exportExcel } = useExport(props.session, props.store)
const trying = ref(false)

async function retry() {
  trying.value = true
  await props.session.flush().catch(() => undefined)
  trying.value = false
}

const button = 'h-14 shrink-0 rounded-xl bg-surface-container-lowest px-5 text-xl font-bold text-error active:opacity-80'
</script>

<template>
  <div role="alert" class="flex shrink-0 flex-wrap items-center gap-3 bg-error px-4 py-2 text-on-error">
    <Icon name="warning" class="!h-10 !w-10" />
    <div class="min-w-64 flex-1 leading-snug">
      <p class="text-2xl font-bold">ذخیره نشد! برنامه را نبندید</p>
      <p class="text-lg">{{ exported?.text ?? (reason || 'خودش پشت سر هم امتحان می‌کند. اگر ماند، خروجی اکسل بگیرید تا چیزی گم نشود.') }}</p>
    </div>
    <button type="button" :class="button" :disabled="trying" @click="retry">{{ trying ? 'امتحان می‌کند…' : 'دوباره ذخیره کن' }}</button>
    <button type="button" :class="button" :disabled="exporting" @click="exportExcel">خروجی اکسل</button>
  </div>
</template>
