'use client'

import { usePathname, useRouter } from 'next/navigation'
import { AlertTriangle, ArrowRight, Loader2, MapPin, Mic, MicOff, Navigation, Phone, Sparkles, Star, Stethoscope, Volume2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Btn, Modal, inputClass } from '@/components/healix/ui'
import { speakOutLoud, stopSpeech } from '@/lib/alarm'
import { ApiError, apiFetch } from '@/lib/api'
import { getLangMeta } from '@/lib/i18n'
import { getCurrentPositionUnified } from '@/lib/native'
import { useApp } from '@/lib/store'
import { cn } from '@/lib/utils'

export type VoiceDoctorMatch = {
  id: string
  name: string
  specialty: string
  hospital?: string
  address: string
  rating?: number
  userRatingCount?: number
  distanceMeters?: number
  phone?: string
  googleMapsUri?: string
  source: 'places' | 'directory'
}

export type VoiceGuidanceData = {
  route?: string
  navigateUrl?: string
  title: string
  spokenMessage: string
  steps: string[]
  emergencyDetected?: boolean
  doctors?: VoiceDoctorMatch[]
  matchedIssue?: string
  locationUsed?: string
}

type VoiceSpeechRec = {
  lang: string
  interimResults: boolean
  continuous: boolean
  start: () => void
  stop: () => void
  onresult: ((ev: { results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }> }) => void) | null
  onerror: ((ev: { error: string }) => void) | null
  onend: (() => void) | null
}

const QUICK_VOICE_COMMANDS: Array<{ label: string; query: string }> = [
  { label: 'Find a Fever Doctor', query: 'Find me a good fever doctor near me' },
  { label: 'Book Doctor Appointment', query: 'I want to book a doctor appointment' },
  { label: 'Make a Diet Plan', query: 'Make a balanced diet plan for me' },
  { label: 'Scan Prescription', query: 'Open prescription scanner' },
  { label: 'Medicine Reminders', query: 'Show my medicine reminders' },
  { label: 'Emergency & Nearby Hospital', query: 'Find nearby hospital or emergency help' },
  { label: 'Check Symptoms', query: 'I want to check my symptoms' },
  { label: 'Medical Reports & Profile', query: 'Open my profile and medical reports' },
  { label: 'Read This Page Aloud', query: 'Read this page aloud' },
]

