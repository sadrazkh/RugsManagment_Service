/**
 * دوربین زنده. چراغ دوربین نباید بی‌خبر روشن بماند: با بستن، رفتن صفحه به پشت، یا هر خطا همهٔ جریان‌ها بسته می‌شوند،
 * حتی جریانی که بعد از بستن تازه از راه برسد.
 */
import { onScopeDispose, ref, shallowRef } from 'vue'
import { readLocal, writeLocal } from '../../composables/local'
import { PhotoError, toJpeg } from '../../composables/shrinkImage'

export type CameraState = 'off' | 'starting' | 'live'

const REMEMBERED = 'baleday:camera'
const SIZE: MediaTrackConstraints = { width: { ideal: 1920 } }

function explain(error: unknown): string {
  switch ((error as { name?: unknown } | null)?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'اجازهٔ دوربین داده نشده است. می‌توانید با «از فایل» عکس بیاورید.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'دوربینی پیدا نشد. می‌توانید با «از فایل» عکس بیاورید.'
    default:
      return 'دوربین باز نشد؛ شاید برنامهٔ دیگری آن را گرفته است. آن برنامه را ببندید و دوباره «عکس بگیر» را بزنید.'
  }
}

export function useCamera() {
  const state = ref<CameraState>('off')
  const stream = shallowRef<MediaStream | null>(null)
  const problem = ref('')
  const cameras = shallowRef<string[]>([])
  let current = ''
  /** با هر باز و بسته شدن عوض می‌شود؛ جوابِ درخواست قبلی با آن شناخته می‌شود */
  let turn = 0

  function release() {
    turn++
    for (const track of stream.value?.getTracks() ?? []) track.stop()
    stream.value = null
  }

  function stop(why = '') {
    release()
    state.value = 'off'
    problem.value = why
  }

  /** false یعنی وسط کار بسته شد و نتیجه دیگر مهم نیست؛ خطای دوربین throw می‌شود. */
  async function open(video: MediaTrackConstraints): Promise<boolean> {
    release()
    const mine = turn
    let opened: MediaStream
    try {
      opened = await navigator.mediaDevices.getUserMedia({ video: { ...video, ...SIZE }, audio: false })
    } catch (error) {
      if (mine !== turn) return false
      throw error
    }
    if (mine !== turn) {
      for (const track of opened.getTracks()) track.stop()
      return false
    }
    const track = opened.getVideoTracks()[0]
    // کشیدن دوربین یا گرفتنش به دست برنامهٔ دیگر؛ `stop` خودمان این رویداد را نمی‌فرستد
    track?.addEventListener('ended', () => mine === turn && stop('دوربین قطع شد. دوباره «عکس بگیر» را بزنید.'))
    current = track?.getSettings().deviceId ?? ''
    stream.value = opened
    state.value = 'live'
    return true
  }

  async function listCameras() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      cameras.value = devices.filter((d) => d.kind === 'videoinput' && d.deviceId).map((d) => d.deviceId)
    } catch {
      cameras.value = []
    }
  }

  async function start() {
    if (state.value !== 'off') return
    problem.value = ''
    if (!navigator.mediaDevices?.getUserMedia) {
      problem.value = explain({ name: 'NotFoundError' })
      return
    }
    state.value = 'starting'
    const remembered = readLocal(REMEMBERED)
    try {
      try {
        // بی انتخاب قبلی، دوربین پشت
        if (!(await open(remembered ? { deviceId: { exact: remembered } } : { facingMode: 'environment' }))) return
      } catch (error) {
        // دوربینی که یادمان بود شاید دیگر نیست؛ اجازه‌نداشتن اما با دوربین دیگر هم همان است
        if (!remembered || (error as { name?: unknown }).name === 'NotAllowedError') throw error
        if (!(await open({ facingMode: 'environment' }))) return
      }
      await listCameras()
    } catch (error) {
      stop(explain(error))
    }
  }

  /** دوربین بعدی. بعضی دستگاه‌ها دوربینی نشان می‌دهند که باز نمی‌شود (مادون‌قرمز)؛ از آن رد می‌شویم و آخرش همان قبلی است. */
  async function next() {
    if (state.value !== 'live' || cameras.value.length < 2) return
    const at = cameras.value.indexOf(current)
    const order = cameras.value.map((_, i, all) => all[(at + 1 + i) % all.length])
    state.value = 'starting'
    let failure: unknown
    for (const deviceId of order) {
      try {
        if (await open({ deviceId: { exact: deviceId } })) writeLocal(REMEMBERED, deviceId)
        return
      } catch (error) {
        failure = error
      }
    }
    stop(explain(failure))
  }

  /** یک قاب از آنچه روی صفحه است. */
  async function capture(video: HTMLVideoElement): Promise<Blob> {
    if (state.value !== 'live' || !video.videoWidth) throw new PhotoError('دوربین هنوز آماده نیست؛ یک لحظه بعد دوباره بزنید.')
    return toJpeg(video, video.videoWidth, video.videoHeight, 0.92)
  }

  const onHide = () => {
    if (document.visibilityState === 'hidden' && state.value !== 'off') stop('دوربین بسته شد چون از برنامه بیرون رفتید. دوباره «عکس بگیر» را بزنید.')
  }
  document.addEventListener('visibilitychange', onHide)
  onScopeDispose(() => {
    document.removeEventListener('visibilitychange', onHide)
    stop()
  })

  return { state, stream, problem, cameras, start, stop, next, capture }
}
