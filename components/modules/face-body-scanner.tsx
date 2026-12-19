'use client'

import { Camera, CheckCircle2, Eye, History, Loader2, MessageSquare, RefreshCw, ScanFace, Sparkles, Trash2, Upload, Utensils, Video, VideoOff } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Btn, Card, Chip, CollapsibleCard, Field, inputClass } from '@/components/healix/ui'
import { ApiError, apiFetch, isNativeMobile } from '@/lib/api'
import { capturePhotoAsFileUnified } from '@/lib/native'
import { useApp } from '@/lib/store'
import { type BodyRegionId } from '@/lib/symptoms-data'
import { cn } from '@/lib/utils'

type FocusArea = 'full_face_posture' | 'eyes_undereye' | 'oral_teeth' | 'nose_sinus' | 'facial_skin' | 'body_posture'

type FaceScanResult = {
  identifiedSubject: string
  progressComparison?: string
  observations: Array<{ zone: string; finding: string; status: 'normal' | 'attention' }>
  homeRemedies?: string[]
  exercisesAndRoutines?: Array<{ title: string; duration: string; steps: string }>
  dietaryRecommendations?: string[]
  dailyRoutinePlan?: string
  careSuggestions: string[]
  hydrationSleepTip: string
  mappedRegions: string[]
  disclaimer: string
}

type SavedScanEntry = {
  id: string
  timestamp: string
  focusArea: FocusArea
  identifiedSubject: string
  attentionCount: number
  balancedCount: number
  observations: FaceScanResult['observations']
  fullResult?: FaceScanResult
}

const FOCUS_OPTIONS: { id: FocusArea; label: string }[] = [
  { id: 'full_face_posture', label: 'Full Face & Posture' },
  { id: 'eyes_undereye', label: 'Eyes & Under-Eye' },
  { id: 'oral_teeth', label: 'Oral, Teeth & Lips' },
  { id: 'nose_sinus', label: 'Nose & Sinus' },
  { id: 'facial_skin', label: 'Facial Skin' },
  { id: 'body_posture', label: 'Neck & Posture' },
]

function resizeImageToJpegDataUrl(src: CanvasImageSource, w: number, h: number): string {
  const maxDim = 820
  const scale = Math.min(1, maxDim / Math.max(w || 1, h || 1))
  const cw = Math.max(1, Math.round(w * scale))
  const ch = Math.max(1, Math.round(h * scale))
  const canvas = document.createElement('canvas')
  canvas.width = cw
  canvas.height = ch
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  ctx.drawImage(src, 0, 0, cw, ch)
  return canvas.toDataURL('image/jpeg', 0.84)
}

