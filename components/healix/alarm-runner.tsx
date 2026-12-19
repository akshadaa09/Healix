'use client'

import { AlertTriangle, BellRing, Droplets, Moon, Pill, Sun, VolumeX } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Btn } from '@/components/healix/ui'
import { playAlarmSound, stopAlarmSound, unlockAlarmAudio, type AlarmSoundId } from '@/lib/alarm'
import { getLangMeta } from '@/lib/i18n'
import { dosesFor, formatTime } from '@/lib/medicines'
import { syncNativeLocalReminders } from '@/lib/native'
import { useApp } from '@/lib/store'

    type ActiveAlarm =
  | {
      id: string
      kind: 'hydration'
      title: string
      body: string
      sound: AlarmSoundId
    }
  | {
      id: string
      kind: 'sleep-bed' | 'sleep-wake' | 'visit'
      title: string
      body: string
      sound: AlarmSoundId
    }
  | {
      id: string
      kind: 'medicine'
      title: string
      body: string
      sound: AlarmSoundId
      medId: string
      time: string
    }
  | {
      id: string
      kind: 'restock'
      title: string
      body: string
      sound: AlarmSoundId
      medId: string
      medName: string
      remainingDoses: number | null
    }

type AlarmPhraseKey = 'water' | 'bed' | 'wake' | 'med'

const ALARM_LOCAL_PHRASES: Record<string, Record<AlarmPhraseKey, string>> = {
  hi: {
    water: 'पानी पीने का समय हो गया है। कृपया एक गिलास पानी पिएं।',
    bed: 'सोने का समय हो गया है। कृपया आराम करें और सोने की तैयारी करें।',
    wake: 'सुप्रभात! जल्दी उठने और दिन की अच्छी शुरुआत करने का समय हो गया है।',
    med: 'दवा लेने का समय हो गया है',
  },
  mr: {
    water: 'पाणी पिण्याची वेळ झाली आहे. कृपया एक ग्लास पाणी प्या.',
    bed: 'झोपण्याची वेळ झाली आहे. कृपया विश्रांती घ्या आणि झोपेची तयारी करा.',
    wake: 'सुप्रभात! लवकर उठण्याची आणि दिवसाची ताजी सुरुवात करण्याची वेळ झाली आहे.',
    med: 'औषध घेण्याची वेळ झाली आहे',
  },
  bn: {
    water: 'জল পান করার সময় হয়েছে। অনুগ্রহ করে এক গ্লাস জল পান করুন।',
    bed: 'ঘুমানোর সময় হয়েছে। অনুগ্রহ করে বিশ্রাম নিন।',
    wake: 'সুপ্রভাত! তাড়াতাড়ি ঘুম থেকে ওঠার সময় হয়েছে।',
    med: 'ওষুধ খাওয়ার সময় হয়েছে',
  },
  ta: {
    water: 'தண்ணீர் குடிக்க வேண்டிய நேரம். தயவுசெய்து ஒரு கிளாஸ் தண்ணீர் குடியுங்கள்.',
    bed: 'தூங்க வேண்டிய நேரம். தயவுசெய்து ஓய்வெடுங்கள்.',
    wake: 'காலை வணக்கம்! சீக்கிரம் எழுந்திருக்க வேண்டிய நேரம்.',
    med: 'மருந்து எடுக்க வேண்டிய நேரம்',
  },
  te: {
    water: 'నీరు త్రాగే సమయం అయింది. దయచేసి ఒక గ్లాసు నీరు త్రాగండి.',
    bed: 'నిద్రపోయే సమయం అయింది. దయచేసి విశ్రాంతి తీసుకోండి.',
    wake: 'శుభోదయం! త్వరగా నిద్రలేచే సమయం అయింది.',
    med: 'మందు వేసుకునే సమయం అయింది',
  },
  gu: {
    water: 'પાણી પીવાનો સમય થઈ ગયો છે. કૃપા કરીને એક ગ્લાસ પાણી પીવો.',
    bed: 'સૂવાનો સમય થઈ ગયો છે. કૃપા કરીને આરામ કરો.',
    wake: 'સુપ્રભાત! વહેલા ઉઠવાનો સમય થઈ ગયો છે.',
    med: 'દવા લેવાનો સમય થઈ ગયો છે',
  },
  kn: {
    water: 'ನೀರು ಕುಡಿಯುವ ಸಮಯವಾಗಿದೆ. ದಯವಿಟ್ಟು ಒಂದು ಗ್ಲಾಸ್ ನೀರು ಕುಡಿಯಿರಿ.',
    bed: 'ಮಲಗುವ ಸಮಯವಾಗಿದೆ. ದಯವಿಟ್ಟು ವಿಶ್ರಾಂತಿ ಪಡೆಯಿರಿ.',
    wake: 'ಶುಭೋದಯ! ಬೇಗ ಎಚ್ಚರಗೊಳ್ಳುವ ಸಮಯವಾಗಿದೆ.',
    med: 'ಔಷಧಿ ತೆಗೆದುಕೊಳ್ಳುವ ಸಮಯವಾಗಿದೆ',
  },
  ml: {
    water: 'വെള്ളം കുടിക്കാൻ സമയമായി. ദയവായി ഒരു ഗ്ലാസ് വെള്ളം കുടിക്കുക.',
    bed: 'ഉറങ്ങാൻ സമയമായി. ദയവായി വിശ്രമിക്കുക.',
    wake: 'സുപ്രഭാതം! നേരത്തെ ഉണരാൻ സമയമായി.',
    med: 'മരുന്ന് കഴിക്കാൻ സമയമായി',
  },
  pa: {
    water: 'ਪਾਣੀ ਪੀਣ ਦਾ ਸਮਾਂ ਹੋ ਗਿਆ ਹੈ। ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਗਲਾਸ ਪਾਣੀ ਪੀਓ।',
    bed: 'ਸੌਣ ਦਾ ਸਮਾਂ ਹੋ ਗਿਆ ਹੈ। ਕਿਰਪਾ ਕਰਕੇ ਆਰਾਮ ਕਰੋ।',
    wake: 'ਸ਼ੁਭ ਸਵੇਰ! ਜਲਦੀ ਉੱਠਣ ਦਾ ਸਮਾਂ ਹੋ ਗਿਆ ਹੈ।',
    med: 'ਦਵਾਈ ਲੈਣ ਦਾ ਸਮਾਂ ਹੋ ਗਿਆ ਹੈ',
  },
  ur: {
    water: 'پانی پینے کا وقت ہو گیا ہے۔ براہ کرم ایک گلاس پانی پی لیں۔',
    bed: 'سونے کا وقت ہو گیا ہے۔ براہ کرم آرام کریں۔',
    wake: 'صبح بخیر! جلدی جاگنے کا وقت ہو گیا ہے۔',
    med: 'دوا لینے کا وقت ہو گیا ہے',
  },
}

