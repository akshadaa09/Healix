'use client'

import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

type HealixTtsPlugin = {
  speak(options: { text: string; lang?: string; rate?: number }): Promise<{ started: boolean; seq?: number }>
  stop(): Promise<void>
  addListener(
    eventName: 'ttsDone',
    listenerFunc: (info: { seq?: number; completed?: boolean }) => void,
  ): Promise<PluginListenerHandle>
}

const HealixTts = registerPlugin<HealixTtsPlugin>('HealixTts')

export type AlarmSoundId = 'soft-chime' | 'water-drop' | 'medical-beep' | 'morning-bell'

export type AlarmSoundOption = {
  id: AlarmSoundId
  label: string
  description: string
}

export const ALARM_SOUNDS: AlarmSoundOption[] = [
  { id: 'soft-chime', label: 'Warm Soft Chime', description: 'Gentle 3-note chime suited for bedtime & evening reminders' },
  { id: 'water-drop', label: 'Aqua Hydration Chime', description: 'Clean bright droplet tones suited for hourly water nudges' },
  { id: 'medical-beep', label: 'Crisp Medicine Beep', description: 'Distinct rhythmic two-tone medical alert for doses' },
  { id: 'morning-bell', label: 'Rising Morning Bell', description: 'Uplifting bell cascade suited for early wake-up alarms' },
]

let sharedAudioCtx: AudioContext | null = null
let activeStopFns: Array<() => void> = []
let activeRepeatTimers: number[] = []

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor()
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {})
  }
  return sharedAudioCtx
}

export function unlockAlarmAudio(): boolean {
  const ctx = getAudioContext()
  return Boolean(ctx && ctx.state === 'running')
}

export async function ensureNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
  if (Notification.permission === 'default') {
    try {
      return await Notification.requestPermission()
    } catch {
      return Notification.permission
    }
  }
  return Notification.permission
}

function buildWavDataUrl(freqs: number[], beepMs = 180, gapMs = 90): string {
  const sampleRate = 8000
  const beepSamples = Math.floor((sampleRate * beepMs) / 1000)
  const gapSamples = Math.floor((sampleRate * gapMs) / 1000)
  const totalSamples = freqs.length * (beepSamples + gapSamples)
  const buffer = new ArrayBuffer(44 + totalSamples)
  const view = new DataView(buffer)
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i))
  }
  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + totalSamples, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate, true)
  view.setUint16(32, 1, true)
  view.setUint16(34, 8, true)
  writeStr(36, 'data')
  view.setUint32(40, totalSamples, true)

  let idx = 44
  for (const freq of freqs) {
    for (let i = 0; i < beepSamples; i++) {
      const env = Math.min(1, i / 120) * Math.min(1, (beepSamples - i) / 180)
      const val = Math.sin((2 * Math.PI * freq * i) / sampleRate) * env
      view.setUint8(idx++, Math.max(0, Math.min(255, Math.round(128 + val * 100))))
    }
    for (let i = 0; i < gapSamples; i++) view.setUint8(idx++, 128)
  }
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return `data:audio/wav;base64,${btoa(binary)}`
}

let activeAudioEl: HTMLAudioElement | null = null

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType,
  peakGain: number,
) {
  const now = ctx.currentTime + startOffsetSec
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, now)

  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.02)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec)

  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(now)
  osc.stop(now + durationSec + 0.03)

  activeStopFns.push(() => {
    try {
      osc.stop()
      osc.disconnect()
      gain.disconnect()
    } catch {
      // ignore already stopped oscillator
    }
  })
}

