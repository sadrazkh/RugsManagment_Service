<script setup lang="ts">
/**
 * میز کار یک دفتر: پنل ورود، عدل جاری، نوار عدل‌ها و پنجره‌های کوتاهشان. همهٔ تغییرها از `commit` می‌گذرند تا هر کاری
 * «برگردان» داشته باشد؛ فقط عوض کردن عدل جاری و مهرها بی‌تاریخچه‌اند.
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import BaleList from './BaleList.vue'
import BalePicker from './BalePicker.vue'
import BaleStrip from './BaleStrip.vue'
import BaseDialog from './BaseDialog.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import EntryPanel from './EntryPanel.vue'
import FinishScreen from './FinishScreen.vue'
import PhotoDialog from './photos/PhotoDialog.vue'
import SaveBanner from './SaveBanner.vue'
import SpecPicker from './SpecPicker.vue'
import Toast from './Toast.vue'
import TopBar from './TopBar.vue'
import {
  PRESETS,
  SPEC_FIELDS,
  SPEC_LABELS,
  allRows,
  currentBale,
  findRow,
  knownValues,
  moveRows,
  patchSpec,
  removeBale,
  removeRows,
  selectBale,
  startNextBale,
  totalsOf,
  type BaleDoc,
  type PhotoTarget,
  type SpecField,
} from '../model'
import type { BaleDaySession } from '../session'
import type { BaleDayStore } from '../store'
import { fa, faSerial } from '../composables/fa'
import { keyIntent } from '../composables/keys'
import { draftSlot } from '../composables/local'
import { settleRestored } from '../composables/timeTravel'
import { useEntry } from '../composables/useEntry'

const props = defineProps<{ session: BaleDaySession; store: BaleDayStore; saveProblem: string }>()
const emit = defineEmits<{ notebooks: [] }>()
const { doc, saveState, undoLabel, redoLabel } = props.session

// ── پیام کوتاه پایین صفحه ──
const toast = shallowRef<{ text: string; undo: boolean } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | undefined
function say(text: string, undoable = false) {
  clearTimeout(toastTimer)
  toast.value = { text, undo: undoable }
  toastTimer = setTimeout(() => (toast.value = null), undoable ? 9000 : 3500)
}

function commit(next: BaleDoc, label: string) {
  // «برگردان»ِ پیام قبلی حالا کار تازه را پس می‌گرفت
  toast.value = null
  props.session.commit(next, label)
}

const entry = useEntry({ doc, commit, drafts: draftSlot(doc.value.id) })
const savedIds = computed(() => entry.saved.value?.ids ?? [])

function timeTravel(run: () => string | null, done: string) {
  const before = doc.value
  const label = run()
  if (label === null) return
  props.session.replace(settleRestored(doc.value, before))
  // «ثبت شد» دربارهٔ چیزی که پس گرفته شد دیگر درست نیست
  entry.saved.value = null
  selected.value = new Set([...selected.value].filter((id) => findRow(doc.value, id)))
  say(`${done}: ${label}`)
}
const undo = () => timeTravel(props.session.undo, 'برگشت')
const redo = () => timeTravel(props.session.redo, 'دوباره انجام شد')

// ── عدل‌ها ──
const selecting = ref(false)
const selected = shallowRef<ReadonlySet<string>>(new Set())
/** عدلی که پیش از «آن ردیف را نشانم بده» باز بود؛ فرش بعدی باید در همان برود */
let returnBale: string | null = null

function setSelecting(on: boolean) {
  selecting.value = on
  selected.value = new Set()
  if (on) toast.value = null
}

function showBale(baleId: string) {
  setSelecting(false)
  returnBale = null
  if (doc.value.currentBaleId !== baleId) props.session.replace(selectBale(doc.value, baleId))
}

function nextBale() {
  setSelecting(false)
  returnBale = null
  const next = startNextBale(doc.value)
  const number = currentBale(next).number
  if (next.bales.length > doc.value.bales.length) commit(next, `عدل ${fa(number)}`)
  else props.session.replace(next)
  say(`عدل ${fa(number)} باز شد`)
}

