'use client'

import { AnimatePresence, motion } from 'framer-motion'
import {
  Activity,
  AlertTriangle,
  ArrowUp,
  CheckCircle2,
  ClipboardList,
  Eraser,
  FileText,
  Loader2,
  MapPin,
  MessageSquarePlus,
  Mic,
  MicOff,
  Paperclip,
  Phone,
  Pill,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Utensils,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { PictogramBadge } from '@/components/healix/pictograms'
import { Btn, Card, Chip, Field, Modal, Tabs, inputClass } from '@/components/healix/ui'
import { speakOutLoud, stopSpeech } from '@/lib/alarm'
import { ApiError, apiFetch } from '@/lib/api'
import { EMERGENCY_RE } from '@/lib/assistant'
import { EMERGENCY_NUMBERS } from '@/lib/demo-data'
import { getLangMeta } from '@/lib/i18n'
import { useApp } from '@/lib/store'
import { getRegionLabel } from '@/lib/symptoms-data'
import { cn } from '@/lib/utils'

const AWARENESS = [
  { title: 'Know your numbers', body: 'BP, fasting sugar and BMI once a year — earlier if family history.' },
  { title: 'Vaccines aren’t just for kids', body: 'Ask about flu, tetanus and hepatitis B boosters.' },
  { title: 'Early cancer screening', body: 'Women 30+: ask about cervical and breast screening.' },
]

type SpeechRecInstance = {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal?: boolean }> }) => void) | null
  onerror: ((ev: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

function getTurnModuleActions(
  userText: string,
  assistantText: string,
  emergency: boolean | undefined,
  location: string | undefined,
  t: (k: 'ai.connectSymptom' | 'ai.connectDiet' | 'ai.connectMedicine' | 'ai.connectCare') => string,
) {
  const combined = `${userText}\n${assistantText}`.toLowerCase()
  const out: Array<{ key: string; label: string; href: string; kind: 'symptoms' | 'diet' | 'medicines' | 'nearby' }> = []
  if (/pain|ache|fever|cough|headache|stiff|dizzy|nausea|rash|swelling|throat|chest|back|knee|symptom|दर्द|बुखार|खांसी|चक्कर/.test(combined)) {
    out.push({
      key: 'symptoms',
      kind: 'symptoms',
      label: t('ai.connectSymptom'),
      href: `/symptoms?fromAssistant=1&concern=${encodeURIComponent(userText.slice(0, 80))}`,
    })
  }
  if (/diet|meal|food|eat|gas|bloating|acidity|digestion|protein|sugar|nutrition|breakfast|lunch|dinner|आहार|भोजन|खाना|गैस|पाचन/.test(combined)) {
    out.push({
      key: 'diet',
      kind: 'diet',
      label: t('ai.connectDiet'),
      href: `/diet?fromAssistant=1&topic=${encodeURIComponent(userText.slice(0, 80))}`,
    })
  }
  if (/medicine|tablet|pill|dose|dosage|capsule|syrup|reminder|prescription|timing|दवा|गोली|खुराक|रिमाइंडर/.test(combined)) {
    out.push({
      key: 'medicines',
      kind: 'medicines',
      label: t('ai.connectMedicine'),
      href: `/medicines?fromAssistant=1&instructions=${encodeURIComponent(`From AI chat: ${userText.slice(0, 80)}`)}`,
    })
  }
  if (emergency || /doctor|hospital|clinic|specialist|emergency|checkup|डॉक्टर|अस्पताल|क्लिनिक/.test(combined)) {
    const loc = location ? `&q=${encodeURIComponent(location)}` : ''
    out.push({
      key: 'nearby',
      kind: 'nearby',
      label: t('ai.connectCare'),
      href: `/nearby?fromAssistant=1${loc}${emergency ? '&type=Emergency' : ''}`,
    })
  }
  return out
}

export function Assistant() {
  const params = useSearchParams()
  const linkedAssessmentId = params.get('assessmentId') || undefined
  const { data, lang, t, tr, sendChat, deleteConversation, uploadDocument } = useApp()
  const [activeId, setActiveId] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [attachment, setAttachment] = useState<{ id: string; name: string } | null>(null)
  const [includeSymptoms, setIncludeSymptoms] = useState(Boolean(linkedAssessmentId))
  const [uploading, setUploading] = useState(false)
  const [typing, setTyping] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [listening, setListening] = useState(false)
  const [speakingIdx, setSpeakingIdx] = useState<number | null>(null)
  const [voiceMuted, setVoiceMuted] = useState(false)
  const recognitionRef = useRef<SpeechRecInstance | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const langMeta = getLangMeta(lang)

  const chats = data?.chats ?? []
  const active = chats.find((c) => c.id === activeId) ?? null
  const messages = active?.messages ?? []
  const emergency = messages.some((m) => m.emergencyDetected || (m.role === 'user' && EMERGENCY_RE.test(m.content)))
  const linkedAssessment = linkedAssessmentId
    ? data?.symptomAssessments?.find((s) => s.id === linkedAssessmentId)
    : undefined

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages.length, typing])

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop()
      stopSpeech()
    }
  }, [])

  if (!data) return null

  function toggleVoiceInput() {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop()
      setListening(false)
      return
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecInstance
      webkitSpeechRecognition?: new () => SpeechRecInstance
    }
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition
    if (!SpeechRec) {
      toast.error(
        tr(`Voice typing is not supported in this browser for ${langMeta.label}. You can type directly using your keyboard.`),
      )
      return
    }
    try {
      const rec = new SpeechRec()
      rec.lang = langMeta.speechLang
      rec.interimResults = true
      rec.continuous = false
      const prefix = input.trim() ? `${input.trim()} ` : ''
      rec.onresult = (ev) => {
        const parts: string[] = []
        for (let i = 0; i < ev.results.length; i++) {
          parts.push(ev.results[i][0].transcript)
        }
        setInput(`${prefix}${parts.join(' ').trim()}`)
      }
      rec.onerror = (ev) => {
        setListening(false)
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          toast.error(tr('Microphone permission was denied. Allow mic access in browser settings or type your message.'))
        } else if (ev.error === 'language-not-supported') {
          toast.error(tr(`Speech recognition for ${langMeta.label} is unavailable on this device. Please type your message.`))
        } else if (ev.error !== 'aborted') {
          toast.error(tr('Could not capture clear speech. Please try again.'))
        }
      }
      rec.onend = () => setListening(false)
      recognitionRef.current = rec
      rec.start()
      setListening(true)
    } catch {
      setListening(false)
      toast.error(tr('Unable to start microphone input on this browser.'))
    }
  }

  function stopSpeaking() {
    stopSpeech()
    setSpeakingIdx(null)
  }

  function speakMessage(idx: number, text: string) {
    if (voiceMuted) {
      setVoiceMuted(false)
    }
    if (speakingIdx === idx) {
      stopSpeaking()
      return
    }
    setSpeakingIdx(idx)
    const ok = speakOutLoud(text, langMeta.speechLang || 'en-IN', () => setSpeakingIdx(null))
    if (!ok) {
      setSpeakingIdx(null)
      toast.error(tr('Voice playback is unavailable on this device.'))
    }
  }

  async function send(text: string) {
    const content = text.trim() || (attachment ? `Please explain this report: ${attachment.name}` : '')
    if (!content || typing || uploading) return
    const file = attachment
    setInput('')
    setAttachment(null)
    setTyping(true)
    const updatedConvo = await sendChat({
      conversationId: active?.id,
      message: content,
      attachmentId: file?.id,
      includeSymptoms,
      assessmentId: linkedAssessmentId,
    })
    setTyping(false)
    if (updatedConvo) {
      setActiveId(updatedConvo.id)
    } else {
      setInput(text)
      if (file) setAttachment(file)
    }
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    if (f.size > 10 * 1024 * 1024) return toast.error(tr('File is larger than 10 MB'))
    if (!/\.(pdf|png|jpe?g)$/i.test(f.name)) return toast.error(tr('Please upload a PDF, PNG or JPG'))
    setUploading(true)
    const doc = await uploadDocument(f, 'report')
    setUploading(false)
    if (doc) {
      setAttachment({ id: doc.id, name: doc.name })
      toast.success(tr('Report uploaded securely'), { description: tr('Ready for AI analysis and saved in your records.') })
    }
  }

  async function clearCurrentChat() {
    if (!active) return
    await deleteConversation(active.id)
    setActiveId(null)
    toast(tr('Conversation cleared'))
  }

  const history = (
    <div className="flex flex-col gap-3">
      <Btn variant="outline" className="w-full" onClick={() => { setActiveId(null); setShowHistory(false) }}>
        <MessageSquarePlus /> {t('ai.newChat')}
      </Btn>
      <p className="px-1 pt-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t('ai.history')}</p>
      {chats.length === 0 && <p className="px-1 text-sm text-muted-foreground">{tr('No conversations yet.')}</p>}
      <ul className="flex flex-col gap-1">
        {chats.map((c) => (
          <li key={c.id} className="group flex items-center gap-1">
            <button type="button" onClick={() => { setActiveId(c.id); setShowHistory(false) }} className={cn('flex min-w-0 flex-1 cursor-pointer flex-col rounded-xl px-3 py-2 text-left transition', c.id === activeId ? 'bg-secondary' : 'hover:bg-muted')}>
              <span className="truncate text-sm font-medium text-foreground">{c.title}</span>
              <span className="text-xs text-muted-foreground">{new Date(c.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · {c.messages.length} {tr('messages')}</span>
            </button>
            <button type="button" onClick={async () => { await deleteConversation(c.id); if (c.id === activeId) setActiveId(null); toast(tr('Conversation deleted')) }} className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground opacity-100 hover:bg-muted hover:text-destructive lg:opacity-0 lg:group-hover:opacity-100 lg:focus:opacity-100" aria-label={`Delete ${c.title}`}>
              <Trash2 className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )

  const [summaryBusy, setSummaryBusy] = useState(false)
  const [summaryText, setSummaryText] = useState('')
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [assistantTab, setAssistantTab] = useState<'chat' | 'patterns' | 'myths' | 'prep'>('chat')

  // Health Pattern Detection state
  const [patternBusy, setPatternBusy] = useState(false)
  const [patternData, setPatternData] = useState<{
    overview: string
    patterns: Array<{ category: string; pattern: string; impact: string; action: string; severity: 'positive' | 'watch' | 'attention' }>
  } | null>(null)

  // Health Myth Buster state
  const [mythClaim, setMythClaim] = useState('')
  const [mythBusy, setMythBusy] = useState(false)
  const [mythResult, setMythResult] = useState<{
    verdict: 'Myth' | 'Fact' | 'Nuanced'
    headline: string
    explanation: string
    safeTakeaway: string
  } | null>(null)

  // Doctor Visit Prep state
  const [visitGoal, setVisitGoal] = useState('')
  const [prepBusy, setPrepBusy] = useState(false)
  const [prepResult, setPrepResult] = useState<{
    clinicalSnapshot: string
    questionsToAsk: string[]
    recordsToBring: string[]
    redFlagsToMention: string[]
  } | null>(null)
  const [mobileEmergencyOpen, setMobileEmergencyOpen] = useState(false)

  async function runPatternDetection() {
    setPatternBusy(true)
    try {
      const res = await apiFetch<NonNullable<typeof patternData>>('/api/assistant/patterns', {
        method: 'POST',
        timeoutMs: 45000,
        json: { lang },
      })
      setPatternData(res)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tr('Could not analyze health patterns right now.'))
    } finally {
      setPatternBusy(false)
    }
  }

  async function runMythBuster(claimOverride?: string) {
    const claim = (claimOverride ?? mythClaim).trim()
    if (claim.length < 4) return toast.error(tr('Enter a health claim or myth to verify.'))
    if (claimOverride) setMythClaim(claimOverride)
    setMythBusy(true)
    try {
      const res = await apiFetch<NonNullable<typeof mythResult>>('/api/assistant/myth-buster', {
        method: 'POST',
        timeoutMs: 45000,
        json: { claim, lang },
      })
      setMythResult(res)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tr('Could not verify this health claim right now.'))
    } finally {
      setMythBusy(false)
    }
  }

  async function runDoctorPrep() {
    setPrepBusy(true)
    try {
      const res = await apiFetch<NonNullable<typeof prepResult>>('/api/assistant/doctor-prep', {
        method: 'POST',
        timeoutMs: 45000,
        json: { visitGoal: visitGoal.trim() || undefined, conversationId: active?.id, lang },
      })
      setPrepResult(res)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tr('Could not prepare consultation guide right now.'))
    } finally {
      setPrepBusy(false)
    }
  }

  async function openConsultationSummary() {
    setSummaryBusy(true)
    try {
      const res = await apiFetch<{ summary: string }>('/api/assistant/consultation-summary', {
        method: 'POST',
        timeoutMs: 45000,
        json: { conversationId: active?.id, lang },
      })
      setSummaryText(res.summary)
      setSummaryOpen(true)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tr('Could not generate consultation summary.'))
    } finally {
      setSummaryBusy(false)
    }
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-3 sm:gap-6">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-4">
        <div className="flex min-w-0 flex-col gap-1 sm:gap-2">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-medium text-primary sm:px-3 sm:py-1 sm:text-xs">
              <Sparkles className="size-3 sm:size-3.5" /> Gemini AI · {tr(data.profile.consent?.aiContextGranted ? 'Context on' : 'Sharing off')}
            </span>
            {linkedAssessment && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/25 px-2.5 py-0.5 text-[11px] font-medium text-accent-foreground sm:px-3 sm:py-1 sm:text-xs">
                {tr('Linked')}: {linkedAssessment.regions.map((r) => tr(getRegionLabel(r))).join(', ')}
              </span>
            )}
            <button
              type="button"
              onClick={() => setMobileEmergencyOpen((v) => !v)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-destructive/30 bg-destructive/10 px-2.5 py-0.5 text-[11px] font-semibold text-destructive lg:hidden"
            >
              <AlertTriangle className="size-3" /> {tr('SOS / Help')}
            </button>
          </div>
          <h1 className="text-display break-words text-2xl text-primary sm:text-4xl md:text-5xl">{t('ai.title')}</h1>
        </div>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-1.5 sm:w-auto sm:gap-2">
          {speakingIdx !== null && (
            <Btn variant="outline" size="sm" onClick={stopSpeaking}>
              <VolumeX /> {t('ai.ttsStop')}
            </Btn>
          )}
          <Btn
            variant="ghost"
            size="sm"
            onClick={() => {
              if (!voiceMuted) stopSpeaking()
              setVoiceMuted((v) => !v)
            }}
            title={t('ai.ttsMute')}
          >
            {voiceMuted ? <VolumeX /> : <Volume2 />}
          </Btn>
          {active && (
            <Btn variant="secondary" size="sm" disabled={summaryBusy} onClick={openConsultationSummary}>
              <FileText className="size-3.5" /> {summaryBusy ? tr('Summarizing...') : tr('Consultation Summary')}
            </Btn>
          )}
          <Link
            href="/symptoms"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground hover:border-primary/40"
          >
            <Activity className="size-3.5 text-primary" /> {tr('Body Map')}
          </Link>
          {active && (
            <Btn variant="ghost" size="sm" onClick={clearCurrentChat}>
              <Eraser /> {t('ai.clearChat')}
            </Btn>
          )}
          <Btn variant="outline" className="lg:hidden" onClick={() => setShowHistory(true)}>{t('ai.history')} ({chats.length})</Btn>
        </div>
      </div>

      <Tabs
        tabs={[
          { id: 'chat', label: tr('AI Health Chat') },
          { id: 'patterns', label: tr('Health Pattern Detection') },
          { id: 'myths', label: tr('Health Myth Buster') },
          { id: 'prep', label: tr('Doctor Visit Prep') },
        ]}
        value={assistantTab}
        onChange={setAssistantTab}
        className="self-start"
      />

      {assistantTab === 'chat' && (
      <div className="grid gap-5 lg:grid-cols-[260px_1fr_260px]">
        <aside className="hidden lg:block">{history}</aside>

        <Card className="flex h-[calc(100dvh-15.5rem)] min-h-[410px] max-h-[680px] min-w-0 flex-col p-0 sm:h-[min(70dvh,680px)] md:p-0">
          <div ref={scrollRef} className="flex flex-1 flex-col gap-4 overflow-y-auto p-3.5 sm:gap-5 sm:p-5 md:p-7" aria-live="polite">
            {messages.length === 0 ? (
              <div className="m-auto flex max-w-md flex-col items-center gap-5 text-center">
                <PictogramBadge name="assistant" size="xl" animate />
                <div className="flex flex-col gap-2">
                  <p className="font-serif text-3xl text-primary text-balance">{t('ai.welcomeTitle')}</p>
                  <p className="text-sm leading-relaxed text-muted-foreground">{t('ai.welcomeSub')}</p>
                </div>
                <div className="flex flex-col gap-2 self-stretch">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t('ai.suggested')}</p>
                  {linkedAssessment && (
                    <button
                      type="button"
                      onClick={() => send(`Please help me understand my recent symptom assessment for ${linkedAssessment.regions.map(getRegionLabel).join(', ')}.`)}
                      className="cursor-pointer rounded-2xl border border-primary/40 bg-secondary/40 px-4 py-3 text-left text-sm font-medium text-primary transition hover:bg-secondary/70"
                    >
                      {tr(`Discuss my ${linkedAssessment.regions.map(getRegionLabel).join(', ')} symptom check`)}
                    </button>
                  )}
                  {([t('ai.sugg1'), t('ai.sugg2'), t('ai.sugg3'), t('ai.sugg4')] as const).map((q) => (
                    <button key={q} type="button" onClick={() => send(q)} className="cursor-pointer rounded-2xl border border-border px-4 py-3 text-left text-sm text-foreground transition hover:border-primary/40 hover:bg-secondary/40">
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {emergency && (
                  <div role="alert" className="flex items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <span>{tr('If this is happening now, call 112 or 108 immediately.')} (<a href="tel:112" className="font-semibold underline">112</a> / <a href="tel:108" className="font-semibold underline">108</a>)</span>
                  </div>
                )}
                {messages.map((m, i) => {
                  const prevUser = m.role === 'assistant' && i > 0 ? messages[i - 1]?.content || '' : ''
                  const actions =
                    m.role === 'assistant'
                      ? getTurnModuleActions(prevUser, m.content, m.emergencyDetected, data.profile.location, t)
                      : []
                  return (
                    <motion.div key={m.ts + i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cn('flex gap-3', m.role === 'user' && 'flex-row-reverse')}>
                      {m.role === 'assistant' && <PictogramBadge name="assistant" size="sm" />}
                      <div className="flex max-w-[85%] flex-col gap-2">
                        <div className={cn('flex flex-col gap-2 rounded-3xl px-5 py-3.5 text-sm leading-relaxed', m.role === 'user' ? 'rounded-tr-md bg-primary text-primary-foreground' : 'rounded-tl-md bg-secondary/60 text-foreground')}>
                          {m.attachment && (
                            <span className={cn('inline-flex items-center gap-2 self-start rounded-xl px-3 py-1.5 text-xs', m.role === 'user' ? 'bg-primary-foreground/15' : 'bg-card')}>
                              <FileText className="size-3.5" /> {m.attachment}
                            </span>
                          )}
                          <p className="whitespace-pre-line">{m.content}</p>
                          {m.role === 'assistant' && (
                            <div className="flex items-center justify-end pt-1">
                              <button
                                type="button"
                                onClick={() => speakMessage(i, m.content)}
                                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-card/80 px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-card"
                              >
                                {speakingIdx === i ? <VolumeX className="size-3" /> : <Volume2 className="size-3" />}
                                {speakingIdx === i ? t('ai.ttsStop') : t('ai.ttsListen')}
                              </button>
                            </div>
                          )}
                        </div>
                        {actions.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 px-1">
                            {actions.map((act) => (
                              <Link
                                key={act.key}
                                href={act.href}
                                className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-card px-3 py-1 text-xs font-medium text-primary transition hover:bg-secondary/50"
                              >
                                {act.kind === 'symptoms' && <Activity className="size-3.5" />}
                                {act.kind === 'diet' && <Utensils className="size-3.5" />}
                                {act.kind === 'medicines' && <Pill className="size-3.5" />}
                                {act.kind === 'nearby' && <MapPin className="size-3.5" />}
                                {act.label}
                              </Link>
                            ))}
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )
                })}
                {typing && (
                  <div className="flex items-center gap-3">
                    <PictogramBadge name="assistant" size="sm" />
                    <div className="flex gap-1 rounded-3xl bg-secondary/60 px-5 py-4" aria-label={tr('Healix is typing')}>
                      {[0, 1, 2].map((i) => (
                        <motion.span key={i} className="size-1.5 rounded-full bg-primary" animate={{ opacity: [0.3, 1, 0.3] }} transition={{ duration: 1, repeat: Infinity, delay: i * 0.15 }} />
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <form onSubmit={(e) => { e.preventDefault(); send(input) }} className="flex flex-col gap-2 border-t border-border p-3 md:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              {(data.symptomAssessments?.length ?? 0) > 0 && (
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={includeSymptoms}
                    onChange={(e) => setIncludeSymptoms(e.target.checked)}
                    className="size-3.5 accent-[var(--primary)]"
                  />
                  <span>{t('ai.includeSymptoms')}</span>
                </label>
              )}
              {attachment && (
                <span className="inline-flex items-center gap-2 rounded-full bg-secondary px-3 py-1 text-xs text-primary">
                  <FileText className="size-3.5" /> {attachment.name}
                  <button type="button" onClick={() => setAttachment(null)} className="cursor-pointer" aria-label="Remove attachment"><X className="size-3.5" /></button>
                </span>
              )}
            </div>
            <div className="flex items-end gap-2">
              <input ref={fileRef} type="file" accept=".pdf,.png,.jpg,.jpeg" className="sr-only" onChange={onFile} aria-label={t('ai.uploadReport')} tabIndex={-1} />
              <Btn variant="ghost" className="size-11 shrink-0 px-0" disabled={uploading} onClick={() => fileRef.current?.click()} aria-label={t('ai.uploadReport')} title={t('ai.uploadReport')}>
                <Paperclip />
              </Btn>
              <Btn
                variant={listening ? 'coral' : 'ghost'}
                className={cn('size-11 shrink-0 px-0', listening && 'animate-pulse')}
                onClick={toggleVoiceInput}
                aria-label={listening ? t('ai.voiceStop') : t('ai.voiceStart')}
                title={listening ? t('ai.voiceStop') : `${t('ai.voiceStart')} (${langMeta.native})`}
              >
                {listening ? <MicOff /> : <Mic />}
              </Btn>
              <label htmlFor="chat-input" className="sr-only">{t('ai.placeholder')}</label>
              <textarea
                id="chat-input"
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                    e.preventDefault()
                    send(input)
                  }
                }}
                placeholder={listening ? t('ai.voiceListening') : t('ai.placeholder')}
                className="max-h-32 min-h-11 flex-1 resize-none rounded-2xl border border-border bg-background px-4 py-3 text-sm outline-none focus:border-primary/50"
              />
              <Btn type="submit" className="size-11 shrink-0 px-0" disabled={typing || uploading || (!input.trim() && !attachment)} aria-label="Send">
                <ArrowUp />
              </Btn>
            </div>
            {listening && (
              <p className="px-1 text-xs font-medium text-accent-foreground">
                {t('ai.voiceListening')} ({langMeta.native})
              </p>
            )}
            <p className="px-1 text-xs text-muted-foreground">{t('ai.disclaimer')}</p>
          </form>
        </Card>

        <aside className={cn('flex-col gap-4', mobileEmergencyOpen ? 'flex' : 'hidden lg:flex')}>
          <Card className="flex flex-col gap-3 border-destructive/20 bg-destructive/5">
            <p className="flex items-center gap-2 font-medium text-destructive"><AlertTriangle className="size-4" /> {t('ai.emergencyTitle')}</p>
            <p className="text-sm leading-relaxed text-foreground">{t('ai.emergencySub')}</p>
            <ul className="flex flex-col gap-1.5">
              {EMERGENCY_NUMBERS.map((n) => (
                <li key={n.number}>
                  <a href={`tel:${n.number}`} className="flex items-center justify-between rounded-xl bg-card px-3 py-2 text-sm hover:bg-muted">
                    <span className="text-foreground">{tr(n.label)}</span>
                    <span className="flex items-center gap-1.5 font-semibold text-destructive"><Phone className="size-3.5" /> {n.number}</span>
                  </a>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="flex flex-col gap-3">
            <p className="font-medium text-foreground">{t('ai.awarenessTitle')}</p>
            <ul className="flex flex-col gap-3">
              {AWARENESS.map((a) => (
                <li key={a.title} className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium text-primary">{tr(a.title)}</span>
                  <span className="text-sm leading-relaxed text-muted-foreground">{tr(a.body)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </aside>
      </div>
      )}

      {assistantTab === 'patterns' && (
        <Card className="flex w-full min-w-0 flex-col gap-4 sm:gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                {tr('Behavioral & Health Intelligence')}
              </p>
              <h2 className="break-words font-serif text-xl text-primary sm:text-2xl">{tr('Health Pattern Detection')}</h2>
              <p className="mt-1 break-words text-xs leading-relaxed text-muted-foreground sm:text-sm">
                {tr('Detects habits and correlations across your hydration, sleep, meals, medicines, and symptom logs.')}
              </p>
            </div>
            <Btn type="button" disabled={patternBusy} onClick={runPatternDetection} className="w-full sm:w-auto">
              {patternBusy ? <Loader2 className="size-4 animate-spin" /> : <TrendingUp className="size-4" />}
              {patternBusy ? tr('Detecting patterns...') : tr('Detect my health patterns')}
            </Btn>
          </div>

          {!patternData ? (
            <div className="rounded-2xl border border-dashed border-border bg-secondary/20 p-5 text-center text-xs text-muted-foreground sm:p-8 sm:text-sm">
              {tr('Click "Detect my health patterns" to analyze your recent logs, sleep/hydration habits, and symptoms.')}
            </div>
          ) : (
            <div className="flex min-w-0 flex-col gap-4">
              <p className="break-words rounded-2xl bg-secondary/45 px-4 py-3 text-sm leading-relaxed text-foreground">
                {patternData.overview}
              </p>
              <div className="grid min-w-0 gap-3 md:grid-cols-2">
                {patternData.patterns.map((p, idx) => (
                  <div
                    key={idx}
                    className={cn(
                      'flex min-w-0 flex-col gap-2 rounded-2xl border p-4 text-xs',
                      p.severity === 'attention'
                        ? 'border-destructive/30 bg-destructive/5'
                        : p.severity === 'positive'
                          ? 'border-primary/25 bg-secondary/35'
                          : 'border-border bg-card',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold uppercase tracking-wider text-primary">{p.category}</span>
                      <span className="rounded-full bg-card px-2.5 py-0.5 text-[10px] font-semibold uppercase text-foreground">
                        {tr(p.severity === 'positive' ? 'Positive habit' : p.severity === 'attention' ? 'Needs attention' : 'Watch')}
                      </span>
                    </div>
                    <p className="break-words text-sm font-medium text-foreground">{p.pattern}</p>
                    <p className="break-words text-muted-foreground">{p.impact}</p>
                    <p className="mt-auto break-words rounded-xl bg-card px-3 py-2 font-medium text-primary">
                      {tr('Suggested action')}: {p.action}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}

      {assistantTab === 'myths' && (
        <Card className="flex w-full min-w-0 flex-col gap-4 sm:gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                {tr('Evidence-Based Fact Check')}
              </p>
              <h2 className="break-words font-serif text-xl text-primary sm:text-2xl">{tr('Health Myth Buster')}</h2>
              <p className="mt-1 break-words text-xs leading-relaxed text-muted-foreground sm:text-sm">
                {tr('Check common home remedies, diet claims, and health beliefs with clear science-backed explanations.')}
              </p>
            </div>
            <ShieldCheck className="size-6 shrink-0 text-primary" />
          </div>

          <div className="flex w-full min-w-0 flex-wrap gap-2">
            {[
              'Drinking cold water causes fever or sore throat',
              'Skipping breakfast always helps weight loss',
              'Eating fruit at night turns straight into fat',
              'You must drink 8 glasses even if you eat watery foods',
            ].map((sample) => (
              <Chip
                key={sample}
                active={mythClaim === sample}
                onClick={() => void runMythBuster(sample)}
                className="h-auto min-h-9 w-full justify-start rounded-2xl py-2 text-left leading-snug whitespace-normal break-words sm:w-auto sm:rounded-full sm:px-4"
              >
                {tr(sample)}
              </Chip>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              void runMythBuster()
            }}
            className="flex w-full min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap"
          >
            <input
              value={mythClaim}
              onChange={(e) => setMythClaim(e.target.value)}
              placeholder={tr('Type any health myth or claim to verify...')}
              className={cn(inputClass, 'w-full min-w-0 sm:min-w-[240px] sm:flex-1')}
            />
            <Btn type="submit" disabled={mythBusy} className="w-full sm:w-auto">
              {mythBusy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
              {tr('Verify claim')}
            </Btn>
          </form>

          {mythResult && (
            <div className="flex w-full min-w-0 flex-col gap-3 rounded-2xl border border-primary/20 bg-secondary/35 p-4 sm:p-5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    'rounded-full px-3 py-1 text-xs font-semibold uppercase',
                    mythResult.verdict === 'Myth'
                      ? 'bg-destructive/15 text-destructive'
                      : mythResult.verdict === 'Fact'
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-amber-500/20 text-amber-800',
                  )}
                >
                  {tr(mythResult.verdict)}
                </span>
                <p className="min-w-0 flex-1 break-words font-serif text-lg text-foreground sm:text-xl">{mythResult.headline}</p>
              </div>
              <p className="break-words text-sm leading-relaxed text-muted-foreground">{mythResult.explanation}</p>
              {mythResult.safeTakeaway && (
                <p className="break-words rounded-xl bg-card px-4 py-2.5 text-xs font-medium text-primary">
                  {tr('Safe takeaway')}: {mythResult.safeTakeaway}
                </p>
              )}
            </div>
          )}
        </Card>
      )}

      {assistantTab === 'prep' && (
        <Card className="flex w-full min-w-0 flex-col gap-4 sm:gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                {tr('Consultation Checklist')}
              </p>
              <h2 className="break-words font-serif text-xl text-primary sm:text-2xl">{tr('Doctor Visit Prep & Questions')}</h2>
              <p className="mt-1 break-words text-xs leading-relaxed text-muted-foreground sm:text-sm">
                {tr('Combines your profile, active medicines, symptoms, and recent chat into tailored questions to ask your doctor.')}
              </p>
            </div>
            <ClipboardList className="size-6 shrink-0 text-primary" />
          </div>

          <div className="flex w-full min-w-0 flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-end">
            <div className="w-full min-w-0 sm:min-w-[240px] sm:flex-1">
              <Field label={tr('What is your upcoming visit for? (optional)')}>
                <input
                  value={visitGoal}
                  onChange={(e) => setVisitGoal(e.target.value)}
                  placeholder={tr('e.g. Persistent headaches, blood pressure follow-up, knee pain')}
                  className={inputClass}
                />
              </Field>
            </div>
            <div className="flex items-end">
              <Btn type="button" disabled={prepBusy} onClick={runDoctorPrep} className="w-full sm:w-auto">
                {prepBusy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                {prepBusy ? tr('Preparing checklist...') : tr('Generate Doctor Visit Prep')}
              </Btn>
            </div>
          </div>

          {prepResult && (
            <div className="flex flex-col gap-4">
              <div className="rounded-2xl bg-secondary/40 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">{tr('Snapshot for your Doctor')}</p>
                <p className="mt-1 text-sm leading-relaxed text-foreground">{prepResult.clinicalSnapshot}</p>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-border bg-card p-4">
                  <p className="font-serif text-lg text-primary">{tr('Questions to Ask Your Doctor')}</p>
                  <ul className="mt-2.5 flex flex-col gap-2 text-sm text-foreground">
                    {prepResult.questionsToAsk.map((q, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                        <span>{q}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="flex flex-col gap-3">
                  <div className="rounded-2xl border border-border bg-card p-4">
                    <p className="font-serif text-lg text-primary">{tr('Records & Strips to Bring')}</p>
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                      {prepResult.recordsToBring.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                  {prepResult.redFlagsToMention.length > 0 && (
                    <div className="rounded-2xl border border-destructive/25 bg-destructive/5 p-4">
                      <p className="text-xs font-semibold uppercase tracking-wider text-destructive">{tr('Don’t Forget to Mention')}</p>
                      <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-foreground">
                        {prepResult.redFlagsToMention.map((rf, i) => (
                          <li key={i}>{rf}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end">
                <Btn
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const txt = [
                      `Snapshot: ${prepResult.clinicalSnapshot}`,
                      '',
                      'Questions for Doctor:',
                      ...prepResult.questionsToAsk.map((q, i) => `${i + 1}. ${q}`),
                      '',
                      'Records to Bring:',
                      ...prepResult.recordsToBring.map((r) => `- ${r}`),
                    ].join('\n')
                    navigator.clipboard?.writeText(txt)
                    toast.success(tr('Doctor visit prep copied'))
                  }}
                >
                  {tr('Copy Visit Checklist')}
                </Btn>
              </div>
            </div>
          )}
        </Card>
      )}

      <AnimatePresence>
        {showHistory && (
          <motion.div className="fixed inset-0 z-50 bg-foreground/30 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setShowHistory(false)}>
            <motion.div role="dialog" aria-modal="true" aria-label={t('ai.history')} className="absolute inset-y-0 left-0 w-[85%] max-w-sm overflow-y-auto bg-card p-5" initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }} transition={{ type: 'spring', damping: 30, stiffness: 320 }} onClick={(e) => e.stopPropagation()}>
              {history}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <Modal open={summaryOpen} onClose={() => setSummaryOpen(false)} title={tr('Doctor Consultation Summary')} wide>
        <div className="flex flex-col gap-4">
          <pre className="max-h-96 overflow-y-auto whitespace-pre-wrap rounded-2xl bg-secondary/40 p-4 font-sans text-sm leading-relaxed text-foreground">
            {summaryText}
          </pre>
          <div className="flex justify-end gap-2">
            <Btn
              type="button"
              variant="secondary"
              onClick={() => {
                navigator.clipboard?.writeText(summaryText)
                toast.success(tr('Summary copied'))
              }}
            >
              {tr('Copy')}
            </Btn>
            <Btn type="button" onClick={() => setSummaryOpen(false)}>
              {t('common.close')}
            </Btn>
          </div>
        </div>
      </Modal>
    </div>
  )
}