function clientFallbackVoiceRoute(query: string): VoiceGuidanceData & { action: 'navigate' | 'read_page' } {
  const q = query.trim().toLowerCase()
  if (/read (this )?page|listen|पढ़ें|सुनो|वाचा/.test(q)) {
    return {
      action: 'read_page',
      title: 'Reading Current Page',
      spokenMessage: 'Reading this page aloud for you.',
      steps: ['Listen to the page contents', 'Tap Stop Reading anytime to pause'],
    }
  }
  if (/emergency|ambulance|sos|hospital|आपातकाल|एम्बुलेंस|अस्पताल/.test(q)) {
    return {
      action: 'navigate',
      route: '/nearby',
      navigateUrl: '/nearby?type=Emergency',
      title: 'Emergency & Nearby Care',
      spokenMessage: 'Opening Find Care and Emergency Support. Use Emergency SOS or call 112 if urgent.',
      steps: ['Tap Emergency SOS or call 112 / 108.', 'Allow GPS to see nearest hospitals.'],
      emergencyDetected: true,
    }
  }
  if (/book|appointment|doctor|fever.*doctor|specialist|अपॉइंटमेंट|डॉक्टर/.test(q)) {
    const issue = /fever|बुखार/.test(q) ? 'Fever & General Physician' : /skin/.test(q) ? 'Skin & Dermatology' : /heart/.test(q) ? 'Heart & Cardiology' : ''
    return {
      action: 'navigate',
      route: '/doctors',
      navigateUrl: issue ? `/doctors?issue=${encodeURIComponent(issue)}` : '/doctors',
      title: issue ? `Find ${issue} Doctors` : 'Book Doctor Appointment',
      spokenMessage: 'Opening the Doctors page. Choose a doctor near you and tap Book Appointment.',
      steps: [
        'Pick a doctor or filter by specialty.',
        'Tap Book Appointment on the doctor card.',
        'Choose date, time, and confirm your visit.',
      ],
    }
  }
  if (/prescription|medicine|tablet|pill|reminder|दवा|गोली|नुस्खा/.test(q)) {
    const isScan = /scan|photo|upload|नुस्खा/.test(q)
    return {
      action: 'navigate',
      route: '/medicines',
      navigateUrl: isScan ? '/medicines?action=scan' : '/medicines',
      title: 'Medicines & Prescription Scanner',
      spokenMessage: 'Opening Medicines. Tap Scan Prescription to photograph your prescription or log your doses.',
      steps: ['Tap Scan Prescription to capture a prescription.', 'Verify extracted details before saving reminders.'],
    }
  }
  if (/symptom|pain|ache|cough|दर्द|लक्षण/.test(q)) {
    return {
      action: 'navigate',
      route: '/symptoms',
      navigateUrl: '/symptoms',
      title: 'Symptom Awareness',
      spokenMessage: 'Opening Symptom Awareness. Select the painful area on the body map.',
      steps: ['Tap the painful body part.', 'Select severity and submit for guidance.'],
    }
  }
  if (/diet|food|meal|nutrition|water|sleep|alarm|खाना|आहार|पानी|नींद/.test(q)) {
    const isWater = /water|hydration|पानी/.test(q)
    const isSleep = /sleep|bedtime|नींद/.test(q)
    const isMake = /\b(make|create|generate|build|plan)\b/.test(q)
    return {
      action: 'navigate',
      route: '/diet',
      navigateUrl: isWater
        ? '/diet?tab=hydration'
        : isSleep
          ? '/diet?tab=sleep'
          : isMake
            ? `/diet?tab=meals&autoPlan=1&topic=${encodeURIComponent(query.trim())}`
            : '/diet?tab=meals',
      title: 'Diet, Water & Sleep',
      spokenMessage: 'Opening Diet and Lifestyle. Check meal plans, water glasses, and sleep reminders.',
      steps: ['Tap Generate AI Plan or adjust your meal preferences.', 'Enable water or bedtime alarms below.'],
    }
  }
  if (/wellness|yoga|breath|face|योग|स्वस्थ/.test(q)) {
    return {
      action: 'navigate',
      route: '/wellness',
      title: 'Wellness & Yoga',
      spokenMessage: 'Opening Wellness for breathing exercises, yoga, and face wellness scans.',
      steps: ['Choose a guided breathing or yoga routine.'],
    }
  }
  if (/scheme|ayushman|government|योजना/.test(q)) {
    return {
      action: 'navigate',
      route: '/schemes',
      title: 'Government Health Schemes',
      spokenMessage: 'Opening Government Health Schemes.',
      steps: ['Check scheme eligibility and official links.'],
    }
  }
  if (/profile|report|vitals|प्रोफ़ाइल|रिपोर्ट/.test(q)) {
    return {
      action: 'navigate',
      route: '/profile',
      title: 'Profile & Medical Reports',
      spokenMessage: 'Opening Profile & Health History.',
      steps: ['Tap Edit for profile/vitals or upload reports below.'],
    }
  }
  return {
    action: 'navigate',
    route: '/assistant',
    title: 'AI Health Assistant',
    spokenMessage: 'Opening the AI Health Assistant so you can ask your question there.',
    steps: ['Speak or type your health question and tap Send.'],
  }
}