export function FaceBodyScanner({
  onSendRegionsToCheck,
}: {
  trackedRegions?: BodyRegionId[]
  onSendRegionsToCheck: (regions: BodyRegionId[], note?: string) => void
}) {
  const { tr, lang } = useApp()
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const [cameraOn, setCameraOn] = useState(false)
  const [focusArea, setFocusArea] = useState<FocusArea>('full_face_posture')
  const [imageDataUrl, setImageDataUrl] = useState<string>('')
  const [notes, setNotes] = useState('')
  const [scanning, setScanning] = useState(false)
  const [result, setResult] = useState<FaceScanResult | null>(null)
  const [scanHistory, setScanHistory] = useState<SavedScanEntry[]>([])
  const [activeScanId, setActiveScanId] = useState<string | null>(null)
  const [compareEntry, setCompareEntry] = useState<SavedScanEntry | null>(null)

  useEffect(() => {
    try {
      const saved = localStorage.getItem('healix:faceScanHistory')
      if (saved) {
        const parsed = JSON.parse(saved) as SavedScanEntry[]
        setScanHistory(parsed)
        if (parsed.length > 0 && parsed[0].fullResult) {
          setResult(parsed[0].fullResult)
          setActiveScanId(parsed[0].id)
        }
      }
    } catch {
      // ignore storage errors
    }
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
      }
    }
  }, [])

  function saveScanToHistory(area: FocusArea, res: FaceScanResult) {
    const id = `${Date.now()}`
    const entry: SavedScanEntry = {
      id,
      timestamp: new Date().toISOString(),
      focusArea: area,
      identifiedSubject: res.identifiedSubject,
      attentionCount: res.observations.filter((o) => o.status === 'attention').length,
      balancedCount: res.observations.filter((o) => o.status === 'normal').length,
      observations: res.observations,
      fullResult: res,
    }
    setActiveScanId(id)
    setScanHistory((prev) => {
      const next = [entry, ...prev].slice(0, 8)
      try {
        localStorage.setItem('healix:faceScanHistory', JSON.stringify(next))
      } catch {
        // ignore storage errors
      }
      return next
    })
  }

  async function startCamera() {
    if (isNativeMobile()) {
      try {
        const { dataUrl } = await capturePhotoAsFileUnified('face-wellness-scan.jpg')
        setImageDataUrl(dataUrl)
        toast.success(tr('Photo captured — ready for AI scan'))
      } catch (err) {
        toast.error(err instanceof Error ? err.message : tr('Camera permission denied or cancelled.'))
      }
      return
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      toast.error(tr('Camera is not supported in this browser — please upload a photo instead.'))
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } },
        audio: false,
      })
      streamRef.current = stream
      setCameraOn(true)
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          void videoRef.current.play().catch(() => {})
        }
      }, 60)
    } catch {
      toast.error(tr('Camera permission denied or unavailable. You can upload a photo below.'))
    }
  }

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    setCameraOn(false)
  }

  function captureFromCamera() {
    const v = videoRef.current
    if (!v || !v.videoWidth || !v.videoHeight) {
      toast.error(tr('Camera stream is still starting. Wait a moment and try again.'))
      return
    }
    const url = resizeImageToJpegDataUrl(v, v.videoWidth, v.videoHeight)
    if (!url) return
    setImageDataUrl(url)
    stopCamera()
    toast.success(tr('Frame captured — ready for AI scan'))
  }

  function onFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const img = new Image()
    const objUrl = URL.createObjectURL(file)
    img.onload = () => {
      const url = resizeImageToJpegDataUrl(img, img.naturalWidth, img.naturalHeight)
      URL.revokeObjectURL(objUrl)
      if (url) {
        setImageDataUrl(url)
        stopCamera()
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(objUrl)
      toast.error(tr('Could not load that image file.'))
    }
    img.src = objUrl
  }

  async function runScan() {
    if (!imageDataUrl) {
      toast.error(tr('Capture a camera frame or upload a photo first.'))
      return
    }
    setScanning(true)
    try {
      const prev = scanHistory[0]
      const previousScanSummary = prev
        ? `${new Date(prev.timestamp).toLocaleDateString('en-IN')}: ${prev.identifiedSubject} | Zones: ${prev.observations.map((o) => `${o.zone}=${o.status} (${o.finding})`).join('; ')}`
        : ''
      const res = await apiFetch<{ analysis: FaceScanResult }>('/api/symptoms/face-scan', {
        method: 'POST',
        json: { imageDataUrl, focusArea, notes, previousScanSummary, lang },
      })
      setResult(res.analysis)
      setCompareEntry(null)
      saveScanToHistory(focusArea, res.analysis)
      toast.success(tr('AI Face & Posture Scan completed'))
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tr('Could not analyze the image right now.'))
    } finally {
      setScanning(false)
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2 lg:items-start lg:gap-6">
      {/* Left: AI Face & Posture Scanner */}
      <Card className="flex min-w-0 flex-col gap-3.5 p-3.5 sm:gap-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">
              {tr('Experimental Non-Diagnostic Wellness Tool')}
            </p>
            <h2 className="font-serif text-xl text-primary sm:text-2xl">{tr('AI Face & Posture Scanner')}</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              {tr('Use live camera or upload a photo to check eyes & under-eye fatigue, oral/teeth & lips, nose & sinus cues, facial skin hydration, and neck/shoulder posture.')}
            </p>
          </div>
          <ScanFace className="size-6 shrink-0 text-primary" />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {FOCUS_OPTIONS.map((opt) => (
            <Chip
              key={opt.id}
              active={focusArea === opt.id}
              onClick={() => setFocusArea(opt.id)}
              className="h-8 px-3 text-xs"
            >
              {tr(opt.label)}
            </Chip>
          ))}
        </div>

        {/* Camera / Preview Viewport (never crops portraits or leaves huge blank gaps) */}
        <div className="relative overflow-hidden rounded-2xl border border-border bg-secondary/20">
          {cameraOn ? (
            <div className="relative flex aspect-[3/4] max-h-[380px] w-full items-center justify-center bg-black sm:aspect-[4/3]">
              <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-[68%] w-[54%] max-w-[210px] rounded-[45%] border-2 border-dashed border-white/80 shadow-inner" />
              </div>
              <div className="absolute inset-x-3 bottom-3 flex items-center justify-center gap-2">
                <Btn type="button" size="sm" onClick={captureFromCamera}>
                  <Camera className="size-3.5" /> {tr('Capture frame')}
                </Btn>
                <Btn type="button" variant="secondary" size="sm" onClick={stopCamera}>
                  <VideoOff className="size-3.5" /> {tr('Stop')}
                </Btn>
              </div>
            </div>
          ) : imageDataUrl ? (
            <div className="relative flex min-h-[210px] max-h-[380px] w-full items-center justify-center bg-secondary/15 p-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageDataUrl}
                alt="Captured wellness scan preview"
                className="max-h-[364px] w-auto max-w-full rounded-xl object-contain"
              />
            </div>
          ) : (
            <div className="flex min-h-[168px] w-full flex-col items-center justify-center gap-2.5 px-4 py-5 text-center sm:min-h-[196px]">
              <div className="flex size-12 items-center justify-center rounded-full bg-card text-primary shadow-sm">
                <ScanFace className="size-6" />
              </div>
              <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
                {tr('Start live camera or upload a clear photo showing your face (eyes, under-eye, nose, oral/teeth, skin) and upper-body posture.')}
              </p>
            </div>
          )}
        </div>

        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={onFileSelect} />

        <div className="flex flex-wrap gap-2">
          {!cameraOn ? (
            <Btn type="button" variant="secondary" size="sm" onClick={startCamera}>
              <Video className="size-3.5" /> {tr('Start live camera')}
            </Btn>
          ) : (
            <>
              <Btn type="button" size="sm" onClick={captureFromCamera}>
                <Camera className="size-3.5" /> {tr('Capture frame')}
              </Btn>
              <Btn type="button" variant="ghost" size="sm" onClick={stopCamera}>
                <VideoOff className="size-3.5" /> {tr('Stop camera')}
              </Btn>
            </>
          )}
          <Btn type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
            <Upload className="size-3.5" /> {tr('Upload photo')}
          </Btn>
          {imageDataUrl && (
            <Btn
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setImageDataUrl('')
                setResult(null)
              }}
            >
              <RefreshCw className="size-3.5" /> {tr('Clear')}
            </Btn>
          )}
        </div>

        <Field label={tr('Optional note (e.g. under-eye fatigue, tooth sensitivity, nasal congestion, stiff neck)')}>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={tr('Describe what you would like checked...')}
            className={inputClass}
          />
        </Field>

        <Btn type="button" disabled={scanning || !imageDataUrl} onClick={runScan}>
          {scanning ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
          {scanning ? tr('Analyzing with AI Vision...') : tr('Run AI Face & Wellness Scan')}
        </Btn>
      </Card>

      {/* Right: Facial & Posture Wellness Report + Historical Scan Comparison */}
      <div className="flex flex-col gap-5">
        <Card className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                {tr('Step 1: Zone-by-Zone Observations · Step 2: Remedies, Exercises & Diet')}
              </p>
              <h2 className="font-serif text-2xl text-primary">{tr('Face & Posture Assessment & AI Plan')}</h2>
            </div>
            <Eye className="size-5 shrink-0 text-primary" />
          </div>

          {!result ? (
            <div className="flex flex-col gap-3">
              <p className="rounded-2xl border border-dashed border-border bg-secondary/25 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
                {tr('Capture or upload a clear photo to receive zone-by-zone observations, followed by tailored home remedies, facial/posture exercises, and diet guidance.')}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {[
                  { zone: 'Eyes & Under-Eye', cues: 'Fatigue, puffiness, dryness & eye-strain relaxation' },
                  { zone: 'Oral, Teeth & Lips', cues: 'Lip hydration, enamel & gum comfort hygiene cues' },
                  { zone: 'Nose & Sinus', cues: 'Sinus congestion comfort & breathing relief tips' },
                  { zone: 'Facial Skin', cues: 'Hydration balance, dullness & gentle barrier care' },
                  { zone: 'Neck & Posture', cues: 'Forward-head tilt, shoulder tension & alignment exercises' },
                  { zone: 'Before & After Progress', cues: 'Auto-saved history to compare improvement over time' },
                ].map((item) => (
                  <div key={item.zone} className="rounded-xl border border-border bg-secondary/20 px-3 py-2.5 text-xs">
                    <p className="font-semibold text-primary">{tr(item.zone)}</p>
                    <p className="mt-0.5 leading-snug text-muted-foreground">{tr(item.cues)}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3 text-sm">
              <p className="rounded-2xl bg-secondary/45 px-4 py-3 font-medium text-foreground">{result.identifiedSubject}</p>
              {result.progressComparison && (
                <p className="rounded-xl border border-primary/25 bg-card px-3.5 py-2.5 text-xs leading-relaxed text-primary">
                  <span className="font-semibold">{tr('Progress vs Previous Scan')}:</span> {result.progressComparison}
                </p>
              )}

              {/* PART 1: Zone-by-Zone Observations FIRST */}
              {result.observations.length > 0 && (
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                    {tr('1. Zone-by-Zone Observations')}
                  </p>
                  <ul className="flex flex-col gap-2">
                    {result.observations.map((obs, idx) => (
                      <li key={idx} className="rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">{obs.zone}</span>
                          <span
                            className={cn(
                              'rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase',
                              obs.status === 'attention' ? 'bg-amber-500/15 text-amber-700' : 'bg-secondary text-primary',
                            )}
                          >
                            {tr(obs.status === 'attention' ? 'Care cue' : 'Balanced')}
                          </span>
                        </div>
                        <p className="mt-1 text-muted-foreground">{obs.finding}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* PART 2: Natural Home Remedies */}
              {result.homeRemedies && result.homeRemedies.length > 0 && (
                <div className="rounded-2xl border border-primary/20 bg-secondary/35 p-4 text-xs">
                  <p className="font-semibold uppercase tracking-wider text-primary">{tr('2. Home Remedies for Detected Cues')}</p>
                  <ul className="mt-2 list-disc space-y-1.5 pl-4 text-foreground">
                    {result.homeRemedies.map((rem, idx) => (
                      <li key={idx}>{rem}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* PART 3: Guided Exercises & Posture Routines */}
              {result.exercisesAndRoutines && result.exercisesAndRoutines.length > 0 && (
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-primary">{tr('3. Exercises & Posture Routines')}</p>
                  {result.exercisesAndRoutines.map((ex, idx) => (
                    <div key={idx} className="rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">{ex.title}</span>
                        <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[10px] font-semibold text-primary">
                          {ex.duration}
                        </span>
                      </div>
                      <p className="mt-1 leading-relaxed text-muted-foreground">{ex.steps}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* PART 4: Dietary Plan & AI Issue Resolution */}
              {result.dietaryRecommendations && result.dietaryRecommendations.length > 0 && (
                <div className="rounded-2xl border border-primary/20 bg-accent/20 p-4 text-xs">
                  <p className="font-semibold uppercase tracking-wider text-primary">{tr('4. Recommended Foods & Dietary Guidance')}</p>
                  <ul className="mt-2 list-disc space-y-1.5 pl-4 text-foreground">
                    {result.dietaryRecommendations.map((d, idx) => (
                      <li key={idx}>{d}</li>
                    ))}
                  </ul>
                </div>
              )}

              {result.dailyRoutinePlan && (
                <p className="rounded-xl border border-primary/20 bg-card px-3.5 py-2.5 text-xs text-foreground">
                  <span className="font-semibold text-primary">{tr('Daily Routine')}:</span> {result.dailyRoutinePlan}
                </p>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <Link
                  href={`/diet?topic=${encodeURIComponent(result.identifiedSubject)}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                >
                  <Utensils className="size-3.5" /> {tr('Build AI Diet Plan for These Findings')}
                </Link>
                <Link
                  href={`/assistant?concern=${encodeURIComponent(`Based on my face & posture scan (${result.identifiedSubject}), how can I resolve each issue step by step?`)}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-primary/30 bg-card px-3.5 text-xs font-medium text-primary hover:bg-secondary/40"
                >
                  <MessageSquare className="size-3.5" /> {tr('Ask AI to Resolve Every Issue')}
                </Link>
              </div>

              {result.hydrationSleepTip && (
                <p className="rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs text-foreground">
                  <span className="font-semibold text-primary">{tr('Hydration & sleep link')}:</span> {result.hydrationSleepTip}
                </p>
              )}

              <p className="rounded-xl border border-border bg-card/70 px-3 py-2 text-[11px] text-muted-foreground">
                {result.disclaimer}
              </p>

              <Btn
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  onSendRegionsToCheck((result.mappedRegions || ['head']) as BodyRegionId[], result.identifiedSubject)
                }
              >
                <CheckCircle2 className="size-3.5" /> {tr('Open Symptom Check for Identified Zones')}
              </Btn>
            </div>
          )}
        </Card>

        <CollapsibleCard
          title={tr('Scan Progress History')}
          subtitle={scanHistory.length > 0 ? `${scanHistory.length} ${tr('saved scans')}` : tr('Compare scans over time')}
          icon={<History className="size-4 shrink-0 text-primary" />}
          mobileCollapsed
        >
          {scanHistory.length > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setScanHistory([])
                  try {
                    localStorage.removeItem('healix:faceScanHistory')
                  } catch {
                    // ignore
                  }
                }}
                className="inline-flex cursor-pointer items-center gap-1 text-xs text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-3.5" /> {tr('Clear')}
              </button>
            </div>
          )}
          {scanHistory.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {tr('Your previous face & posture scans are saved here so you can click any scan and track changes over time.')}
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              <ul className="flex flex-col gap-2">
                {scanHistory.slice(0, 6).map((item, idx) => {
                  const isActive = activeScanId === item.id
                  const isCompared = compareEntry?.id === item.id
                  return (
                    <li
                      key={item.id}
                      className={cn(
                        'rounded-2xl border px-3.5 py-2.5 text-xs transition',
                        isActive ? 'border-primary bg-secondary/40' : 'border-border bg-card',
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveScanId(item.id)
                            setResult(
                              item.fullResult || {
                                identifiedSubject: item.identifiedSubject,
                                observations: item.observations,
                                careSuggestions: [],
                                hydrationSleepTip: '',
                                mappedRegions: ['head'],
                                disclaimer: tr('Experimental wellness observation only — not a medical diagnosis.'),
                              },
                            )
                            toast.success(tr('Loaded saved scan report'))
                          }}
                          className="cursor-pointer text-left font-semibold text-primary hover:underline"
                        >
                          {idx === 0 ? tr('Latest Scan') : new Date(item.timestamp).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} ·{' '}
                          {tr(FOCUS_OPTIONS.find((f) => f.id === item.focusArea)?.label || 'Face Scan')}
                        </button>
                        <div className="flex items-center gap-2">
                          <span className="text-muted-foreground">
                            {item.balancedCount} {tr('balanced')} · {item.attentionCount} {tr('care cues')}
                          </span>
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => setCompareEntry(isCompared ? null : item)}
                              className={cn(
                                'cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
                                isCompared ? 'border-primary bg-primary text-primary-foreground' : 'border-primary/30 text-primary hover:bg-secondary/50',
                              )}
                            >
                              {isCompared ? tr('Hide Compare') : tr('Compare vs Latest')}
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="mt-1 line-clamp-2 text-muted-foreground">{item.identifiedSubject}</p>
                    </li>
                  )
                })}
              </ul>

              {compareEntry && scanHistory[0] && (
                <div className="rounded-2xl border border-primary/30 bg-secondary/35 p-3.5 text-xs">
                  <p className="font-semibold uppercase tracking-wider text-primary">
                    {tr('Scan Comparison')}: {new Date(compareEntry.timestamp).toLocaleDateString('en-IN')} → {tr('Latest Scan')}
                  </p>
                  <div className="mt-2 flex flex-col gap-1.5">
                    {scanHistory[0].observations.map((latestObs) => {
                      const prevObs = compareEntry.observations.find(
                        (o) => o.zone.toLowerCase() === latestObs.zone.toLowerCase(),
                      )
                      const deltaLabel = !prevObs
                        ? tr('New')
                        : prevObs.status === 'attention' && latestObs.status === 'normal'
                          ? tr('Improved')
                          : prevObs.status === 'normal' && latestObs.status === 'attention'
                            ? tr('New care cue')
                            : tr('Unchanged')
                      return (
                        <div key={latestObs.zone} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-card px-3 py-2">
                          <span className="font-semibold text-foreground">{latestObs.zone}</span>
                          <span className="text-muted-foreground">
                            {prevObs ? tr(prevObs.status === 'attention' ? 'Care cue' : 'Balanced') : '–'} →{' '}
                            <strong className="text-primary">{tr(latestObs.status === 'attention' ? 'Care cue' : 'Balanced')}</strong>{' '}
                            ({deltaLabel})
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </CollapsibleCard>
      </div>
    </div>
  )
}