function playSinglePattern(soundId: AlarmSoundId) {
  const ctx = getAudioContext()
  if (!ctx) return

  if (soundId === 'water-drop') {
    scheduleTone(ctx, 740, 0, 0.16, 'sine', 0.22)
    scheduleTone(ctx, 1046.5, 0.14, 0.22, 'sine', 0.24)
    scheduleTone(ctx, 1318.5, 0.32, 0.28, 'sine', 0.18)
  } else if (soundId === 'medical-beep') {
    scheduleTone(ctx, 880, 0, 0.14, 'square', 0.12)
    scheduleTone(ctx, 1174.6, 0.18, 0.14, 'square', 0.12)
    scheduleTone(ctx, 880, 0.42, 0.14, 'square', 0.12)
    scheduleTone(ctx, 1174.6, 0.6, 0.2, 'square', 0.12)
  } else if (soundId === 'morning-bell') {
    scheduleTone(ctx, 587.33, 0, 0.24, 'triangle', 0.24)
    scheduleTone(ctx, 739.99, 0.2, 0.24, 'triangle', 0.24)
    scheduleTone(ctx, 880, 0.4, 0.26, 'triangle', 0.24)
    scheduleTone(ctx, 1174.66, 0.6, 0.42, 'sine', 0.22)
  } else {
    // soft-chime default
    scheduleTone(ctx, 523.25, 0, 0.35, 'sine', 0.2)
    scheduleTone(ctx, 659.25, 0.22, 0.35, 'sine', 0.2)
    scheduleTone(ctx, 783.99, 0.44, 0.5, 'sine', 0.22)
  }
}

export function stopAlarmSound(): void {
  for (const id of activeRepeatTimers) {
    window.clearTimeout(id)
  }
  activeRepeatTimers = []
  for (const stop of activeStopFns) stop()
  activeStopFns = []
  if (activeAudioEl) {
    try {
      activeAudioEl.pause()
      activeAudioEl.currentTime = 0
    } catch {
      // ignore
    }
    activeAudioEl = null
  }
  stopSpeech()
}

function playFallbackWav(soundId: AlarmSoundId) {
  try {
    const freqs =
      soundId === 'medical-beep'
        ? [880, 1175, 880, 1175]
        : soundId === 'morning-bell'
          ? [587, 740, 880, 1175]
          : soundId === 'water-drop'
            ? [740, 1046, 1318]
            : [523, 659, 784]
    const audio = new Audio(buildWavDataUrl(freqs))
    audio.volume = 0.85
    activeAudioEl = audio
    void audio.play().catch(() => {})
  } catch {
    // ignore HTMLAudio fallback failure
  }
}

export function pickSpeechVoice(speechLang: string): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  const voices = window.speechSynthesis.getVoices() || []
  if (voices.length === 0) return null
  const target = (speechLang || 'en-IN').toLowerCase()
  const prefix = target.split('-')[0]
  return (
    voices.find((v) => v.lang.toLowerCase() === target) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ||
    null
  )
}

let speechSessionCounter = 0
let activeSpeechOnEnd: (() => void) | null = null
let activeNativeSeq: number | null = null
let nativeTtsListenerRegistered = false

function ensureNativeTtsDoneListener() {
  if (nativeTtsListenerRegistered || typeof window === 'undefined' || !Capacitor.isNativePlatform()) return
  nativeTtsListenerRegistered = true
  void HealixTts.addListener('ttsDone', (info) => {
    if (activeNativeSeq !== null && info?.seq !== undefined && info.seq !== activeNativeSeq) return
    const cb = activeSpeechOnEnd
    activeSpeechOnEnd = null
    activeNativeSeq = null
    cb?.()
  }).catch(() => {
    nativeTtsListenerRegistered = false
  })
}

function splitSpeechChunks(text: string, maxLen = 220): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  if (clean.length <= maxLen) return [clean]

  const sentences = clean.split(/(?<=[.!?।\n])\s+/)
  const chunks: string[] = []
  let current = ''
  for (const s of sentences) {
    if ((current ? `${current} ${s}` : s).length <= maxLen) {
      current = current ? `${current} ${s}` : s
    } else {
      if (current) chunks.push(current)
      if (s.length <= maxLen) {
        current = s
      } else {
        for (let i = 0; i < s.length; i += maxLen) {
          chunks.push(s.slice(i, i + maxLen).trim())
        }
        current = ''
      }
    }
  }
  if (current) chunks.push(current)
  return chunks.filter(Boolean)
}