const ENGLISH_ALARM_DEFAULTS: Record<AlarmPhraseKey, string> = {
  water: 'Time to drink a glass of water to stay hydrated.',
  bed: 'It is your bedtime. Please wind down and prepare for sleep.',
  wake: 'Good morning! Time to wake up early and start your day fresh.',
  med: 'Time to take medicine',
}

function getLocalizedAlarmPhrase(key: AlarmPhraseKey, langCode: string, tFn: (s: string) => string): string {
  const local = ALARM_LOCAL_PHRASES[langCode]?.[key]
  if (local) return local
  return tFn(ENGLISH_ALARM_DEFAULTS[key])
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return -1
  return h * 60 + m
}

function nowMinutes(): number {
  const d = new Date()
  return d.getHours() * 60 + d.getMinutes()
}

function nowHHMM(): string {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function inTimeWindow(curr: string, start: string, end: string): boolean {
  if (!start || !end || start === end) return true
  if (start === '00:00' && (end === '23:59' || end === '23:55')) return true
  if (start < end) return curr >= start && curr <= end
  return curr >= start || curr <= end
}

/** Triggers a live browser + audio alarm for a test button or scheduled check. */
export function dispatchHealixAlarmTest(params: {
  kind: 'hydration' | 'sleep-bed' | 'sleep-wake' | 'medicine'
  title: string
  body: string
  sound: AlarmSoundId
  speak: boolean
  speechLang: string
}) {
  window.dispatchEvent(new CustomEvent('healix:trigger-alarm', { detail: params }))
}

export function AlarmRunner() {
  const router = useRouter()
  const { data, today, lang, tr, addWater, setDose, updateMedicine } = useApp()
  const [active, setActive] = useState<ActiveAlarm | null>(null)
  const activeRef = useRef<ActiveAlarm | null>(null)
  const triggeredRef = useRef<Set<string>>(new Set())
  const dataRef = useRef(data)
  const todayRef = useRef(today)
  const langRef = useRef(lang)
  const trRef = useRef(tr)

  activeRef.current = active
  dataRef.current = data
  todayRef.current = today
  langRef.current = lang
  trRef.current = tr

  // Pre-warm tr() cache for alarm speech phrases across all 23 languages
  useEffect(() => {
    if (lang === 'en') return
    Object.values(ENGLISH_ALARM_DEFAULTS).forEach((phrase) => {
      void tr(phrase)
    })
  }, [lang, tr])

  useEffect(() => {
    const unlockOnce = () => unlockAlarmAudio()
    window.addEventListener('pointerdown', unlockOnce, { passive: true })
    return () => window.removeEventListener('pointerdown', unlockOnce)
  }, [])

  useEffect(() => {
    const fireAlarm = (alarm: ActiveAlarm, voiceText: string, speak: boolean) => {
      const speechLang = getLangMeta(langRef.current).speechLang
      setActive(alarm)
      playAlarmSound(alarm.sound, {
        repeatCount: 3,
        repeatGapMs: 1800,
        speak,
        voiceText,
        speechLang,
      })
      toast.info(alarm.title, { description: alarm.body, duration: 8000 })
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(alarm.title, { body: alarm.body })
        } catch {
          // ignore notification error
        }
      }
    }

    const onManualTrigger = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        kind: 'hydration' | 'sleep-bed' | 'sleep-wake' | 'medicine'
        title: string
        body: string
        sound: AlarmSoundId
        speak: boolean
      }>).detail
      if (!detail) return
      fireAlarm(
        {
          id: `test-${Date.now()}`,
          kind: detail.kind,
          title: detail.title,
          body: detail.body,
          sound: detail.sound,
          ...(detail.kind === 'medicine' ? { medId: '', time: nowHHMM() } : {}),
        } as ActiveAlarm,
        detail.body,
        detail.speak,
      )
    }
    window.addEventListener('healix:trigger-alarm', onManualTrigger)

    const tick = () => {
      const d = dataRef.current
      if (!d) return
      const currToday = todayRef.current
      const tFn = trRef.current
      const rs = d.profile.reminderSettings || {}
      const speak = rs.speakAlerts !== false
      const hhmm = nowHHMM()
      const currMin = nowMinutes()
      const intervalMin = rs.hydrationIntervalMin || 90

      // 1. Water intake interval check
      if (
        rs.hydrationEnabled &&
        inTimeWindow(hhmm, rs.hydrationStartTime || '08:00', rs.hydrationEndTime || '23:30')
      ) {
        const nextRaw = Number(localStorage.getItem('healix:nextWaterAt') || 0)
        const nowMs = Date.now()
        if (!nextRaw) {
          localStorage.setItem('healix:nextWaterAt', String(nowMs + intervalMin * 60 * 1000))
        } else if (nowMs >= nextRaw) {
          localStorage.setItem('healix:nextWaterAt', String(nowMs + intervalMin * 60 * 1000))
          const msg = getLocalizedAlarmPhrase('water', langRef.current, tFn)
          fireAlarm(
            {
              id: `water-${nowMs}`,
              kind: 'hydration',
              title: tFn('Water intake reminder'),
              body: msg,
              sound: (rs.hydrationSound as AlarmSoundId) || 'water-drop',
            },
            msg,
            speak,
          )
          return
        }
      }

      // 2. Bedtime sleep alarm check (fires within 30-minute window from target bedtime, handling midnight wrap)
      const bedTime = d.profile.sleepScheduleBedtime || '22:00'
      const bedMin = toMinutes(bedTime)
      const bedDiff = bedMin >= 0 ? (currMin - bedMin + 1440) % 1440 : -1
      const bedKey = `healix:alarm:bed:${currToday}:${bedTime}`
      if (
        rs.sleepBedtimeEnabled &&
        bedDiff >= 0 &&
        bedDiff <= 30 &&
        !triggeredRef.current.has(bedKey) &&
        !localStorage.getItem(bedKey)
      ) {
        triggeredRef.current.add(bedKey)
        localStorage.setItem(bedKey, '1')
        const msg = getLocalizedAlarmPhrase('bed', langRef.current, tFn)
        fireAlarm(
          {
            id: bedKey,
            kind: 'sleep-bed',
            title: `${tFn('Bedtime sleep reminder')} · ${formatTime(bedTime)}`,
            body: msg,
            sound: (rs.sleepSound as AlarmSoundId) || 'soft-chime',
          },
          msg,
          speak,
        )
        return
      }

      // 3. Early wake-up alarm check (fires within 30-minute window from target wake time, handling midnight wrap)
      const wakeTime = d.profile.sleepScheduleWakeTime || '06:00'
      const wakeMin = toMinutes(wakeTime)
      const wakeDiff = wakeMin >= 0 ? (currMin - wakeMin + 1440) % 1440 : -1
      const wakeKey = `healix:alarm:wake:${currToday}:${wakeTime}`
      if (
        rs.sleepWakeEnabled &&
        wakeDiff >= 0 &&
        wakeDiff <= 30 &&
        !triggeredRef.current.has(wakeKey) &&
        !localStorage.getItem(wakeKey)
      ) {
        triggeredRef.current.add(wakeKey)
        localStorage.setItem(wakeKey, '1')
        const msg = getLocalizedAlarmPhrase('wake', langRef.current, tFn)
        fireAlarm(
          {
            id: wakeKey,
            kind: 'sleep-wake',
            title: `${tFn('Early wake-up alarm')} · ${formatTime(wakeTime)}`,
            body: msg,
            sound: (rs.sleepWakeSound as AlarmSoundId) || 'morning-bell',
          },
          msg,
          speak,
        )
        return
      }

      // 4. Medicine scheduled time alarm check (fires at exact scheduled time and within 60-minute window)
      if (rs.medicineAlarmEnabled !== false) {
        const due = dosesFor(d, currToday).filter(
          (x) => x.med.remindersEnabled !== false && (x.status === 'upcoming' || x.status === 'due'),
        )
        for (const item of due) {
          const schedMin = toMinutes(item.time)
          const medDiff = schedMin >= 0 ? (currMin - schedMin + 1440) % 1440 : -1
          if (medDiff < 0 || medDiff > 60) continue
          const snoozedUntil = Number(localStorage.getItem(`healix:med-snooze:${item.med.id}:${currToday}:${item.time}`) || 0)
          if (snoozedUntil > Date.now()) continue
          const medKey = `healix:alarm:med:${item.med.id}:${currToday}:${item.time}`
          const alreadyFired = triggeredRef.current.has(medKey) || Boolean(localStorage.getItem(medKey))
          if (!alreadyFired) {
            triggeredRef.current.add(medKey)
            localStorage.setItem(medKey, '1')
            const medPrefix = getLocalizedAlarmPhrase('med', langRef.current, tFn)
            const msg = `${medPrefix}: ${item.med.name}${item.med.dosage ? ` (${item.med.dosage})` : ''}`
            fireAlarm(
              {
                id: medKey,
                kind: 'medicine',
                title: `${medPrefix}: ${item.med.name}`,
                body: `${item.med.dosage || ''} · ${formatTime(item.time)}${item.med.instructions ? ` · ${item.med.instructions}` : ''}`,
                sound: (rs.medicineSound as AlarmSoundId) || 'medical-beep',
                medId: item.med.id,
                time: item.time,
              },
              msg,
              speak,
            )
            return
          }
        }
      }

      // 5. Vaccination, Dialysis / Kidney & Recurring Visit Reminders
      const visits = rs.recurringVisits || []
      for (const v of visits) {
        if (!v.enabled || !v.startDate || !v.time) continue
        if (currToday < v.startDate) continue
        if (v.endDate && currToday > v.endDate) continue
        const diffDays = Math.round(
          (new Date(`${currToday}T00:00:00`).getTime() - new Date(`${v.startDate}T00:00:00`).getTime()) / 86400000,
        )
        const matchesDay =
          v.frequency === 'One-time'
            ? diffDays === 0
            : v.frequency === 'Weekly'
              ? diffDays >= 0 && diffDays % 7 === 0
              : v.frequency === 'Every 2 weeks'
                ? diffDays >= 0 && diffDays % 14 === 0
                : currToday.slice(8, 10) === v.startDate.slice(8, 10)
        if (!matchesDay) continue

        const schedMin = toMinutes(v.time)
        const visitDiff = schedMin >= 0 ? (currMin - schedMin + 1440) % 1440 : -1
        if (visitDiff < 0 || visitDiff > 60) continue

        const vKey = `healix:alarm:visit:${v.id}:${currToday}:${v.time}`
        if (!triggeredRef.current.has(vKey) && !localStorage.getItem(vKey)) {
          triggeredRef.current.add(vKey)
          localStorage.setItem(vKey, '1')
          const msg = `${tFn(v.category)}: ${v.title}${v.clinic ? ` (${v.clinic})` : ''}`
          fireAlarm(
            {
              id: vKey,
              kind: 'visit',
              title: `${tFn(v.category)} · ${v.title}`,
              body: `${formatTime(v.time)}${v.clinic ? ` · ${v.clinic}` : ''}${v.notes ? ` · ${v.notes}` : ''}`,
              sound: (rs.medicineSound as AlarmSoundId) || 'morning-bell',
            },
            msg,
            speak,
          )
          return
        }
      }

      // 6. Automatic Database Medicine Stock & Dosage End-Date Check (no click required)
      if (!activeRef.current && rs.medicineAlarmEnabled !== false) {
        for (const m of d.medicines || []) {
          const isOut = typeof m.remainingDoses === 'number' && m.remainingDoses === 0
          const isEnded = Boolean(m.endDate) && m.endDate! <= currToday
          const isLow = typeof m.remainingDoses === 'number' && m.remainingDoses > 0 && m.remainingDoses <= 5
          const isRefillDue = Boolean(m.refillDate) && m.refillDate! <= currToday

          if (!isOut && !isEnded && !isLow && !isRefillDue) continue

          const statusTag = isOut ? 'out' : isEnded ? 'ended' : isLow ? 'low' : 'refill'
          const stockKey = `healix:alarm:med-stock:${m.id}:${currToday}:${statusTag}`
          if (triggeredRef.current.has(stockKey) || localStorage.getItem(stockKey)) continue

          triggeredRef.current.add(stockKey)
          localStorage.setItem(stockKey, '1')

          const title = isOut
            ? `${tFn('Out of stock')}: ${m.name}`
            : isEnded
              ? `${tFn('Dosage completed')}: ${m.name}`
              : `${tFn('Restock reminder')}: ${m.name}`

          const details: string[] = []
          if (isOut) details.push(tFn('0 doses left — please restock this medicine'))
          else if (isLow) details.push(`${m.remainingDoses} ${tFn('doses left')}`)
          if (isEnded) details.push(`${tFn('End date reached')}: ${m.endDate}`)
          if (isRefillDue && !isEnded) details.push(`${tFn('Refill date reached')}: ${m.refillDate}`)
          const body = `${m.dosage ? `${m.dosage} · ` : ''}${details.join(' · ')}`

          fireAlarm(
            {
              id: stockKey,
              kind: 'restock',
              title,
              body,
              sound: (rs.medicineSound as AlarmSoundId) || 'medical-beep',
              medId: m.id,
              medName: m.name,
              remainingDoses: typeof m.remainingDoses === 'number' ? m.remainingDoses : null,
            },
            `${title}. ${body}`,
            speak,
          )
          return
        }
      }
    }

    tick()
    const id = setInterval(tick, 5000)
    const onMedSync = () => setTimeout(tick, 150)
    window.addEventListener('healix:check-alarms', onMedSync)
    return () => {
      clearInterval(id)
      window.removeEventListener('healix:trigger-alarm', onManualTrigger)
      window.removeEventListener('healix:check-alarms', onMedSync)
    }
  }, [])

  // Immediately re-check when medicine stock/dates change in database state & sync Android local notifications
  useEffect(() => {
    if (!data?.medicines) return
    window.dispatchEvent(new CustomEvent('healix:check-alarms'))
    void syncNativeLocalReminders({
      medicines: data.medicines,
      reminderSettings: data.profile.reminderSettings,
      bedtime: data.profile.sleepScheduleBedtime,
      wakeTime: data.profile.sleepScheduleWakeTime,
    })
  }, [
    data?.medicines,
    data?.profile.reminderSettings,
    data?.profile.sleepScheduleBedtime,
    data?.profile.sleepScheduleWakeTime,
  ])

  if (!active) return null

  const Icon =
    active.kind === 'hydration'
      ? Droplets
      : active.kind === 'sleep-bed'
        ? Moon
        : active.kind === 'sleep-wake'
          ? Sun
          : active.kind === 'restock'
            ? AlertTriangle
            : Pill

  return (
    <div
      role="alertdialog"
      aria-live="assertive"
      className={
        active.kind === 'restock'
          ? 'fixed bottom-24 right-4 z-50 w-[min(92vw,390px)] rounded-3xl border-2 border-destructive bg-card p-4 shadow-2xl lg:bottom-6'
          : 'fixed bottom-24 right-4 z-50 w-[min(92vw,380px)] rounded-3xl border-2 border-primary bg-card p-4 shadow-2xl lg:bottom-6'
      }
    >
      <div className="flex items-start gap-3">
        <span
          className={
            active.kind === 'restock'
              ? 'flex size-10 shrink-0 items-center justify-center rounded-2xl bg-destructive text-white animate-pulse'
              : 'flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground animate-pulse'
          }
        >
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
            <BellRing className="size-3.5" /> {tr('Live reminder alarm')}
          </p>
          <p className="mt-0.5 font-medium text-foreground">{active.title}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{active.body}</p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Btn
          size="sm"
          variant="ghost"
          onClick={() => {
            stopAlarmSound()
            if (active.kind === 'hydration') {
              localStorage.setItem('healix:nextWaterAt', String(Date.now() + 15 * 60 * 1000))
            } else if (active.kind === 'medicine' && active.medId) {
              localStorage.setItem(
                `healix:med-snooze:${active.medId}:${today}:${active.time}`,
                String(Date.now() + 10 * 60 * 1000),
              )
              void setDose(active.medId, active.time, 'snoozed')
            }
            setActive(null)
            toast(tr('Reminder snoozed'))
          }}
        >
          {tr('Snooze')}
        </Btn>
        <Btn
          size="sm"
          variant="outline"
          onClick={() => {
            stopAlarmSound()
            setActive(null)
          }}
        >
          <VolumeX className="size-3.5" /> {tr('Stop sound')}
        </Btn>
        {active.kind === 'hydration' && (
          <Btn
            size="sm"
            onClick={async () => {
              stopAlarmSound()
              const mins = data?.profile.reminderSettings?.hydrationIntervalMin || 90
              localStorage.setItem('healix:nextWaterAt', String(Date.now() + mins * 60 * 1000))
              await addWater(1)
              toast.success(tr('+1 glass logged'))
              setActive(null)
            }}
          >
            {tr('+1 Glass done')}
          </Btn>
        )}
        {active.kind === 'medicine' && active.medId && (
          <Btn
            size="sm"
            onClick={async () => {
              stopAlarmSound()
              await setDose(active.medId, active.time, 'taken')
              toast.success(tr('Dose marked taken · +5 pts'))
              setActive(null)
            }}
          >
            {tr('Mark taken')}
          </Btn>
        )}
        {(active.kind === 'sleep-bed' || active.kind === 'sleep-wake' || active.kind === 'visit' || (active.kind === 'medicine' && !active.medId)) && (
          <Btn
            size="sm"
            onClick={() => {
              stopAlarmSound()
              setActive(null)
            }}
          >
            {active.kind === 'sleep-bed' ? tr('Resting now') : tr('Done')}
          </Btn>
        )}
        {active.kind === 'restock' && (
          <>
            <Btn
              size="sm"
              variant="outline"
              onClick={() => {
                stopAlarmSound()
                setActive(null)
                router.push('/medicines')
              }}
            >
              {tr('Open Medicines')}
            </Btn>
            <Btn
              size="sm"
              onClick={async () => {
                stopAlarmSound()
                await updateMedicine(active.medId, {
                  remainingDoses: (active.remainingDoses ?? 0) + 10,
                })
                toast.success(`${active.medName}: +10 ${tr('doses restocked')}`)
                setActive(null)
              }}
            >
              {tr('+10 Restocked')}
            </Btn>
          </>
        )}
      </div>
    </div>
  )
}
