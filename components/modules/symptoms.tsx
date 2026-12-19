'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Dumbbell,
  History,
  Loader2,
  MapPin,
  MessageSquare,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Body3D, type SelectedBodyPoint } from '@/components/healix/body-3d'
import { FaceBodyScanner } from '@/components/modules/face-body-scanner'
import { Btn, Card, Chip, CollapsibleCard, Field, Modal, PageHeader, Tabs, inputClass } from '@/components/healix/ui'
import type { SymptomAssessmentItem } from '@/lib/health'
import { useApp } from '@/lib/store'
import {
  ASSOCIATED_SYMPTOMS,
  BODY_REGIONS,
  DURATIONS,
  PAIN_TYPES,
  getRegionLabel,
  type BodyRegionId,
} from '@/lib/symptoms-data'
import { cn } from '@/lib/utils'

export function Symptoms() {
  const params = useSearchParams()
  const assistantConcern = (params.get('concern') || '').trim()
  const { t, tr, data, submitSymptomAssessment, deleteSymptomAssessment } = useApp()
  const [tab, setTab] = useState<'check' | 'scanner' | 'history'>(
    params.get('tab') === 'scanner' ? 'scanner' : params.get('tab') === 'history' ? 'history' : 'check',
  )
  const [view, setView] = useState<'front' | 'back'>('front')
  const [regions, setRegions] = useState<BodyRegionId[]>([])
  const [selectedPoints, setSelectedPoints] = useState<SelectedBodyPoint[]>([])
  const [symptomSearch, setSymptomSearch] = useState('')
  const [symptoms, setSymptoms] = useState<string[]>([])
  const [customDescription, setCustomDescription] = useState(assistantConcern)
  const [duration, setDuration] = useState<string>('1–3 days')
  const [severity, setSeverity] = useState<'mild' | 'moderate' | 'severe'>('mild')
  const [painType, setPainType] = useState<string>('None / not painful')
  const [associatedSymptoms, setAssociatedSymptoms] = useState<string[]>([])
  const [followUpAnswers, setFollowUpAnswers] = useState<Record<string, string>>({})
  const [generating, setGenerating] = useState(false)
  const [activeReport, setActiveReport] = useState<SymptomAssessmentItem | null>(null)
  const [painPopupOpen, setPainPopupOpen] = useState(false)
  const [mobileStep, setMobileStep] = useState<'body' | 'form'>('body')
  const [partSheetRegion, setPartSheetRegion] = useState<{ region: BodyRegionId; pointLabel?: string } | null>(null)

  function getPractitionerRecommendation(input: {
    regions: string[]
    symptoms: string[]
    customDescription?: string
    painType?: string
    severity: string
    associatedSymptoms?: string[]
    emergencyDetected?: boolean
  }): {
    isExtremePain: boolean
    specialistTitle: string
    secondaryOption: string
    issueParam: string
    guidance: string
    urgentHospitalAdvised: boolean
  } {
    const rSet = new Set(input.regions)
    const text = `${input.symptoms.join(' ')} ${input.customDescription || ''} ${input.painType || ''} ${(input.associatedSymptoms || []).join(' ')}`.toLowerCase()
    const isExtremePain =
      input.severity === 'severe' ||
      Boolean(input.emergencyDetected) ||
      /extreme|unbearable|excruciating|severe|sharp|intense/i.test(text)

    if (rSet.has('chest') || /chest pain|shortness of breath|palpitation|breathless/i.test(text)) {
      return {
        isExtremePain,
        specialistTitle: 'Emergency Physician or Cardiologist',
        secondaryOption: 'Pulmonologist (for breathing/lung symptoms)',
        issueParam: 'Heart & Cardiology',
        guidance:
          'Extreme chest pain or breathing difficulty requires immediate medical evaluation first—call 112/108 or visit an emergency room before scheduling routine clinic visits.',
        urgentHospitalAdvised: true,
      }
    }
    if (rSet.has('head') && /vision|eye|blur/i.test(text)) {
      return {
        isExtremePain,
        specialistTitle: 'Ophthalmologist (Eye Specialist) or Neurologist',
        secondaryOption: 'General Physician or Emergency Care if sudden onset',
        issueParam: 'Ophthalmology',
        guidance: 'Severe head/eye pain with vision symptoms warrants prompt evaluation by an eye specialist or neurologist.',
        urgentHospitalAdvised: Boolean(input.emergencyDetected),
      }
    }
    if (/earache|sinus|sore throat|swallow|ent/i.test(text) || rSet.has('neck_throat')) {
      return {
        isExtremePain,
        specialistTitle: 'ENT Specialist (Ear, Nose & Throat)',
        secondaryOption: 'General Physician (or Orthopedic specialist if purely neck muscle/spine stiffness)',
        issueParam: 'ENT',
        guidance: 'Severe throat, sinus, ear, or swallowing pain is best evaluated by an ENT specialist.',
        urgentHospitalAdvised: Boolean(input.emergencyDetected),
      }
    }
    if (rSet.has('head') || /migraine|headache|dizzy|numb|vertigo|seizure/i.test(text)) {
      return {
        isExtremePain,
        specialistTitle: 'Neurologist or General Physician',
        secondaryOption: 'Emergency Department immediately if sudden thunderclap headache or weakness',
        issueParam: 'Neurology',
        guidance: 'Intense or recurring severe headaches, dizziness, or nerve symptoms should be reviewed by a neurologist or physician.',
        urgentHospitalAdvised: Boolean(input.emergencyDetected),
      }
    }
    if (rSet.has('abdomen') || /stomach|abdom|acidity|vomit|cramp/i.test(text)) {
      return {
        isExtremePain,
        specialistTitle: 'Gastroenterologist or General Physician',
        secondaryOption: 'Emergency Surgical Care if sharp pain on one side, rigid belly, or persistent vomiting',
        issueParam: 'Digestive & Gastroenterology',
        guidance: 'Severe abdominal pain should be examined by a gastroenterologist or general physician—do not delay if sharp or worsening.',
        urgentHospitalAdvised: /sharp pain|one side|bleed/i.test(text) || Boolean(input.emergencyDetected),
      }
    }
    if (rSet.has('pelvis')) {
      return {
        isExtremePain,
        specialistTitle: 'Gynecologist or Urologist',
        secondaryOption: 'General Physician / Emergency Care for severe pelvic or urinary pain',
        issueParam: 'Gynecology',
        guidance: 'Severe pelvic or lower abdominal discomfort should be checked promptly by a gynecologist, urologist, or general physician.',
        urgentHospitalAdvised: Boolean(input.emergencyDetected),
      }
    }
    if (
      rSet.has('upper_back') ||
      rSet.has('lower_back') ||
      rSet.has('left_arm') ||
      rSet.has('right_arm') ||
      rSet.has('left_leg') ||
      rSet.has('right_leg')
    ) {
      return {
        isExtremePain,
        specialistTitle: 'Orthopedic Specialist (Bone, Joint & Spine)',
        secondaryOption: 'Physiotherapist or Sports Medicine Physician (after rule-out of fracture/nerve compression)',
        issueParam: 'Bone & Orthopedics',
        guidance: 'Severe back, joint, or limb pain is typically evaluated by an orthopedic specialist to assess bone, joint, or nerve causes.',
        urgentHospitalAdvised: /fracture|numbness|radiat/i.test(text) || Boolean(input.emergencyDetected),
      }
    }
    if (rSet.has('skin_general')) {
      return {
        isExtremePain,
        specialistTitle: 'Dermatologist or General Physician',
        secondaryOption: 'Emergency Care if widespread swelling, fever, or breathing difficulty accompanies rash',
        issueParam: 'Skin & Dermatology',
        guidance: 'Painful skin eruptions or widespread systemic symptoms should be reviewed promptly by a dermatologist or general physician.',
        urgentHospitalAdvised: Boolean(input.emergencyDetected),
      }
    }
    return {
      isExtremePain,
      specialistTitle: 'General Physician or Urgent Care Doctor',
      secondaryOption: 'Emergency Department if pain is escalating or unbearable',
      issueParam: 'General Physician',
      guidance: 'Severe or unexplained intense pain should be assessed in person by a general physician or urgent care team.',
      urgentHospitalAdvised: Boolean(input.emergencyDetected),
    }
  }

  const suggestedSymptoms = useMemo(() => {
    const activeRegions = regions.length > 0 ? BODY_REGIONS.filter((r) => regions.includes(r.id)) : BODY_REGIONS
    const all = Array.from(new Set(activeRegions.flatMap((r) => r.symptoms)))
    const q = symptomSearch.trim().toLowerCase()
    return q ? all.filter((s) => s.toLowerCase().includes(q)) : all
  }, [regions, symptomSearch])

  const activeFollowUps = useMemo(() => {
    return BODY_REGIONS.filter((r) => regions.includes(r.id)).flatMap((r) => r.followUps)
  }, [regions])

  if (!data) return null
  const history = data.symptomAssessments || []
  const validRegionIds = new Set(BODY_REGIONS.map((r) => r.id))
  const trackedRegions = Array.from(
    new Set(history.flatMap((h) => h.regions).filter((r): r is BodyRegionId => validRegionIds.has(r as BodyRegionId))),
  )

  function toggleRegion(id: BodyRegionId) {
    setRegions((prev) => {
      const removing = prev.includes(id)
      if (removing) {
        setSelectedPoints((pts) => pts.filter((p) => p.region !== id))
        return prev.filter((x) => x !== id)
      }
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setPartSheetRegion({ region: id })
      }
      return [...prev, id]
    })
  }

  function handleTogglePoint(point: SelectedBodyPoint) {
    setSelectedPoints((prev) => {
      const exists = prev.some((p) => p.pointId === point.pointId)
      const next = exists ? prev.filter((p) => p.pointId !== point.pointId) : [...prev, point]
      setRegions((currRegions) => {
        if (exists) {
          const stillHasRegion = next.some((p) => p.region === point.region)
          return stillHasRegion ? currRegions : currRegions.filter((r) => r !== point.region)
        }
        return currRegions.includes(point.region) ? currRegions : [...currRegions, point.region]
      })
      if (!exists) {
        if (point.suggestedSymptom) {
          const s = point.suggestedSymptom
          setSymptoms((curr) => (curr.includes(s) ? curr : [...curr, s]))
        }
        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
          setPartSheetRegion({ region: point.region, pointLabel: point.label })
        }
      }
      return next
    })
  }

  function toggleItem(list: string[], setList: (v: string[]) => void, item: string) {
    setList(list.includes(item) ? list.filter((x) => x !== item) : [...list, item])
  }

  function resetForm() {
    setRegions([])
    setSelectedPoints([])
    setSymptoms([])
    setCustomDescription('')
    setDuration('1–3 days')
    setSeverity('mild')
    setPainType('None / not painful')
    setAssociatedSymptoms([])
    setFollowUpAnswers({})
    setActiveReport(null)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (regions.length === 0) return toast.error('Tap at least one body area on the map (or Skin & whole body).')
    if (symptoms.length === 0 && !customDescription.trim()) {
      return toast.error('Select at least one symptom or describe how you feel.')
    }
    setGenerating(true)
    const pinpointNote =
      selectedPoints.length > 0 ? `Exact pain points: ${selectedPoints.map((p) => p.label).join(', ')}. ` : ''
    const mergedDescription = `${pinpointNote}${customDescription.trim()}`.trim()
    const created = await submitSymptomAssessment({
      view,
      regions,
      symptoms,
      customDescription: mergedDescription,
      duration,
      severity,
      painType,
      associatedSymptoms,
      followUpAnswers,
    })
    setGenerating(false)
    if (created) {
      setActiveReport(created)
      toast.success('Symptom awareness summary ready')
      const rec = getPractitionerRecommendation({
        regions: created.regions,
        symptoms: created.symptoms,
        customDescription: created.customDescription,
        painType: created.painType,
        severity: created.severity,
        associatedSymptoms: created.associatedSymptoms,
        emergencyDetected: created.emergencyDetected,
      })
      if (rec.isExtremePain || created.report.urgencyLevel !== 'routine') {
        setPainPopupOpen(true)
      }
    }
  }

  function evaluateMovementSafety(item: SymptomAssessmentItem): {
    safeForGentleMovement: boolean
    reason: string
    recommendedCategory: 'Yoga' | 'Stretching' | 'Relaxation' | 'Walking'
    recommendedQuery: string
    suggestedFocusTitle: string
  } {
    const urgent = item.emergencyDetected || item.report.urgencyLevel === 'urgent_emergency'
    const promptReview = item.report.urgencyLevel === 'prompt_medical_review' || item.severity === 'severe'
    const textPool = `${item.symptoms.join(' ')} ${item.associatedSymptoms.join(' ')} ${item.customDescription || ''} ${Object.values(item.followUpAnswers || {}).join(' ')}`.toLowerCase()
    const hasRedFlagKeywords =
      /chest pain|shortness of breath|difficulty breathing|fainting|dizziness|high fever|numbness|tingling|radiat|fracture|swelling|severe headache|vision|bleed/i.test(
        textPool,
      )

    if (urgent || promptReview || hasRedFlagKeywords) {
      return {
        safeForGentleMovement: false,
        reason: urgent
          ? 'Exercise and yoga suggestions are withheld because urgent warning signs were reported.'
          : 'Exercise suggestions are paused because your responses suggest discussing these symptoms with a doctor first.',
        recommendedCategory: 'Relaxation',
        recommendedQuery: '',
        suggestedFocusTitle: '',
      }
    }

    const rSet = new Set(item.regions)
    if (rSet.has('lower_back') || rSet.has('upper_back')) {
      return {
        safeForGentleMovement: true,
        reason: 'Low-risk symptom profile with no red-flag warning signs.',
        recommendedCategory: 'Yoga',
        recommendedQuery: 'gentle yoga lower back stiffness relief beginner',
        suggestedFocusTitle: 'Gentle back mobility & restorative yoga',
      }
    }
    if (rSet.has('head') || rSet.has('neck_throat') || rSet.has('left_arm') || rSet.has('right_arm')) {
      return {
        safeForGentleMovement: true,
        reason: 'Low-risk symptom profile with no red-flag warning signs.',
        recommendedCategory: 'Stretching',
        recommendedQuery: 'gentle neck shoulder tension stretch beginner',
        suggestedFocusTitle: 'Gentle neck, shoulder & posture release',
      }
    }
    if (rSet.has('left_leg') || rSet.has('right_leg')) {
      return {
        safeForGentleMovement: true,
        reason: 'Low-risk symptom profile with no red-flag warning signs.',
        recommendedCategory: 'Stretching',
        recommendedQuery: 'gentle leg calf hip mobility stretch',
        suggestedFocusTitle: 'Light lower-body mobility & gentle stretching',
      }
    }
    return {
      safeForGentleMovement: true,
      reason: 'Low-risk symptom profile with no red-flag warning signs.',
      recommendedCategory: 'Relaxation',
      recommendedQuery: 'gentle restorative yoga breathing relaxation',
      suggestedFocusTitle: 'Calm breathing & restorative relaxation',
    }
  }

  function renderReport(item: SymptomAssessmentItem) {
    const urgent = item.emergencyDetected || item.report.urgencyLevel === 'urgent_emergency'
    const promptReview = item.report.urgencyLevel === 'prompt_medical_review'
    const regionLabels = item.regions.map(getRegionLabel).join(', ')
    const primaryConcern = item.symptoms[0] || regionLabels || 'General symptom check'
    const movementEval = evaluateMovementSafety(item)
    const practitionerRec = getPractitionerRecommendation({
      regions: item.regions,
      symptoms: item.symptoms,
      customDescription: item.customDescription,
      painType: item.painType,
      severity: item.severity,
      associatedSymptoms: item.associatedSymptoms,
      emergencyDetected: item.emergencyDetected,
    })

    const findCareHref = `/nearby?fromSymptoms=1&assessmentId=${encodeURIComponent(item.id)}&region=${encodeURIComponent(regionLabels)}&concern=${encodeURIComponent(primaryConcern)}&urgency=${encodeURIComponent(item.report.urgencyLevel)}&type=${urgent ? 'Emergency' : 'Clinic'}`
    const doctorsHref = `/doctors?issue=${encodeURIComponent(practitionerRec.issueParam)}`
    const wellnessHref = `/wellness?fromSymptoms=1&assessmentId=${encodeURIComponent(item.id)}&region=${encodeURIComponent(regionLabels)}&symptom=${encodeURIComponent(primaryConcern)}&category=${encodeURIComponent(movementEval.recommendedCategory)}&q=${encodeURIComponent(movementEval.recommendedQuery)}`

    return (
      <Card className={cn('flex flex-col gap-5', urgent ? 'border-destructive/40 bg-destructive/5' : 'border-primary/25')}>
        {urgent && (
          <div role="alert" className="flex items-start gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 size-5 shrink-0" />
            <div>
              <p className="font-semibold">Urgent warning signs detected</p>
              <p className="mt-1">
                Please call <a href="tel:112" className="font-semibold underline">112</a> or{' '}
                <a href="tel:108" className="font-semibold underline">108</a> right away, or go to the nearest emergency department.
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span
              className={cn(
                'inline-block rounded-full px-3 py-1 text-xs font-medium',
                urgent
                  ? 'bg-destructive/15 text-destructive'
                  : promptReview
                    ? 'bg-accent/30 text-accent-foreground'
                    : 'bg-secondary text-primary',
              )}
            >
              {urgent ? 'Urgent emergency guidance' : promptReview ? 'Prompt doctor review advised' : 'Routine educational awareness'}
            </span>
            <h2 className="mt-2 font-serif text-3xl text-primary">{t('sym.summaryLabel')}</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {item.regions.map((r) => tr(getRegionLabel(r))).join(', ')} · {tr(item.duration)} · {tr(item.severity)}
            </p>
          </div>
          <Btn variant="outline" size="sm" onClick={resetForm}>
            <RotateCcw /> {tr('New check')}
          </Btn>
        </div>

        <p className="text-sm leading-relaxed text-foreground">{item.report.summary}</p>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl bg-secondary/40 p-4">
            <h3 className="mb-2 text-sm font-semibold text-primary">{t('sym.explanationsLabel')}</h3>
            <ul className="list-disc space-y-1.5 pl-4 text-sm text-foreground">
              {item.report.possibleGeneralExplanations.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl border border-destructive/20 bg-destructive/5 p-4">
            <h3 className="mb-2 text-sm font-semibold text-destructive">{t('sym.warningSignsLabel')}</h3>
            <ul className="list-disc space-y-1.5 pl-4 text-sm text-foreground">
              {item.report.warningSigns.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl bg-card p-4 ring-1 ring-border">
            <h3 className="mb-2 text-sm font-semibold text-primary">{t('sym.comfortLabel')}</h3>
            <ul className="list-disc space-y-1.5 pl-4 text-sm text-foreground">
              {item.report.selfCareGuidance.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl bg-card p-4 ring-1 ring-border">
            <h3 className="mb-2 text-sm font-semibold text-primary">{t('sym.doctorQsLabel')}</h3>
            <ul className="list-disc space-y-1.5 pl-4 text-sm text-foreground">
              {item.report.questionsForDoctor.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        </div>

        <p className="rounded-2xl bg-muted/60 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
          {item.report.disclaimer}
        </p>

        {/* Recommended Doctor / Practitioner for Severe Pain or Medical Review */}
        {(practitionerRec.isExtremePain || promptReview || urgent) && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-primary/30 bg-secondary/45 p-4">
            <div className="max-w-xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                {tr('Recommended doctor / practitioner to consider')}
              </p>
              <p className="mt-1 font-serif text-xl text-primary">{tr(practitionerRec.specialistTitle)}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {tr('Alternative / additional care')}: {tr(practitionerRec.secondaryOption)}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-foreground">{tr(practitionerRec.guidance)}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href={doctorsHref}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                {tr('Find Top-Rated Specialists Near Me')} <ArrowRight className="size-4" />
              </Link>
              <Btn size="sm" variant="outline" onClick={() => setPainPopupOpen(true)}>
                {tr('View urgent care popup')}
              </Btn>
            </div>
          </div>
        )}

        {/* Transparent Safety-Gated Wellness vs Care Recommendation */}
        {movementEval.safeForGentleMovement ? (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-primary/25 bg-secondary/40 p-4">
            <div className="max-w-xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                Optional Low-Risk Support · {movementEval.reason}
              </p>
              <p className="mt-1 font-medium text-foreground">{movementEval.suggestedFocusTitle}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Stop gently if any stretch increases discomfort. You stay in control of sharing this context when opening Wellness.
              </p>
            </div>
            <Link
              href={wellnessHref}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Dumbbell className="size-4" /> Explore Recommended Exercises <ArrowRight className="size-4" />
            </Link>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-accent/40 bg-accent/15 p-4">
            <div className="max-w-xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-accent-foreground">
                Medical Evaluation Recommended First
              </p>
              <p className="mt-1 text-sm text-foreground">{movementEval.reason}</p>
            </div>
            <Link
              href={findCareHref}
              className={cn(
                'inline-flex h-10 items-center gap-2 rounded-full px-5 text-sm font-medium',
                urgent
                  ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90'
                  : 'bg-primary text-primary-foreground hover:bg-primary/90',
              )}
            >
              <MapPin className="size-4" /> {t('sym.findCare')} <ArrowRight className="size-4" />
            </Link>
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <Link
            href={`/assistant?assessmentId=${item.id}`}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-primary/30 bg-card px-5 text-sm font-medium text-primary hover:bg-secondary/40"
          >
            <MessageSquare className="size-4" /> {t('sym.discussAi')} <ArrowRight className="size-4" />
          </Link>
          <Link
            href={findCareHref}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-border bg-card px-5 text-sm font-medium text-foreground hover:border-primary/40"
          >
            <MapPin className="size-4" /> {t('sym.findCare')}
          </Link>
          {movementEval.safeForGentleMovement && (
            <Link
              href="/journey"
              className="inline-flex h-10 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium text-muted-foreground hover:text-foreground"
            >
              Track hydration & sleep
            </Link>
          )}
        </div>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-7">
      <PageHeader eyebrow={t('nav.symptoms')} title={t('sym.title')} description={t('sym.subtitle')} />

      <Tabs
        tabs={[
          { id: 'check', label: t('nav.symptoms') },
          { id: 'scanner', label: tr('AI Face Scan') },
          { id: 'history', label: `${t('sym.history')} (${history.length})` },
        ]}
        value={tab}
        onChange={setTab}
        className="w-full sm:w-fit"
      />

      {(tab === 'check') && (() => {
        const p = data.profile
        const hrNum = parseFloat(String(p.heartRate || ''))
        const spo2Num = parseFloat(String(p.oxygenSaturation || ''))
        const vitalWarn =
          (!Number.isNaN(hrNum) && (hrNum > 100 || hrNum < 50)) ||
          (!Number.isNaN(spo2Num) && spo2Num < 94)
        const hasAny = p.heartRate || p.pulseRate || p.bloodPressure || p.bloodSugar || p.oxygenSaturation || p.bodyTemperature || p.bloodGroup
        return (
          <Card className={cn('no-scrollbar flex items-center justify-between gap-3 overflow-x-auto py-2.5 text-xs', vitalWarn ? 'border-destructive/40 bg-destructive/5' : 'border-primary/20 bg-secondary/30')}>
            <div className="flex shrink-0 items-center gap-3 whitespace-nowrap lg:flex-wrap lg:whitespace-normal">
              <span className="font-semibold text-primary">{tr('Vitals')}:</span>
              {hasAny ? (
                <>
                  {p.heartRate && <span>HR <strong>{p.heartRate} bpm</strong></span>}
                  {p.pulseRate && <span>Pulse <strong>{p.pulseRate} bpm</strong></span>}
                  {p.bloodPressure && <span>BP <strong>{p.bloodPressure}</strong></span>}
                  {p.oxygenSaturation && <span>SpO2 <strong>{p.oxygenSaturation}%</strong></span>}
                  {p.bodyTemperature && <span>Temp <strong>{p.bodyTemperature}°F</strong></span>}
                  {p.bloodSugar && <span>Sugar <strong>{p.bloodSugar}</strong></span>}
                  {p.bloodGroup && <span>{p.bloodGroup}</span>}
                </>
              ) : (
                <span className="text-muted-foreground">{tr('No vitals logged yet')}</span>
              )}
            </div>
            <Link href="/profile" className="shrink-0 font-medium text-primary hover:underline">
              {tr('Update')}
            </Link>
          </Card>
        )
      })()}

      {tab === 'check' && (
        <>
          {activeReport ? (
            renderReport(activeReport)
          ) : (
            <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(380px,450px)_1fr] lg:gap-6">
              {/* Mobile 2-Step Bar: Keep 3D Body & Questionnaire crisp without long vertical scrolling */}
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-card p-1.5 lg:hidden">
                <button
                  type="button"
                  onClick={() => setMobileStep('body')}
                  className={cn(
                    'flex-1 cursor-pointer rounded-xl px-3 py-2 text-xs font-semibold transition',
                    mobileStep === 'body' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground',
                  )}
                >
                  1. {tr('3D Body Map')} {regions.length > 0 ? `(${regions.length})` : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setMobileStep('form')}
                  className={cn(
                    'flex-1 cursor-pointer rounded-xl px-3 py-2 text-xs font-semibold transition',
                    mobileStep === 'form' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground',
                  )}
                >
                  2. {tr('Symptoms & Analyze')} {symptoms.length > 0 ? `(${symptoms.length})` : ''}
                </button>
              </div>

              {/* Real Interactive 3D Human Body Model */}
              <div className={cn('flex w-full flex-col gap-3 self-start', mobileStep !== 'body' && 'hidden lg:flex')}>
                <Card className="flex flex-col gap-3 p-3 sm:p-5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex rounded-full bg-muted p-1">
                      {(['front', 'back'] as const).map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setView(v)}
                          className={cn(
                            'cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition',
                            view === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {v === 'front' ? t('sym.frontView') : t('sym.backView')}
                        </button>
                      ))}
                    </div>
                    {regions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setRegions([])
                          setSelectedPoints([])
                        }}
                        className="cursor-pointer text-xs font-medium text-primary hover:underline"
                      >
                        {tr('Clear')} ({regions.length})
                      </button>
                    )}
                  </div>

                  <Body3D
                    view={view}
                    selected={regions}
                    selectedPoints={selectedPoints.map((p) => p.pointId)}
                    trackedRegions={trackedRegions}
                    onToggle={toggleRegion}
                    onTogglePoint={handleTogglePoint}
                  />

                  {/* Mobile Quick Action Bar right under 3D Body */}
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-primary/20 bg-secondary/40 px-3 py-2 lg:hidden">
                    <div className="min-w-0 flex-1 text-xs">
                      {regions.length === 0 ? (
                        <span className="text-muted-foreground">{tr('Tap any part on the 3D body')}</span>
                      ) : (
                        <span className="truncate block font-semibold text-primary">
                          {regions.map((r) => tr(getRegionLabel(r))).join(', ')}
                        </span>
                      )}
                    </div>
                    <Btn size="sm" onClick={() => setMobileStep('form')}>
                      {tr('Continue')} <ArrowRight className="size-3.5" />
                    </Btn>
                  </div>
                </Card>

                <CollapsibleCard
                  title={tr('All Body Regions')}
                  badge={<span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold text-primary">{regions.length}</span>}
                  mobileCollapsed
                  defaultOpen={false}
                >
                  <div className="flex flex-wrap gap-1.5">
                    {BODY_REGIONS.map((r) => (
                      <Chip key={r.id} active={regions.includes(r.id)} onClick={() => toggleRegion(r.id)} className="h-8 px-3 text-xs">
                        {tr(r.label)}
                      </Chip>
                    ))}
                  </div>
                </CollapsibleCard>
              </div>

              {/* Guided Symptom Questionnaire */}
              <form onSubmit={submit} className={cn('flex flex-col gap-5', mobileStep !== 'form' && 'hidden lg:flex')}>
                <Card className="flex flex-col gap-5">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t('sym.selectedRegions')}</p>
                    {regions.length === 0 ? (
                      <p className="mt-1 text-sm text-muted-foreground">{tr('Tap one or more regions on the 3D body to focus symptom suggestions.')}</p>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {regions.map((r) => (
                          <span key={r} className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs font-medium text-primary">
                            <CheckCircle2 className="size-3.5" /> {tr(getRegionLabel(r))}
                          </span>
                        ))}
                        {selectedPoints.map((pt) => (
                          <button
                            key={pt.pointId}
                            type="button"
                            onClick={() => handleTogglePoint(pt)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#c9553d]/40 bg-[#c9553d]/10 px-3 py-1 text-xs font-medium text-[#b03f29] hover:bg-[#c9553d]/20"
                          >
                            {tr(pt.label)} ×
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-3">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                      <input
                        value={symptomSearch}
                        onChange={(e) => setSymptomSearch(e.target.value)}
                        placeholder={tr('Search symptoms (e.g. headache, cough, bloating)…')}
                        className={cn(inputClass, 'pl-10')}
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {suggestedSymptoms.map((s) => (
                        <Chip key={s} active={symptoms.includes(s)} onClick={() => toggleItem(symptoms, setSymptoms, s)}>
                          {tr(s)}
                        </Chip>
                      ))}
                    </div>
                  </div>

                  <Field label={tr('Describe what you feel in your own words')} htmlFor="sym-desc" optional={t('onb.optional')}>
                    <textarea
                      id="sym-desc"
                      rows={3}
                      value={customDescription}
                      onChange={(e) => setCustomDescription(e.target.value)}
                      placeholder={tr('When did it start, what triggers it, or anything else worth noting…')}
                      className="w-full rounded-xl border border-input bg-card p-3 text-sm outline-none focus:border-primary"
                    />
                  </Field>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field label={tr('Duration')} htmlFor="sym-dur">
                      <select id="sym-dur" value={duration} onChange={(e) => setDuration(e.target.value)} className={inputClass}>
                        {DURATIONS.map((d) => (
                          <option key={d} value={d}>
                            {tr(d)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={tr('Severity')} htmlFor="sym-sev">
                      <select
                        id="sym-sev"
                        value={severity}
                        onChange={(e) => {
                          const val = e.target.value as 'mild' | 'moderate' | 'severe'
                          setSeverity(val)
                          if (val === 'severe') setPainPopupOpen(true)
                        }}
                        className={inputClass}
                      >
                        <option value="mild">{tr('Mild')}</option>
                        <option value="moderate">{tr('Moderate')}</option>
                        <option value="severe">{tr('Severe / Extreme pain')}</option>
                      </select>
                    </Field>
                    <Field label={tr('Type of discomfort')} htmlFor="sym-pain">
                      <select id="sym-pain" value={painType} onChange={(e) => setPainType(e.target.value)} className={inputClass}>
                        {PAIN_TYPES.map((pt) => (
                          <option key={pt} value={pt}>
                            {tr(pt)}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>

                  <div className="flex flex-col gap-2">
                    <p className="text-sm font-medium text-foreground">{tr('Any associated symptoms?')}</p>
                    <div className="flex flex-wrap gap-2">
                      {ASSOCIATED_SYMPTOMS.map((a) => (
                        <Chip key={a} active={associatedSymptoms.includes(a)} onClick={() => toggleItem(associatedSymptoms, setAssociatedSymptoms, a)}>
                          {tr(a)}
                        </Chip>
                      ))}
                    </div>
                  </div>

                  {activeFollowUps.length > 0 && (
                    <div className="flex flex-col gap-4 rounded-2xl bg-secondary/35 p-4">
                      <p className="text-xs font-semibold uppercase tracking-wider text-primary">{tr('Follow-up questions for selected regions')}</p>
                      {activeFollowUps.map((fq) => (
                        <div key={fq.id} className="flex flex-col gap-2">
                          <p className="text-sm font-medium text-foreground">{tr(fq.question)}</p>
                          <div className="flex flex-wrap gap-2">
                            {fq.options.map((opt) => (
                              <Chip
                                key={opt}
                                active={followUpAnswers[fq.id] === opt}
                                onClick={() => setFollowUpAnswers((prev) => ({ ...prev, [fq.id]: opt }))}
                              >
                                {tr(opt)}
                              </Chip>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="text-xs leading-relaxed text-muted-foreground">{t('sym.disclaimer')}</p>

                  <div className="flex justify-end gap-3">
                    <Btn type="submit" size="lg" disabled={generating}>
                      {generating ? <Loader2 className="animate-spin" /> : <Sparkles />}
                      {generating ? 'Analysing…' : t('sym.generateReport')}
                    </Btn>
                  </div>
                </Card>
              </form>
            </div>
          )}
        </>
      )}

      {tab === 'scanner' && (
        <FaceBodyScanner
          trackedRegions={trackedRegions}
          onSendRegionsToCheck={(regs, note) => {
            setRegions(regs)
            if (note) setCustomDescription((prev) => (prev ? `${prev} · ${note}` : note))
            setTab('check')
          }}
        />
      )}

      {tab === 'history' && (
        <div className="flex flex-col gap-4">
          {history.length === 0 ? (
            <Card className="py-12 text-center">
              <History className="mx-auto mb-3 size-8 text-primary" />
              <p className="font-serif text-2xl text-primary">No saved symptom assessments yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Select body regions on the map to run your first awareness check.</p>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {history.map((item) => (
                <Card key={item.id} className="flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs text-muted-foreground">
                        {new Date(item.createdAt).toLocaleString('en-IN')} · {item.duration} · {item.severity}
                      </p>
                      <h3 className="mt-1 font-serif text-xl text-primary">
                        {item.regions.map(getRegionLabel).join(', ')}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteSymptomAssessment(item.id)
                        toast('Assessment deleted')
                      }}
                      className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-destructive"
                      aria-label="Delete assessment"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  <p className="line-clamp-3 text-sm text-muted-foreground">{item.report.summary}</p>
                  <div className="mt-auto flex flex-wrap gap-2 pt-2">
                    <Btn
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setActiveReport(item)
                        setTab('check')
                      }}
                    >
                      View report
                    </Btn>
                    <Link
                      href={`/assistant?assessmentId=${item.id}`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-medium text-foreground hover:border-primary/40"
                    >
                      <MessageSquare className="size-3.5" /> {t('sym.discussAi')}
                    </Link>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Interactive Mobile Selected Body-Part Bottom Sheet */}
      {(() => {
        const regionMeta = partSheetRegion ? BODY_REGIONS.find((r) => r.id === partSheetRegion.region) : null
        return (
          <Modal
            open={Boolean(partSheetRegion && regionMeta)}
            onClose={() => setPartSheetRegion(null)}
            title={
              partSheetRegion?.pointLabel
                ? `${tr(partSheetRegion.pointLabel)} · ${tr(regionMeta?.label || '')}`
                : tr(regionMeta?.label || '')
            }
            description={tr('Quick-select symptoms for this area or continue to full check.')}
          >
            {regionMeta && (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap gap-1.5">
                  {regionMeta.symptoms.map((s) => (
                    <Chip key={s} active={symptoms.includes(s)} onClick={() => toggleItem(symptoms, setSymptoms, s)} className="h-8 px-3 text-xs">
                      {tr(s)}
                    </Chip>
                  ))}
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {tr('Pain / Discomfort Level')}
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {([
                      { id: 'mild', label: 'Mild' },
                      { id: 'moderate', label: 'Moderate' },
                      { id: 'severe', label: 'Severe' },
                    ] as const).map((lvl) => (
                      <button
                        key={lvl.id}
                        type="button"
                        onClick={() => {
                          setSeverity(lvl.id)
                          if (lvl.id === 'severe') {
                            setPartSheetRegion(null)
                            setPainPopupOpen(true)
                          }
                        }}
                        className={cn(
                          'cursor-pointer rounded-xl border py-2 text-xs font-semibold transition',
                          severity === lvl.id
                            ? lvl.id === 'severe'
                              ? 'border-destructive bg-destructive text-white'
                              : 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-card text-foreground',
                        )}
                      >
                        {tr(lvl.label)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap justify-between gap-2 border-t border-border pt-3">
                  <Btn type="button" variant="outline" size="sm" onClick={() => setPartSheetRegion(null)}>
                    {tr('Select more parts')}
                  </Btn>
                  <Btn
                    type="button"
                    size="sm"
                    onClick={() => {
                      setPartSheetRegion(null)
                      setMobileStep('form')
                    }}
                  >
                    {tr('Continue to Symptoms')} ({symptoms.length}) <ArrowRight className="size-3.5" />
                  </Btn>
                </div>
              </div>
            )}
          </Modal>
        )
      })()}

      {/* Extreme / Severe Pain Practitioner Recommendation Modal */}
      {(() => {
        const rec = activeReport
          ? getPractitionerRecommendation({
              regions: activeReport.regions,
              symptoms: activeReport.symptoms,
              customDescription: activeReport.customDescription,
              painType: activeReport.painType,
              severity: activeReport.severity,
              associatedSymptoms: activeReport.associatedSymptoms,
              emergencyDetected: activeReport.emergencyDetected,
            })
          : getPractitionerRecommendation({
              regions,
              symptoms,
              customDescription,
              painType,
              severity,
              associatedSymptoms,
            })
        const emergencyHref = `/nearby?fromSymptoms=1&region=${encodeURIComponent(
          (activeReport ? activeReport.regions : regions).map(getRegionLabel).join(', ') || 'Symptom check',
        )}&concern=${encodeURIComponent(
          (activeReport ? activeReport.symptoms[0] : symptoms[0]) || 'Severe pain',
        )}&urgency=urgent_emergency&type=Emergency`

        return (
          <Modal
            open={painPopupOpen}
            onClose={() => setPainPopupOpen(false)}
            title={tr('Practitioner guidance for extreme pain')}
            description={tr('Based on the body area and pain level you selected, consider consulting this specialist promptly.')}
            wide
          >
            <div className="flex flex-col gap-4">
              {rec.urgentHospitalAdvised && (
                <div role="alert" className="flex items-start gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <div>
                    <p className="font-semibold">{tr('If pain is sudden, crushing, or accompanied by breathing trouble / numbness:')}</p>
                    <p className="mt-0.5">
                      {tr('Call emergency helpline')}{' '}
                      <a href="tel:112" className="font-semibold underline">112</a> /{' '}
                      <a href="tel:108" className="font-semibold underline">108</a> {tr('or go to the nearest emergency room right away.')}
                    </p>
                  </div>
                </div>
              )}

              <div className="rounded-2xl border border-primary/25 bg-secondary/40 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  {tr('Primary doctor / practitioner to consider')}
                </p>
                <p className="mt-1 font-serif text-2xl text-primary">{tr(rec.specialistTitle)}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {tr('Also appropriate')}: {tr(rec.secondaryOption)}
                </p>
                <p className="mt-2 text-sm leading-relaxed text-foreground">{tr(rec.guidance)}</p>
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <Btn variant="ghost" onClick={() => setPainPopupOpen(false)}>
                  {activeReport ? t('common.close') : tr('Continue symptom check')}
                </Btn>
                <Link
                  href={emergencyHref}
                  onClick={() => setPainPopupOpen(false)}
                  className="inline-flex h-10 items-center gap-2 rounded-full border border-destructive/30 bg-destructive/10 px-4 text-sm font-medium text-destructive hover:bg-destructive/15"
                >
                  <MapPin className="size-4" /> {tr('Nearest Emergency / Hospital')}
                </Link>
                <Link
                  href={`/doctors?issue=${encodeURIComponent(rec.issueParam)}`}
                  onClick={() => setPainPopupOpen(false)}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                  {tr('Find Top-Rated Specialists Near Me')} <ArrowRight className="size-4" />
                </Link>
              </div>
            </div>
          </Modal>
        )
      })()}
    </div>
  )
}