export function stopSpeech(): void {
  speechSessionCounter += 1
  activeSpeechOnEnd = null
  activeNativeSeq = null
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    void HealixTts.stop().catch(() => {})
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel()
    } catch {
      // ignore
    }
  }
}

export function speakOutLoud(text: string, speechLang = 'en-IN', onEnd?: () => void): boolean {
  if (typeof window === 'undefined') return false
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return false

  const isNative = Capacitor.isNativePlatform()
  if (isNative) {
    speechSessionCounter += 1
    const mySession = speechSessionCounter
    activeSpeechOnEnd = onEnd ?? null
    ensureNativeTtsDoneListener()

    void HealixTts.speak({ text: clean, lang: speechLang, rate: 0.94 })
      .then((res) => {
        if (mySession !== speechSessionCounter) return
        if (!res?.started) {
          const cb = activeSpeechOnEnd
          activeSpeechOnEnd = null
          cb?.()
          return
        }
        if (typeof res.seq === 'number') {
          activeNativeSeq = res.seq
        }
      })
      .catch(() => {
        if (mySession !== speechSessionCounter) return
        const cb = activeSpeechOnEnd
        activeSpeechOnEnd = null
        cb?.()
      })
    return true
  }

  if (!('speechSynthesis' in window)) return false
  try {
    speechSessionCounter += 1
    const mySession = speechSessionCounter
    activeSpeechOnEnd = onEnd ?? null
    window.speechSynthesis.cancel()

    const chunks = splitSpeechChunks(clean, 220)
    const voice = pickSpeechVoice(speechLang)

    const speakNext = (idx: number) => {
      if (mySession !== speechSessionCounter) return
      if (idx >= chunks.length) {
        const cb = activeSpeechOnEnd
        activeSpeechOnEnd = null
        cb?.()
        return
      }
      const u = new SpeechSynthesisUtterance(chunks[idx])
      u.lang = speechLang
      if (voice) u.voice = voice
      u.rate = 0.94
      u.onend = () => speakNext(idx + 1)
      u.onerror = () => {
        if (mySession !== speechSessionCounter) return
        const cb = activeSpeechOnEnd
        activeSpeechOnEnd = null
        cb?.()
      }
      window.speechSynthesis.speak(u)
    }

    speakNext(0)
    return true
  } catch {
    return false
  }
}

export function playAlarmSound(
  soundId: AlarmSoundId,
  options?: {
    repeatCount?: number
    repeatGapMs?: number
    voiceText?: string
    speechLang?: string
    speak?: boolean
  },
): void {
  if (typeof window === 'undefined') return
  stopAlarmSound()

  const repeatCount = Math.max(1, Math.min(4, options?.repeatCount ?? 2))
  const gapMs = options?.repeatGapMs ?? 1500

  const ctx = getAudioContext()
  if (ctx && ctx.state === 'running') {
    playSinglePattern(soundId)
    for (let i = 1; i < repeatCount; i++) {
      const timer = window.setTimeout(() => playSinglePattern(soundId), i * gapMs)
      activeRepeatTimers.push(timer)
    }
  } else {
    playFallbackWav(soundId)
    for (let i = 1; i < repeatCount; i++) {
      const timer = window.setTimeout(() => playFallbackWav(soundId), i * gapMs)
      activeRepeatTimers.push(timer)
    }
  }

  if (options?.speak && options.voiceText) {
    const speakTimer = window.setTimeout(() => {
      speakOutLoud(options.voiceText!, options.speechLang || 'en-IN')
    }, 850)
    activeRepeatTimers.push(speakTimer)
  }
}