const confirmBale = ref(false)
function askRemoveBale() {
  if (currentBale(doc.value).rows.length > 0) confirmBale.value = true
  else dropBale()
}
function dropBale() {
  confirmBale.value = false
  setSelecting(false)
  const bale = currentBale(doc.value)
  commit(removeBale(doc.value, bale.id), `حذف عدل ${fa(bale.number)}`)
  say(`عدل ${fa(bale.number)} حذف شد`, true)
}

// ── ردیف‌ها ──
function leaveEdit() {
  if (returnBale) props.session.replace(selectBale(doc.value, returnBale))
  returnBale = null
}

function goToRow(rowId: string) {
  const hit = findRow(doc.value, rowId)
  if (!hit) return
  const from = doc.value.currentBaleId
  showBale(hit.bale.id)
  if (from !== hit.bale.id) returnBale = from
  entry.startEdit(rowId)
}

function cancelEdit() {
  entry.cancelEdit()
  leaveEdit()
}

/** همان «ثبت» پنل، ولی بعد از ذخیرهٔ ویرایش به عدلی که بود برمی‌گردد. */
const panel = {
  ...entry,
  submit: () => finishEdit(entry.submit),
  next: () => finishEdit(entry.next),
}
function finishEdit(run: () => boolean): boolean {
  const wasEditing = entry.editingId.value !== null
  const done = run()
  if (done && wasEditing) leaveEdit()
  return done
}

const describe = (ids: readonly string[]) => (ids.length === 1 ? faSerial(findRow(doc.value, ids[0])?.row.serial ?? '') : `${fa(ids.length)} ردیف`)

function drop(ids: string[]) {
  const what = describe(ids)
  if (entry.editingId.value && ids.includes(entry.editingId.value)) cancelEdit()
  commit(removeRows(doc.value, ids), `حذف ${what}`)
  setSelecting(false)
  say(`${what} حذف شد`, true)
}

const moving = shallowRef<string[] | null>(null)
const movingFrom = computed(() => {
  const ids = new Set(moving.value)
  const homes = doc.value.bales.filter((b) => b.rows.some((r) => ids.has(r.id)))
  return homes.length === 1 ? homes[0].id : null
})
function moveTo(target: string) {
  const ids = moving.value
  moving.value = null
  if (!ids) return
  const what = describe(ids)
  const next = moveRows(doc.value, ids, target)
  const bale = findRow(next, ids[0])!.bale
  if (entry.editingId.value) cancelEdit()
  commit({ ...next, currentBaleId: doc.value.currentBaleId }, `بردن ${what}`)
  setSelecting(false)
  say(`${what} به عدل ${fa(bale.number)} رفت`, true)
}

// ── مشخصات: برای فرش در دست، یا گروهی ──
const spec = shallowRef<{ field: SpecField; ids: string[] | null } | null>(null)
const bulkFields = shallowRef<string[] | null>(null)

const specCurrent = computed<string | null>(() => {
  const s = spec.value
  if (!s) return null
  if (!s.ids) return entry.draft.value.spec[s.field]
  const ids = new Set(s.ids)
  const values = new Set(allRows(doc.value).filter((r) => ids.has(r.id)).map((r) => r.spec[s.field]))
  return values.size === 1 ? [...values][0] : null
})
/** جای هر دکمه همیشه همان است: اگر پرمصرف‌ها مدام جلو می‌آمدند، دستِ عادت‌کرده رنگ اشتباه می‌زد. */
function specValues(field: SpecField): string[] {
  const known = knownValues(doc.value, field)
  return [...PRESETS[field], ...known.filter((v) => !PRESETS[field].includes(v))]
}
const likeBackground = computed(() =>
  spec.value?.field === 'borderColor' && !spec.value.ids ? entry.draft.value.spec.bgColor || undefined : undefined,
)