export function VoiceHelperModal({
  open,
  onClose,
  onNavigateWithGuidance,
  onReadPage,
}: {
  open: boolean
  onClose: () => void
  onNavigateWithGuidance: (route: string, guidance: VoiceGuidanceData) => void
  onReadPage: () => void
}) {
  const { tr, lang } = useApp()
  const router = useRouter()
  const pathname = usePathname()
  const langMeta = getLangMeta(lang)
  const recRef = useRef<VoiceSpeechRec | null>(null)
  const latestTranscriptRef = useRef('')

  const [listening, setListening] = useState(false)
  const [speechSupported, setSpeechSupported] = useState(true)
  const [micNote, setMicNote] = useState('')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [answerCard, setAnswerCard] = useState<VoiceGuidanceData | null>(null)
  const [errorMsg, setErrorMsg] = useState('')

  function stopMic() {
    try {
      recRef.current?.stop()
    } catch {
      // ignore stop error
    }
    recRef.current = null
    setListening(false)
  }

  async function processVoiceCommand(rawText: string) {
    const clean = rawText.trim()
    if (!clean || busy) return
    stopMic()
    setBusy(true)
    setErrorMsg('')
    setAnswerCard(null)

    try {
      // Attach GPS coords quietly when command looks location-sensitive (doctor/clinic/hospital/emergency)
      let lat: number | undefined
      let lng: number | undefined
      if (/doctor|clinic|hospital|emergency|near|fever|specialist|cardiologist|dentist|skin|डॉक्टर|अस्पताल/i.test(clean)) {
        try {
          const pos = await getCurrentPositionUnified({ enableHighAccuracy: false, timeout: 4000 })
          lat = pos.lat
          lng = pos.lng
        } catch {
          // fall back cleanly to profile location or city mentioned in command
        }
      }

      const res = await apiFetch<{
        action: 'navigate' | 'read_page' | 'answer' | 'doctors_found'
        route?: string
        navigateUrl?: string
        title: string
        spokenMessage: string
        steps: string[]
        emergencyDetected?: boolean
        doctors?: VoiceDoctorMatch[]
        matchedIssue?: string
        locationUsed?: string
      }>('/api/assistant/voice-intent', {
        method: 'POST',
        timeoutMs: 45000,
        json: { query: clean, currentPath: pathname, lang, ...(lat !== undefined && lng !== undefined ? { lat, lng } : {}) },
      })

      speakOutLoud(res.spokenMessage, langMeta.speechLang || 'en-IN')

      if (res.action === 'read_page') {
        onClose()
        setTimeout(() => onReadPage(), 150)
        return
      }

      const dest = res.navigateUrl || res.route
      if (res.action === 'navigate' && dest) {
        onNavigateWithGuidance(dest, {
          route: res.route,
          navigateUrl: res.navigateUrl,
          title: res.title,
          spokenMessage: res.spokenMessage,
          steps: res.steps || [],
          emergencyDetected: res.emergencyDetected,
        })
        onClose()
        return
      }

      setAnswerCard({
        route: res.route,
        navigateUrl: res.navigateUrl,
        title: res.title,
        spokenMessage: res.spokenMessage,
        steps: res.steps || [],
        emergencyDetected: res.emergencyDetected,
        doctors: res.doctors,
        matchedIssue: res.matchedIssue,
        locationUsed: res.locationUsed,
      })
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        const fallback = clientFallbackVoiceRoute(clean)
        speakOutLoud(fallback.spokenMessage, langMeta.speechLang || 'en-IN')
        if (fallback.action === 'read_page') {
          onClose()
          setTimeout(() => onReadPage(), 150)
          return
        }
        const dest = fallback.navigateUrl || fallback.route
        if (dest) {
          onNavigateWithGuidance(dest, fallback)
          onClose()
          return
        }
      }
      setErrorMsg(err instanceof ApiError ? err.message : tr('Could not process voice command. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  function startMic() {
    if (typeof window === 'undefined') return
    stopSpeech()
    setErrorMsg('')
    const win = window as unknown as {
      SpeechRecognition?: new () => VoiceSpeechRec
      webkitSpeechRecognition?: new () => VoiceSpeechRec
    }
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition
    if (!SpeechRec) {
      setSpeechSupported(false)
      setMicNote(
        tr('Live microphone voice capture is unavailable in this WebView/browser. Tap any large shortcut below or type what you need.'),
      )
      return
    }
    try {
      const rec = new SpeechRec()
      rec.lang = langMeta.speechLang || 'en-IN'
      rec.interimResults = true
      rec.continuous = false
      latestTranscriptRef.current = ''
      rec.onresult = (ev) => {
        const parts: string[] = []
        let hasFinal = false
        for (let i = 0; i < ev.results.length; i++) {
          const item = ev.results[i]
          if (item.isFinal) hasFinal = true
          parts.push(item[0].transcript)
        }
        const combined = parts.join(' ').trim()
        latestTranscriptRef.current = combined
        setQuery(combined)
        if (hasFinal && combined) {
          void processVoiceCommand(combined)
        }
      }
      rec.onerror = (ev) => {
        setListening(false)
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setMicNote(
            tr('Microphone permission denied. Allow mic permission in app/browser settings, or tap a shortcut below.'),
          )
        } else if (ev.error === 'language-not-supported') {
          setMicNote(tr(`Speech recognition for ${langMeta.label} is unavailable on this device. Tap a shortcut or type below.`))
        } else if (ev.error !== 'aborted' && ev.error !== 'no-speech') {
          setMicNote(tr('Could not hear clearly. Tap the mic again or choose a quick option below.'))
        }
      }
      rec.onend = () => {
        setListening(false)
      }
      recRef.current = rec
      rec.start()
      setListening(true)
      setMicNote('')
    } catch {
      setListening(false)
      setSpeechSupported(false)
      setMicNote(tr('Microphone unavailable on this device. Tap any shortcut below or type what you need.'))
    }
  }

  useEffect(() => {
    if (open) {
      setQuery('')
      setErrorMsg('')
      setAnswerCard(null)
      setMicNote('')
      setSpeechSupported(true)
      startMic()
    } else {
      stopMic()
    }
    return () => {
      stopMic()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  return (
    <Modal
      open={open}
      onClose={() => {
        stopMic()
        onClose()
      }}
      title={tr('HEALIX Voice Helper')}
      description={tr('Speak what you want to do (e.g. "I have to book appointment" or "Scan prescription") and HEALIX will open it and guide you.')}
      wide
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-primary/25 bg-secondary/40 p-5 text-center">
          <button
            type="button"
            disabled={busy}
            onClick={() => (listening ? stopMic() : startMic())}
            className={cn(
              'flex size-20 cursor-pointer items-center justify-center rounded-full shadow-lg transition',
              listening
                ? 'animate-pulse bg-destructive text-white'
                : 'bg-primary text-primary-foreground hover:opacity-95',
              busy && 'opacity-60',
            )}
            aria-label={listening ? tr('Stop listening') : tr('Start speaking')}
          >
            {busy ? <Loader2 className="size-8 animate-spin" /> : listening ? <MicOff className="size-8" /> : <Mic className="size-8" />}
          </button>
          <div>
            <p className="text-base font-bold text-foreground">
              {busy
                ? tr('Understanding your request…')
                : listening
                  ? `${tr('Listening… speak now')} (${langMeta.native})`
                  : tr('Tap the microphone to speak')}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {tr('Examples: "I have to book appointment", "Open medicine scanner", "Find nearby hospital"')}
            </p>
          </div>
          {micNote && (
            <p className="rounded-xl bg-card px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200 border border-amber-500/30">
              {micNote}
            </p>
          )}
          {!speechSupported && !micNote && (
            <p className="text-xs text-muted-foreground">{tr('Type or tap a large button below.')}</p>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            void processVoiceCommand(query)
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr('Or type your request / question here…')}
            className={cn(inputClass, 'min-h-12 flex-1 text-base font-medium')}
          />
          <Btn type="submit" disabled={busy || !query.trim()} className="min-h-12 px-5 text-sm font-bold">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Navigation className="size-4" />}
            {tr('Go & Guide Me')}
          </Btn>
        </form>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-xs font-medium text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {answerCard && (
          <div className="flex min-w-0 flex-col gap-3 rounded-2xl border-2 border-primary/30 bg-card p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex min-w-0 items-center gap-2 text-base font-bold text-primary">
                <Sparkles className="size-4 shrink-0" /> <span className="break-words">{answerCard.title}</span>
              </p>
              <Btn
                type="button"
                size="sm"
                variant="outline"
                onClick={() => speakOutLoud(answerCard.spokenMessage, langMeta.speechLang || 'en-IN')}
              >
                <Volume2 className="size-3.5" /> {tr('Listen')}
              </Btn>
            </div>
            <p className="break-words text-sm leading-relaxed text-foreground">{answerCard.spokenMessage}</p>

            {answerCard.doctors && answerCard.doctors.length > 0 && (
              <div className="flex flex-col gap-2">
                {answerCard.doctors.map((doc) => (
                  <div key={doc.id} className="flex flex-col gap-2 rounded-2xl border border-border bg-secondary/30 p-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 font-serif text-base text-primary">
                          <Stethoscope className="size-3.5 shrink-0" />
                          <span className="break-words">{doc.name}</span>
                        </p>
                        <p className="mt-0.5 text-[11px] font-medium text-foreground">
                          {tr(doc.specialty)}
                          {doc.hospital ? ` · ${doc.hospital}` : ''}
                        </p>
                        <p className="mt-0.5 break-words text-[11px] text-muted-foreground">{doc.address}</p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-0.5">
                        {doc.rating !== undefined && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-card px-2 py-0.5 text-[11px] font-semibold text-primary">
                            <Star className="size-3 fill-amber-500 text-amber-500" /> {doc.rating.toFixed(1)}
                          </span>
                        )}
                        {doc.distanceMeters !== undefined && (
                          <span className="text-[10px] text-muted-foreground">
                            {doc.distanceMeters >= 1000
                              ? `${(doc.distanceMeters / 1000).toFixed(1)} km`
                              : `${Math.round(doc.distanceMeters)} m`}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {doc.phone && (
                        <a
                          href={`tel:${doc.phone}`}
                          className="inline-flex h-8 items-center gap-1 rounded-full border border-primary/30 bg-card px-3 text-[11px] font-semibold text-primary"
                        >
                          <Phone className="size-3" /> {doc.phone}
                        </a>
                      )}
                      {doc.googleMapsUri && (
                        <a
                          href={doc.googleMapsUri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-card px-3 text-[11px] font-medium text-foreground"
                        >
                          <MapPin className="size-3" /> {tr('Directions')}
                        </a>
                      )}
                      <Btn
                        type="button"
                        size="sm"
                        onClick={() => {
                          const target = answerCard.navigateUrl || answerCard.route || '/doctors'
                          onClose()
                          router.push(target)
                        }}
                      >
                        {tr('Book in Doctors')} <ArrowRight className="size-3" />
                      </Btn>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {answerCard.steps.length > 0 && (
              <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-foreground">
                {answerCard.steps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            )}

            {answerCard.navigateUrl && (
              <div className="flex justify-end pt-1">
                <Btn
                  type="button"
                  size="sm"
                  onClick={() => {
                    onNavigateWithGuidance(answerCard.navigateUrl!, answerCard)
                    onClose()
                  }}
                >
                  {tr('Open Full Doctors Page')} <ArrowRight className="size-3.5" />
                </Btn>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {tr('One-Tap Voice Shortcuts')}
          </p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {QUICK_VOICE_COMMANDS.map((cmd) => (
              <button
                key={cmd.label}
                type="button"
                disabled={busy}
                onClick={() => {
                  setQuery(cmd.query)
                  void processVoiceCommand(cmd.query)
                }}
                className="flex cursor-pointer items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3.5 py-2.5 text-left text-xs font-semibold text-foreground transition hover:border-primary hover:bg-secondary/50 disabled:opacity-50"
              >
                <span>{tr(cmd.label)}</span>
                <ArrowRight className="size-3.5 shrink-0 text-primary" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  )
}

export function VoiceGuidanceBanner({
  guidance,
  onDismiss,
}: {
  guidance: VoiceGuidanceData | null
  onDismiss: () => void
}) {
  const { tr, lang } = useApp()
  const langMeta = getLangMeta(lang)
  if (!guidance) return null

  return (
    <div
      role="region"
      aria-label="Voice Helper Guide"
      className={cn(
        'mb-5 flex flex-col gap-2.5 rounded-3xl border-2 p-4 shadow-sm',
        guidance.emergencyDetected
          ? 'border-destructive bg-destructive/10'
          : 'border-primary bg-secondary/45',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Mic className="size-4" />
          </span>
          <p className="text-base font-bold text-foreground">{guidance.title}</p>
        </div>
        <div className="flex items-center gap-2">
          <Btn
            type="button"
            size="sm"
            variant="outline"
            onClick={() => speakOutLoud(guidance.spokenMessage, langMeta.speechLang || 'en-IN')}
          >
            <Volume2 className="size-3.5" /> {tr('Listen Again')}
          </Btn>
          <button
            type="button"
            onClick={() => {
              stopSpeech()
              onDismiss()
            }}
            className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-card hover:text-foreground"
            aria-label="Dismiss guidance"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>
      <p className="text-sm font-medium text-foreground">{guidance.spokenMessage}</p>
      {guidance.steps.length > 0 && (
        <ol className="flex flex-col gap-1 text-sm text-foreground">
          {guidance.steps.map((step, i) => (
            <li key={i} className="flex items-start gap-2">
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
                {i + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