function pickSpec(value: string) {
  const s = spec.value
  spec.value = null
  if (!s) return
  if (!s.ids) return entry.setSpec(s.field, value)
  let next = patchSpec(doc.value, s.ids, { [s.field]: value })
  if (s.field === 'bgColor') {
    // مثل ورود تکی: حاشیه‌ای که با متن یکی بود دنبالش می‌رود
    const ids = new Set(s.ids)
    const same = allRows(doc.value).filter((r) => ids.has(r.id) && r.spec.borderColor === r.spec.bgColor).map((r) => r.id)
    next = patchSpec(next, same, { borderColor: value })
  }
  commit(next, `${SPEC_LABELS[s.field]} ${describe(s.ids)}`)
  setSelecting(false)
  say(`${SPEC_LABELS[s.field]} ${describe(s.ids)}: ${value || 'خالی'}`, true)
}

function bulk(action: 'move' | 'spec' | 'remove') {
  const ids = [...selected.value]
  if (ids.length === 0) return
  if (action === 'move') moving.value = ids
  else if (action === 'spec') bulkFields.value = ids
  else drop(ids)
}
function bulkField(field: SpecField) {
  spec.value = { field, ids: bulkFields.value }
  bulkFields.value = null
}

// ── عکس ──
const photoOf = shallowRef<{ target: PhotoTarget; title: string } | null>(null)
function openPhotos(target: PhotoTarget) {
  const row = target.kind === 'row' ? findRow(doc.value, target.id)?.row : null
  const bale = doc.value.bales.find((b) => b.id === target.id)
  if (row) photoOf.value = { target, title: `فرش ${faSerial(row.serial)}` }
  else if (bale) photoOf.value = { target, title: `عدل ${fa(bale.number)}` }
}

// ── پایان کار و رفتن سراغ دفترها ──
const finishing = ref(false)
/** جایی که می‌خواست برود وقتی فرش نیمه‌کاره‌ای در پنل بود */
const leaving = ref<'finish' | 'notebooks' | null>(null)
function leave(to: 'finish' | 'notebooks', sure = false) {
  leaving.value = entry.pending.value && !sure ? to : null
  if (leaving.value) return
  if (to === 'finish') finishing.value = true
  else emit('notebooks')
}
function inspect(baleId: string, rowIds: readonly string[]) {
  finishing.value = false
  showBale(baleId)
  if (rowIds.length === 0) return
  const here = new Set(currentBale(doc.value).rows.map((r) => r.id))
  selecting.value = true
  selected.value = new Set(rowIds.filter((id) => here.has(id)))
}

// ── صفحه‌کلید واقعی ──
function onKey(e: KeyboardEvent) {
  const target = e.target as HTMLElement
  if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return
  // کسی که با Tab روی دکمه رفته، Enter و فاصله مال همان دکمه است
  if ((e.key === 'Enter' || e.key === ' ') && target.closest('button, a')) return
  const intent = keyIntent(e)
  if (!intent) return
  e.preventDefault()
  switch (intent.do) {
    case 'undo': return undo()
    case 'redo': return redo()
    case 'next': return void panel.next()
    case 'backspace': return entry.backspace()
    case 'clear': return entry.clear()
    case 'cancel': return entry.editingId.value ? cancelEdit() : selecting.value ? setSelecting(false) : undefined
    case 'type': return entry.type(intent.text)
  }
}

/** لمس دکمه فوکوس را از خانهٔ فعال نمی‌گیرد؛ پس بعدش می‌شود بی‌درنگ با صفحه‌کلید ادامه داد. */
function keepFocus(e: MouseEvent) {
  if ((e.target as HTMLElement).closest('button')) e.preventDefault()
}

onMounted(() => {
  window.addEventListener('keydown', onKey)
  if (entry.restored) say('آنچه نیمه‌کاره زده بودید برگشت')
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  clearTimeout(toastTimer)
})
</script>

<template>
  <div class="bd-app" @mousedown="keepFocus">
    <TopBar
      :doc="doc"
      :save-state="saveState"
      :undo-label="undoLabel"
      :redo-label="redoLabel"
      @notebooks="leave('notebooks')"
      @finish="leave('finish')"
      @undo="undo"
      @redo="redo"
    />
    <SaveBanner v-if="saveState === 'error'" :session="session" :store="store" :reason="saveProblem" />
    <slot />
    <BaleStrip :doc="doc" @select="showBale" />

    <main class="bd-body">
      <EntryPanel
        :entry="panel"
        :doc="doc"
        :photos="Boolean(store.photos)"
        @open-photos="openPhotos"
        @edit="entry.startEdit($event)"
        @cancel="cancelEdit"
        @remove="drop([$event])"
        @move="moving = [$event]"
        @spec="spec = { field: $event, ids: null }"
        @goto="goToRow"
      />
      <div class="relative flex min-h-0 flex-col">
        <BaleList
          class="flex-1"
          :doc="doc"
          :saved-ids="savedIds"
          :editing-id="entry.editingId.value"
          :selecting="selecting"
          :selected="selected"
          :photos="Boolean(store.photos)"
          @open-photos="openPhotos"
          @open="entry.startEdit($event)"
          @next="nextBale"
          @remove-bale="askRemoveBale"
          @selecting="setSelecting"
          @select="selected = $event"
          @bulk="bulk"
        />
        <!-- روی فهرست می‌نشیند، نه روی «ثبت» و صفحه‌کلید: فرش بعدی منتظر رفتن پیام نمی‌ماند -->
        <div class="pointer-events-none absolute inset-x-2 z-30" :class="selecting ? 'bottom-24' : 'bottom-2'" role="status" aria-live="polite">
          <Toast v-if="toast" class="pointer-events-auto" :text="toast.text" :undo="toast.undo" @undo="undo" @close="toast = null" />
        </div>
      </div>
    </main>

    <FinishScreen
      v-if="finishing"
      :session="session"
      :store="store"
      :save-problem="saveProblem"
      @close="finishing = false"
      @inspect="inspect"
      @fill="(field, ids) => (spec = { field, ids })"
    />
    <PhotoDialog v-if="photoOf && store.photos" :target="photoOf.target" :title="photoOf.title" :session="session" :photos="store.photos" @close="photoOf = null" />
    <BalePicker v-if="moving" :doc="doc" :title="`بردن ${describe(moving)} به…`" :from="movingFrom" @pick="moveTo" @close="moving = null" />
    <BaseDialog v-if="bulkFields" :title="`کدام مشخصهٔ ${describe(bulkFields)} عوض شود؟`" @close="bulkFields = null">
      <div class="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3">
        <button v-for="f in SPEC_FIELDS" :key="f" type="button" class="h-20 rounded-xl border-2 border-outline text-2xl font-bold active:bg-secondary-container" @click="bulkField(f)">{{ SPEC_LABELS[f] }}</button>
      </div>
    </BaseDialog>
    <SpecPicker
      v-if="spec"
      :field="spec.field"
      :current="specCurrent"
      :values="specValues(spec.field)"
      :like-background="likeBackground"
      :note="spec.ids ? `برای ${describe(spec.ids)}` : undefined"
      @pick="pickSpec"
      @close="spec = null"
    />
    <BaseDialog v-if="leaving" title="یک فرش نیمه‌کاره مانده" class="!max-w-2xl" @close="leaving = null">
      <p class="text-xl leading-loose">
        {{ entry.editing.value ? `ویرایش ${faSerial(entry.editing.value.row.serial)} هنوز ذخیره نشده است.` : `شمارهٔ ${faSerial(entry.serialText.value) || '؟'} را زده‌اید ولی هنوز ثبت نشده و در دفتر نیست.` }}
      </p>
      <div class="mt-5 grid grid-cols-2 gap-3">
        <button type="button" class="h-16 rounded-xl bg-primary text-xl font-bold text-on-primary active:opacity-80" @click="leaving = null">برگردم و تمامش کنم</button>
        <button type="button" class="h-16 rounded-xl border-2 border-outline text-xl font-semibold active:bg-surface-container" @click="leave(leaving, true)">بعداً تمامش می‌کنم</button>
      </div>
    </BaseDialog>
    <ConfirmDialog
      v-if="confirmBale"
      :title="`حذف عدل ${fa(currentBale(doc).number)}`"
      :text="`${fa(totalsOf(currentBale(doc).rows).pieces)} تخته فرش این عدل هم حذف می‌شود.`"
      confirm="حذف کن"
      @confirm="dropBale"
      @close="confirmBale = false"
    />
  </div>
</template>
