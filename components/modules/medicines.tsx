'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { AlertTriangle, ArrowLeft, Bell, BellOff, Calendar, Camera, Check, Clock, Download, Eye, FileText, ImageIcon, Loader2, MessageCircle, Pencil, Phone, Plus, RefreshCw, ShieldAlert, Sparkles, Stethoscope, Trash2, Upload, Volume2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ProgressRing } from '@/components/healix/progress-ring'
import { Btn, Card, CollapsibleCard, Field, Modal, PageHeader, Tabs, inputClass } from '@/components/healix/ui'
import { ALARM_SOUNDS, ensureNotificationPermission, playAlarmSound, unlockAlarmAudio, type AlarmSoundId } from '@/lib/alarm'
import { dispatchHealixAlarmTest } from '@/components/healix/alarm-runner'
import { ApiError, apiFetch, downloadApiFile, fetchApiFileBlobUrl, isNativeMobile } from '@/lib/api'
import { shiftDate, type ExtractedPrescriptionMedicine, type Medicine, type PrescriptionItem, type PrescriptionTimingSlot } from '@/lib/health'
import { getLangMeta } from '@/lib/i18n'
import { dosesFor, formatTime } from '@/lib/medicines'
import { capturePhotoAsFileUnified, requestNotificationPermissionUnified } from '@/lib/native'
import { useApp } from '@/lib/store'
import { cn } from '@/lib/utils'
import { parseCalendarDate, validatePersonName } from '@/lib/validation'

type ScannedCandidate = {
  include: boolean
  name: string
  strength: string
  dosage: string
  frequency: string
  timingSlots: PrescriptionTimingSlot[]
  times: string[]
  durationDays: string
  startDate: string
  endDate: string
  instructions: string
  remindersEnabled: boolean
  confidence: 'high' | 'uncertain'
  uncertainFields: string[]
  verifiedByUser: boolean
}

const TIMING_SLOTS: Array<{ id: PrescriptionTimingSlot; label: string; time: string }> = [
  { id: 'morning', label: 'Morning', time: '08:00' },
  { id: 'afternoon', label: 'Afternoon', time: '13:00' },
  { id: 'evening', label: 'Evening', time: '18:00' },
  { id: 'bedtime', label: 'Bedtime', time: '22:00' },
]

function slotDefaultsFromTimes(times: string[]): PrescriptionTimingSlot[] {
  return TIMING_SLOTS.filter((s) => times.includes(s.time)).map((s) => s.id)
}

function addDurationDays(startDate: string, daysStr: string): string {
  const n = Number(daysStr)
  if (!Number.isFinite(n) || n < 1 || n > 365 || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return ''
  return shiftDate(startDate, Math.round(n) - 1)
}

async function inspectPrescriptionFile(
  file: File,
): Promise<{
  ok: true
  previewUrl: string
  isPdf: boolean
  qualityStatus: 'good' | 'warn'
  qualityMessage: string
} | { ok: false; error: string }> {
  const lower = file.name.toLowerCase()
  const extOk = /\.(pdf|png|jpe?g)$/.test(lower)
  const mime = (file.type || '').toLowerCase()
  const mimeOk = !mime || ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'].includes(mime)
  if (!extOk || !mimeOk) {
    return { ok: false, error: 'Unsupported format. Choose a JPG, JPEG, PNG, or PDF prescription file.' }
  }
  if (file.size < 64) {
    return { ok: false, error: 'Selected file appears empty or corrupted.' }
  }
  if (file.size > 10 * 1024 * 1024) {
    return { ok: false, error: 'File exceeds the 10 MB limit. Compress or retake the photo.' }
  }

  const isPdf = lower.endsWith('.pdf') || mime === 'application/pdf'
  const previewUrl = URL.createObjectURL(file)
  if (isPdf) {
    return {
      ok: true,
      previewUrl,
      isPdf: true,
      qualityStatus: 'good',
      qualityMessage: `PDF ready (${Math.max(1, Math.round(file.size / 1024))} KB)`,
    }
  }

  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const w = img.naturalWidth
      const h = img.naturalHeight
      if (w < 180 || h < 180) {
        URL.revokeObjectURL(previewUrl)
        resolve({
          ok: false,
          error: `Image is too small (${w}×${h}px). Please retake a clearer, closer photo of the prescription.`,
        })
        return
      }
      const kb = Math.max(1, Math.round(file.size / 1024))
      if (w < 500 || h < 500 || file.size < 25 * 1024) {
        resolve({
          ok: true,
          previewUrl,
          isPdf: false,
          qualityStatus: 'warn',
          qualityMessage: `Low resolution (${w}×${h}px · ${kb} KB). Handwriting may be unclear — retake closer if needed.`,
        })
        return
      }
      resolve({
        ok: true,
        previewUrl,
        isPdf: false,
        qualityStatus: 'good',
        qualityMessage: `Clear photo (${w}×${h}px · ${kb} KB)`,
      })
    }
    img.onerror = () => {
      URL.revokeObjectURL(previewUrl)
      resolve({ ok: false, error: 'Unable to decode image file. Try another JPG or PNG.' })
    }
    img.src = previewUrl
  })
}

const emptyForm = (today: string) => ({
  name: '',
  dosage: '',
  frequency: 'Daily',
  times: ['08:00'],
  instructions: '',
  startDate: today,
  endDate: '',
  refillDate: '',
  remainingDoses: '',
})

export function Medicines() {
  const params = useSearchParams()
  const fromCare = params.get('fromCare') === '1'
  const fromAssistant = params.get('fromAssistant') === '1'
  const careProvider = (params.get('provider') || '').trim()
  const draftName = (params.get('name') || '').trim()
  const draftDosage = (params.get('dosage') || '').trim()
  const draftFrequency = (params.get('frequency') || '').trim()
  const draftTime = (params.get('time') || '').trim()
  const draftInstructions = (params.get('instructions') || '').trim()
  const urlAction = (params.get('action') || '').trim()
  const { t, tr, lang, data, today, setDose, addMedicine, updateMedicine, removeMedicine, uploadDocument, deletePrescription, refreshMe, updateProfile } = useApp()
  const [tab, setTab] = useState<'schedule' | 'history' | 'cabinet'>('schedule')
  const [open, setOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [remindersOn, setRemindersOn] = useState(true)
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>('default')
  const [form, setForm] = useState(() => emptyForm(today))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const scanRef = useRef<HTMLInputElement>(null)
  const scanCameraRef = useRef<HTMLInputElement>(null)
  const notifiedKeys = useRef<Set<string>>(new Set())
  const careInitRef = useRef(false)

  const [interactionCandidate, setInteractionCandidate] = useState('')
  const [interactionBusy, setInteractionBusy] = useState(false)
  const [interactionResult, setInteractionResult] = useState<{
    summary: string
    warnings: Array<{ severity: 'high' | 'moderate' | 'info'; title: string; detail: string }>
  } | null>(null)

  const [seForm, setSeForm] = useState({ medicineName: '', symptom: '', severity: 'Mild' as 'Mild' | 'Moderate' | 'Severe', notes: '' })
  const [seBusy, setSeBusy] = useState(false)
  const [caregiverName, setCaregiverName] = useState('')
  const [caregiverPhone, setCaregiverPhone] = useState('')

  useEffect(() => {
    const rsCareName = data?.profile.reminderSettings?.caregiverName
    const rsCarePhone = data?.profile.reminderSettings?.caregiverPhone
    if (rsCareName) setCaregiverName(rsCareName)
    else if (data?.profile.emergencyContactName) setCaregiverName(data.profile.emergencyContactName)
    try {
      const saved = localStorage.getItem('healix:caregiverPhone')
      if (rsCarePhone) setCaregiverPhone(rsCarePhone)
      else if (saved) setCaregiverPhone(saved)
      else if (data?.profile.emergencyContactPhone) setCaregiverPhone(data.profile.emergencyContactPhone)
    } catch {
      // ignore storage errors
    }
  }, [
    data?.profile.reminderSettings?.caregiverName,
    data?.profile.reminderSettings?.caregiverPhone,
    data?.profile.emergencyContactName,
    data?.profile.emergencyContactPhone,
  ])

  async function runInteractionCheck() {
    setInteractionBusy(true)
    try {
      const res = await apiFetch<{
        summary: string
        warnings: Array<{ severity: 'high' | 'moderate' | 'info'; title: string; detail: string }>
      }>('/api/medicines/interactions', {
        method: 'POST',
        json: { candidateName: interactionCandidate.trim() || undefined, lang },
      })
      setInteractionResult(res)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tr('Could not check interactions right now.'))
    } finally {
      setInteractionBusy(false)
    }
  }

  async function logSideEffect(e: React.FormEvent) {
    e.preventDefault()
    if (!seForm.medicineName.trim() || !seForm.symptom.trim()) {
      return toast.error(tr('Select a medicine and describe the side effect.'))
    }
    setSeBusy(true)
    try {
      await apiFetch('/api/medicines/side-effect', {
        method: 'POST',
        json: seForm,
      })
      await refreshMe()
      setSeForm({ medicineName: '', symptom: '', severity: 'Mild', notes: '' })
      toast.success(tr('Side effect saved to your Health History'))
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tr('Could not save side effect.'))
    } finally {
      setSeBusy(false)
    }
  }

  useEffect(() => {
    if (!data || careInitRef.current) return
    if (!fromCare && !fromAssistant) return
    careInitRef.current = true
    setEditingId(null)
    setForm({
      ...emptyForm(today),
      name: fromAssistant ? draftName : '',
      dosage: fromAssistant ? draftDosage : '',
      frequency:
        fromAssistant && ['Daily', 'Twice daily', 'Weekly', 'As needed'].includes(draftFrequency)
          ? draftFrequency
          : 'Daily',
      times: fromAssistant && /^\d{2}:\d{2}$/.test(draftTime) ? [draftTime] : ['08:00'],
      instructions: fromCare && careProvider ? `Prescribed by ${careProvider}` : fromAssistant ? draftInstructions : '',
    })
    setErrors({})
    setOpen(true)
  }, [data, fromCare, fromAssistant, careProvider, draftName, draftDosage, draftFrequency, draftTime, draftInstructions, today])

  // Scanner & Review state (upload preview + mandatory verification before saving)
  const [scanOpen, setScanOpen] = useState(false)
  const [scanStep, setScanStep] = useState<'upload' | 'review'>('upload')
  const [scanFile, setScanFile] = useState<File | null>(null)
  const [scanPreviewUrl, setScanPreviewUrl] = useState('')
  const [scanPreviewIsPdf, setScanPreviewIsPdf] = useState(false)
  const [scanQuality, setScanQuality] = useState<{ status: 'good' | 'warn'; message: string } | null>(null)
  const [scanUploadError, setScanUploadError] = useState('')
  const [scanning, setScanning] = useState(false)
  const [scanDocId, setScanDocId] = useState<string | null>(null)
  const [scanDoctorName, setScanDoctorName] = useState('')
  const [scanPrescriptionDate, setScanPrescriptionDate] = useState('')
  const [scanSpecialInstructions, setScanSpecialInstructions] = useState('')
  const [scanCandidates, setScanCandidates] = useState<ScannedCandidate[]>([])
  const [scanWarnings, setScanWarnings] = useState<string[]>([])
  const [patientConfirmed, setPatientConfirmed] = useState(false)
  const [scanReviewError, setScanReviewError] = useState('')
  const [savingScan, setSavingScan] = useState(false)
  const [showReviewPreview, setShowReviewPreview] = useState(true)

  const urlActionRef = useRef('')
  useEffect(() => {
    if (!data || !urlAction) return
    if (urlActionRef.current === urlAction) return
    urlActionRef.current = urlAction
    if (urlAction === 'scan') {
      setTab('schedule')
      setScanStep('upload')
      setScanOpen(true)
    } else if (urlAction === 'add') {
      setTab('schedule')
      setEditingId(null)
      setForm(emptyForm(today))
      setErrors({})
      setOpen(true)
    }
  }, [data, urlAction, today])
  const [viewPrescription, setViewPrescription] = useState<PrescriptionItem | null>(null)
  const [historyPreviewUrl, setHistoryPreviewUrl] = useState('')
  const [historyPreviewMime, setHistoryPreviewMime] = useState('')
  const [historyPreviewLoading, setHistoryPreviewLoading] = useState(false)

  useEffect(() => {
    return () => {
      if (scanPreviewUrl && scanPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(scanPreviewUrl)
    }
  }, [scanPreviewUrl])

  useEffect(() => {
    return () => {
      if (historyPreviewUrl && historyPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(historyPreviewUrl)
    }
  }, [historyPreviewUrl])

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifPerm('unsupported')
    } else {
      setNotifPerm(Notification.permission)
    }
  }, [])

  useEffect(() => {
    if (!data || !remindersOn) return
    const checkDue = () => {
      const due = dosesFor(data, today).filter((d) => d.status === 'due')
      for (const d of due) {
        const key = `${d.med.id}|${today}|${d.time}`
        if (notifiedKeys.current.has(key)) continue
        notifiedKeys.current.add(key)
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          new Notification(`Healix Medicine Reminder: ${d.med.name}`, {
            body: `${d.med.dosage} · Scheduled at ${formatTime(d.time)}`,
          })
        }
      }
    }
    checkDue()
    const id = setInterval(checkDue, 60000)
    return () => clearInterval(id)
  }, [data, today, remindersOn])

  if (!data) return null

  const rs = data?.profile.reminderSettings || {}
  const medicineAlarmEnabled = rs.medicineAlarmEnabled ?? remindersOn
  const medicineSound: AlarmSoundId = (rs.medicineSound as AlarmSoundId) || 'medical-beep'
  const speakAlerts = rs.speakAlerts !== false
  const doses = dosesFor(data, today)
  const taken = doses.filter((d) => d.status === 'taken').length
  const historyDays = Array.from({ length: 7 }, (_, i) => shiftDate(today, -i - 1))
  const past = historyDays.flatMap((d) => dosesFor(data, d))
  const missed = past.filter((d) => d.status === 'missed')
  const adherence = past.length ? past.filter((d) => d.status === 'taken').length / past.length : 0

  const refillSoon = data.medicines.filter(
    (m) =>
      (typeof m.remainingDoses === 'number' && m.remainingDoses <= 5) ||
      (m.endDate && m.endDate <= shiftDate(today, 2)) ||
      (m.refillDate && m.refillDate <= shiftDate(today, 3)),
  )

  function openAdd() {
    setEditingId(null)
    setForm(emptyForm(today))
    setErrors({})
    setOpen(true)
  }

  function openEdit(m: Medicine) {
    setEditingId(m.id)
    setForm({
      name: m.name,
      dosage: m.dosage,
      frequency: m.frequency || 'Daily',
      times: m.times.length ? m.times : ['08:00'],
      instructions: m.instructions || '',
      startDate: m.startDate || today,
      endDate: m.endDate || '',
      refillDate: m.refillDate || '',
      remainingDoses: typeof m.remainingDoses === 'number' ? String(m.remainingDoses) : '',
    })
    setErrors({})
    setOpen(true)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const errs: Record<string, string> = {}
    if (form.name.trim().length < 2 || !/\p{L}/u.test(form.name)) errs.name = 'Enter a valid medicine name.'
    if (!form.dosage.trim()) errs.dosage = 'Enter the prescribed dose, e.g. 500 mg · 1 tablet.'
    if (form.times.some((x) => !/^\d{2}:\d{2}$/.test(x))) errs.times = 'Set a valid time for each dose.'
    if (!parseCalendarDate(form.startDate)) errs.startDate = 'Enter a valid start date.'
    if (form.endDate) {
      if (!parseCalendarDate(form.endDate)) errs.endDate = 'Enter a valid end date.'
      else if (form.endDate < form.startDate) errs.endDate = 'End date cannot be before start date.'
    }
    setErrors(errs)
    if (Object.keys(errs).length) return

    setSaving(true)
    const payload = {
      name: form.name.trim(),
      dosage: form.dosage.trim(),
      frequency: form.frequency,
      times: [...new Set(form.times)].sort(),
      instructions: form.instructions.trim(),
      startDate: form.startDate || today,
      endDate: form.endDate || undefined,
      refillDate: form.refillDate || undefined,
      remainingDoses: form.remainingDoses ? Math.max(0, Math.round(Number(form.remainingDoses))) : null,
      remindersEnabled: remindersOn,
    }
    const ok = editingId ? await updateMedicine(editingId, payload) : await addMedicine(payload)
    setSaving(false)
    if (ok) {
      toast.success(editingId ? `${form.name} updated` : `${form.name} added`, {
        description: `Reminders set for ${payload.times.map(formatTime).join(', ')}`,
      })
      setForm(emptyForm(today))
      setEditingId(null)
      setOpen(false)
    }
  }

  async function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    const check = await inspectPrescriptionFile(f)
    if (!check.ok) return toast.error(check.error)
    if (check.previewUrl.startsWith('blob:')) URL.revokeObjectURL(check.previewUrl)
    setUploading(true)
    const saved = await uploadDocument(f, 'prescription')
    setUploading(false)
    if (saved) toast.success('Prescription saved securely')
  }

  function resetScannerModal() {
    if (scanPreviewUrl && scanPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(scanPreviewUrl)
    setScanFile(null)
    setScanPreviewUrl('')
    setScanPreviewIsPdf(false)
    setScanQuality(null)
    setScanUploadError('')
    setScanDocId(null)
    setScanDoctorName('')
    setScanPrescriptionDate('')
    setScanSpecialInstructions('')
    setScanCandidates([])
    setScanWarnings([])
    setPatientConfirmed(false)
    setScanReviewError('')
    setScanStep('upload')
  }

  function openPrescriptionScannerModal() {
    resetScannerModal()
    setScanOpen(true)
  }

  async function selectPrescriptionFileForPreview(f: File) {
    setScanUploadError('')
    const check = await inspectPrescriptionFile(f)
    if (!check.ok) {
      setScanUploadError(check.error)
      return
    }
    if (scanPreviewUrl && scanPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(scanPreviewUrl)
    setScanFile(f)
    setScanPreviewUrl(check.previewUrl)
    setScanPreviewIsPdf(check.isPdf)
    setScanQuality({ status: check.qualityStatus, message: check.qualityMessage })
    setScanDocId(null)
  }

  async function onScanFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    await selectPrescriptionFileForPreview(f)
  }

  async function handleScannerCameraPick() {
    if (isNativeMobile()) {
      try {
        const { file } = await capturePhotoAsFileUnified('prescription-scan.jpg', 'camera')
        await selectPrescriptionFileForPreview(file)
      } catch (err) {
        if (err instanceof Error && /cancel/i.test(err.message)) return
        toast.error(err instanceof Error ? err.message : 'Unable to capture photo')
      }
      return
    }
    scanCameraRef.current?.click()
  }

  async function handleScannerGalleryPick() {
    scanRef.current?.click()
  }

  function mapExtractedToCandidates(items: ExtractedPrescriptionMedicine[]): ScannedCandidate[] {
    return items.map((c) => {
      const slots: PrescriptionTimingSlot[] = Array.isArray(c.timingSlots)
        ? c.timingSlots
        : slotDefaultsFromTimes(c.times || [])
      const times =
        Array.isArray(c.times) && c.times.length > 0
          ? c.times
          : slots.map((s) => TIMING_SLOTS.find((ts) => ts.id === s)?.time || '08:00')
      const durStr = c.durationDays ? String(c.durationDays) : ''
      const uncertainFields = Array.isArray(c.uncertainFields) ? c.uncertainFields : []
      const isHigh = c.confidence === 'high' && uncertainFields.length === 0 && times.length > 0 && Boolean(c.dosage)
      return {
        include: true,
        name: c.name || '',
        strength: c.strength || '',
        dosage: c.dosage || '',
        frequency: c.frequency || 'Daily',
        timingSlots: slots,
        times,
        durationDays: durStr,
        startDate: today,
        endDate: addDurationDays(today, durStr),
        instructions: c.instructions || '',
        remindersEnabled: isHigh,
        confidence: c.confidence === 'high' ? 'high' : 'uncertain',
        uncertainFields,
        verifiedByUser: isHigh,
      }
    })
  }

  async function runAiScanOnSelectedFile() {
    if (!scanFile) return
    setScanning(true)
    setScanUploadError('')
    try {
      const fd = new FormData()
      fd.append('file', scanFile)
      fd.append('lang', lang)
      const res = await apiFetch<{
        document: PrescriptionItem
        doctorName?: string
        prescriptionDate?: string
        specialInstructions?: string
        candidates: ExtractedPrescriptionMedicine[]
        warnings: string[]
      }>('/api/medicines/scan', { method: 'POST', body: fd, timeoutMs: 45000 })

      await refreshMe()
      setScanDocId(res.document.id)
      setScanDoctorName(res.doctorName || '')
      setScanPrescriptionDate(res.prescriptionDate || '')
      setScanSpecialInstructions(res.specialInstructions || '')
      setScanCandidates(mapExtractedToCandidates(res.candidates || []))
      setScanWarnings(res.warnings || [])
      setPatientConfirmed(false)
      setScanReviewError('')
      setScanStep('review')
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Could not scan prescription'
      setScanUploadError(msg)
      toast.error(msg)
    } finally {
      setScanning(false)
    }
  }

  async function openHistoryDetail(p: PrescriptionItem) {
    setViewPrescription(p)
    if (historyPreviewUrl && historyPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(historyPreviewUrl)
    setHistoryPreviewUrl('')
    setHistoryPreviewMime(p.mimeType || '')
    setHistoryPreviewLoading(true)
    try {
      const res = await fetchApiFileBlobUrl(`/api/medicines/prescriptions/${p.id}/file`)
      setHistoryPreviewUrl(res.url)
      setHistoryPreviewMime(res.mimeType)
    } catch {
      setHistoryPreviewUrl('')
    } finally {
      setHistoryPreviewLoading(false)
    }
  }

  async function openSavedPrescriptionInReview(p: PrescriptionItem) {
    setViewPrescription(null)
    resetScannerModal()
    setScanDocId(p.id)
    setScanDoctorName(p.doctorName || '')
    setScanPrescriptionDate(p.prescriptionDate || '')
    setScanSpecialInstructions(p.specialInstructions || '')
    setScanWarnings(p.warnings || [])
    setScanCandidates(mapExtractedToCandidates(p.extractedMedicines || []))
    setScanStep('review')
    setScanOpen(true)
    try {
      const res = await fetchApiFileBlobUrl(`/api/medicines/prescriptions/${p.id}/file`)
      setScanPreviewUrl(res.url)
      setScanPreviewIsPdf(res.mimeType === 'application/pdf' || p.name.toLowerCase().endsWith('.pdf'))
    } catch {
      // ignore preview error if unavailable
    }
  }

  function addBlankCandidateRow() {
    setScanCandidates((list) => [
      ...list,
      {
        include: true,
        name: '',
        strength: '',
        dosage: '',
        frequency: 'Daily',
        timingSlots: ['morning'],
        times: ['08:00'],
        durationDays: '',
        startDate: today,
        endDate: '',
        instructions: '',
        remindersEnabled: true,
        confidence: 'uncertain',
        uncertainFields: ['name', 'dosage'],
        verifiedByUser: true,
      },
    ])
  }

  async function confirmScannedMedicines(e: React.FormEvent) {
    e.preventDefault()
    setScanReviewError('')
    if (!patientConfirmed) {
      setScanReviewError('Tick the verification confirmation box after checking every field against your prescription.')
      return
    }
    if (scanDoctorName.trim()) {
      const dr = validatePersonName(scanDoctorName, { label: 'Doctor name', required: false, allowTitlePrefix: true })
      if (!dr.ok) {
        setScanReviewError(dr.error || 'Enter a valid doctor name.')
        return
      }
    }
    const picked = scanCandidates.filter((c) => c.include)
    if (picked.length === 0) {
      setScanReviewError('Select at least one medicine (or add a row) to save to your cabinet.')
      return
    }
    for (const item of picked) {
      if (item.name.trim().length < 2 || !/\p{L}/u.test(item.name)) {
        setScanReviewError('Every selected medicine must have a valid name with letters.')
        return
      }
      if (!item.strength.trim() && !item.dosage.trim()) {
        setScanReviewError(`Enter the dosage or strength for "${item.name}".`)
        return
      }
      if (item.times.length === 0 || item.times.some((tm) => !/^\d{2}:\d{2}$/.test(tm))) {
        setScanReviewError(`Select at least one reminder timing for "${item.name}".`)
        return
      }
      if (!parseCalendarDate(item.startDate)) {
        setScanReviewError(`Enter a valid start date for "${item.name}".`)
        return
      }
      if (item.endDate && (!parseCalendarDate(item.endDate) || item.endDate < item.startDate)) {
        setScanReviewError(`End date cannot be earlier than start date for "${item.name}".`)
        return
      }
    }

    setSavingScan(true)
    try {
      if (scanDocId) {
        const res = await apiFetch<{ savedMedicines: Medicine[] }>(
          `/api/medicines/prescriptions/${scanDocId}/confirm`,
          {
            method: 'POST',
            json: {
              confirmed: true,
              doctorName: scanDoctorName.trim(),
              prescriptionDate: scanPrescriptionDate.trim(),
              specialInstructions: scanSpecialInstructions.trim(),
              medicines: scanCandidates.map((c) => ({
                include: c.include,
                name: c.name.trim(),
                strength: c.strength.trim(),
                dosage: c.dosage.trim(),
                frequency: c.frequency || 'Daily',
                timingSlots: c.timingSlots,
                times: [...new Set(c.times)].sort(),
                durationDays: c.durationDays ? Math.round(Number(c.durationDays)) : null,
                startDate: c.startDate || today,
                endDate: c.endDate || '',
                instructions: c.instructions.trim(),
                remindersEnabled: c.remindersEnabled,
                confidence: c.confidence,
                uncertainFields: c.uncertainFields,
                verifiedByUser: true,
              })),
            },
          },
        )
        await refreshMe()
        toast.success(`Verified prescription & saved ${res.savedMedicines.length} medicine reminder(s)`)
        setScanOpen(false)
        resetScannerModal()
        return
      }

      let savedCount = 0
      for (const item of picked) {
        const doseText = [item.strength, item.dosage].filter(Boolean).join(' · ')
        const ok = await addMedicine({
          name: item.name.trim(),
          dosage: doseText,
          frequency: item.frequency || 'Daily',
          times: [...new Set(item.times)].sort(),
          instructions: item.instructions.trim(),
          startDate: item.startDate || today,
          endDate: item.endDate || undefined,
          remindersEnabled: item.remindersEnabled,
        })
        if (ok) savedCount++
      }
      if (savedCount > 0) {
        toast.success(`Saved ${savedCount} verified medicine(s) to your cabinet`)
        setScanOpen(false)
        resetScannerModal()
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Could not save verified prescription'
      setScanReviewError(msg)
      toast.error(msg)
    } finally {
      setSavingScan(false)
    }
  }

  async function enableBrowserNotifications() {
    const granted = await requestNotificationPermissionUnified()
    setNotifPerm(granted ? 'granted' : 'denied')
    if (granted) {
      toast.success('Reminders enabled')
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification('Healix Reminders Active', { body: 'You will receive alerts when a medicine dose is due.' })
        } catch {
          // ignore on native Android WebView
        }
      }
    } else {
      toast('Notification permission was not granted — in-app reminders remain active.')
    }
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-8">
      <PageHeader
        eyebrow={t('nav.medicines')}
        title={t('med.title')}
        description="Every dose you log earns 5 wellness points. Scan prescriptions or medicine strips and verify every detail before saving."
        action={
          <div className="flex flex-wrap gap-2">
            <input ref={scanRef} type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" className="sr-only" onChange={onScanFile} tabIndex={-1} />
            <input ref={scanCameraRef} type="file" accept="image/jpeg,image/png,image/jpg" capture="environment" className="sr-only" onChange={onScanFile} tabIndex={-1} />
            <Btn variant="secondary" size="sm" disabled={scanning} onClick={openPrescriptionScannerModal} className="sm:h-10 sm:px-5">
              {scanning ? <Loader2 className="animate-spin" /> : <Camera />}
              {scanning ? 'Scanning…' : 'Scan prescription'}
            </Btn>
            <Btn size="sm" onClick={openAdd} className="sm:h-10 sm:px-5">
              <Plus /> {t('med.addBtn')}
            </Btn>
          </div>
        }
      />

      {fromAssistant && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-primary/25 bg-secondary/40 text-sm">
          <div>
            <p className="font-medium text-primary">Review Medicine Reminder Draft from AI Assistant</p>
            <p className="text-xs text-muted-foreground">
              Verify or complete the medicine name, prescribed strength, dosage, and reminder timings from your label before saving.
            </p>
          </div>
          <Link
            href="/assistant"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground hover:border-primary/40"
          >
            <ArrowLeft className="size-3.5" /> Back to AI Assistant
          </Link>
        </Card>
      )}

      {fromCare && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-primary/25 bg-secondary/40 text-sm">
          <div>
            <p className="font-medium text-primary">
              Manual Prescription Entry{careProvider ? ` · ${careProvider}` : ''}
            </p>
            <p className="text-xs text-muted-foreground">
              Enter the exact medicine name, strength, dosage, and timings printed on your doctor&apos;s prescription.
            </p>
          </div>
          <Link
            href="/nearby"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground hover:border-primary/40"
          >
            <ArrowLeft className="size-3.5" /> Back to Find Care
          </Link>
        </Card>
      )}

      {refillSoon.length > 0 && (() => {
        const restockMsg = [
          `Healix Medicine Restock Alert:`,
          ...refillSoon.map((m) => {
            const stockNote =
              typeof m.remainingDoses === 'number'
                ? m.remainingDoses === 0
                  ? 'OUT OF STOCK (0 left)'
                  : `${m.remainingDoses} doses left`
                : m.endDate
                  ? `Course ends ${m.endDate}`
                  : `Refill due ${m.refillDate}`
            return `- ${m.name} (${m.dosage}) | From ${m.startDate}${m.endDate ? ` To ${m.endDate}` : ''} | ${stockNote}`
          }),
          `Please help restock these medicines soon.`,
        ].join('\n')
        const cleanDigits = caregiverPhone.replace(/\D/g, '').replace(/^0+/, '')
        const waPhone = /^[6-9]\d{9}$/.test(cleanDigits) ? `91${cleanDigits}` : cleanDigits
        const smsHref = `sms:${caregiverPhone.replace(/\s+/g, '')}?body=${encodeURIComponent(restockMsg)}`
        const waHref = waPhone
          ? `https://api.whatsapp.com/send?phone=${waPhone}&text=${encodeURIComponent(restockMsg)}`
          : `https://api.whatsapp.com/send?text=${encodeURIComponent(restockMsg)}`

        return (
          <Card className="flex flex-col gap-3 border-destructive/30 bg-destructive/5 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <ShieldAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
                <div>
                  <p className="font-semibold text-destructive">
                    {tr('Automatic Medicine Restock & Course Completion Alert')}
                  </p>
                  <p className="mt-0.5 text-xs text-foreground">
                    {tr('Detected from your medicine database — notifications & sound alerts trigger automatically without clicking anything')}:
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-800">
                <Bell className="size-3.5" /> {tr('Auto-Alerts Active')}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {refillSoon.map((m) => {
                const isOut = typeof m.remainingDoses === 'number' && m.remainingDoses === 0
                const isEnded = Boolean(m.endDate) && m.endDate! <= today
                const statusLabel = isOut
                  ? tr('OUT OF STOCK · 0 left')
                  : isEnded
                    ? `${tr('DOSAGE COMPLETED')} · ${m.endDate}`
                    : typeof m.remainingDoses === 'number'
                      ? `${m.remainingDoses} ${tr('doses left')}`
                      : `${tr('Refill by')} ${m.refillDate || m.endDate}`
                return (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center gap-2 rounded-2xl border border-destructive/25 bg-card px-3 py-1.5 text-xs"
                  >
                    <span className="font-semibold text-foreground">{m.name}</span>
                    <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">
                      {statusLabel}
                    </span>
                    {typeof m.remainingDoses === 'number' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await updateMedicine(m.id, { remainingDoses: (m.remainingDoses || 0) + 10 })
                          toast.success(`${m.name}: +10 ${tr('doses restocked')}`)
                        }}
                        className="cursor-pointer rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-medium text-primary-foreground hover:opacity-90"
                      >
                        +10 {tr('Restock')}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-card p-3">
              <input
                value={caregiverName}
                onChange={(e) => setCaregiverName(e.target.value)}
                placeholder={tr('Caregiver name')}
                className={cn(inputClass, 'h-9 w-full text-xs sm:min-w-[150px] sm:flex-1')}
              />
              <input
                type="tel"
                value={caregiverPhone}
                onChange={(e) => {
                  const val = e.target.value
                  setCaregiverPhone(val)
                  try {
                    localStorage.setItem('healix:caregiverPhone', val)
                  } catch {
                    // ignore
                  }
                }}
                placeholder={tr('Caregiver mobile number (e.g. +91 98765 43210)')}
                className={cn(inputClass, 'h-9 w-full text-xs sm:min-w-[200px] sm:flex-1')}
              />
              <Btn
                type="button"
                size="sm"
                variant="outline"
                onClick={async () => {
                  const ok = await updateProfile({
                    reminderSettings: { caregiverName: caregiverName.trim(), caregiverPhone: caregiverPhone.trim() },
                  })
                  if (ok) toast.success(tr('Caregiver restock contact saved'))
                }}
              >
                {tr('Save Caregiver')}
              </Btn>
              <a
                href={smsHref}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground"
              >
                <MessageCircle className="size-3.5" /> {tr('SMS Caregiver')}
              </a>
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-primary/40 bg-secondary px-3.5 text-xs font-medium text-primary"
              >
                <MessageCircle className="size-3.5" /> {tr('WhatsApp Caregiver')}
              </a>
              {caregiverPhone.trim() && (
                <a
                  href={`tel:${caregiverPhone.trim()}`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-medium text-foreground"
                >
                  <Phone className="size-3.5" /> {tr('Call Caregiver')}
                </a>
              )}
            </div>
          </Card>
        )
      })()}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
        <Card className="flex items-center gap-3 sm:gap-5">
          <ProgressRing value={doses.length ? taken / doses.length : 0} size={64} stroke={7} label="Today’s doses" className="shrink-0 sm:size-[84px]">
            <span className="font-serif text-base text-primary sm:text-xl">{taken}/{doses.length}</span>
          </ProgressRing>
          <div className="min-w-0"><p className="text-xs text-muted-foreground sm:text-sm">Today</p><p className="truncate text-sm font-medium text-foreground">doses taken</p></div>
        </Card>
        <Card className="flex items-center gap-3 sm:gap-5">
          <ProgressRing value={adherence} size={64} stroke={7} color="var(--chart-3)" label="7-day adherence" className="shrink-0 sm:size-[84px]">
            <span className="font-serif text-base text-primary sm:text-xl">{Math.round(adherence * 100)}%</span>
          </ProgressRing>
          <div className="min-w-0"><p className="text-xs text-muted-foreground sm:text-sm">Last 7 days</p><p className="truncate text-sm font-medium text-foreground">adherence</p></div>
        </Card>
        <CollapsibleCard
          title={tr('Medicine alarm & sound')}
          badge={
            <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', medicineAlarmEnabled ? 'bg-secondary text-primary' : 'bg-muted text-muted-foreground')}>
              {medicineAlarmEnabled ? tr('On') : tr('Paused')}
            </span>
          }
          subtitle={medicineAlarmEnabled ? `${missed.length} ${tr('missed this week')}` : tr('Paused — no alarm sounds')}
          mobileCollapsed
          className="col-span-2 flex flex-col justify-between gap-3 md:col-span-1"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-foreground">{tr('Enable medicine alarms')}</p>
            <button
              type="button"
              role="switch"
              aria-checked={medicineAlarmEnabled}
              aria-label="Medicine reminders"
              onClick={async () => {
                unlockAlarmAudio()
                const nextOn = !medicineAlarmEnabled
                setRemindersOn(nextOn)
                const ok = await updateProfile({ reminderSettings: { medicineAlarmEnabled: nextOn } })
                if (!ok) return
                if (nextOn) {
                  await ensureNotificationPermission()
                  playAlarmSound(medicineSound, { repeatCount: 1 })
                  // Clear today's alarm locks so upcoming/grace-window doses ring properly
                  for (const item of doses) {
                    localStorage.removeItem(`healix:alarm:med:${item.med.id}:${today}:${item.time}`)
                  }
                }
                toast.success(nextOn ? tr('Medicine alarms enabled & saved') : tr('Medicine alarms paused'))
              }}
              className={cn('relative h-7 w-12 cursor-pointer rounded-full transition', medicineAlarmEnabled ? 'bg-primary' : 'bg-muted')}
            >
              <span className={cn('absolute top-1 size-5 rounded-full bg-card shadow transition-all', medicineAlarmEnabled ? 'left-6' : 'left-1')} />
            </button>
          </div>
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            {medicineAlarmEnabled ? <Bell className="size-4 text-primary" /> : <BellOff className="size-4" />}
            {medicineAlarmEnabled ? `${missed.length} ${tr('missed this week')}` : tr('Paused — no alarm sounds')}
          </p>
          <div className="flex items-center gap-2">
            <select
              aria-label={tr('Medicine alarm sound')}
              value={medicineSound}
              onChange={(e) => {
                const s = e.target.value as AlarmSoundId
                unlockAlarmAudio()
                void updateProfile({ reminderSettings: { medicineSound: s } })
                playAlarmSound(s, {
                  repeatCount: 1,
                  speak: speakAlerts,
                  voiceText: tr('Medicine reminder: please take your scheduled dose.'),
                  speechLang: getLangMeta(lang).speechLang,
                })
              }}
              className="h-9 min-w-0 flex-1 rounded-xl border border-input bg-card px-2.5 text-xs text-foreground"
            >
              {ALARM_SOUNDS.map((s) => (
                <option key={s.id} value={s.id}>
                  {tr(s.label)}
                </option>
              ))}
            </select>
            <Btn
              type="button"
              size="sm"
              variant="outline"
              onClick={async () => {
                unlockAlarmAudio()
                await ensureNotificationPermission()
                dispatchHealixAlarmTest({
                  kind: 'medicine',
                  title: tr('Time to take medicine'),
                  body: tr('Medicine reminder: please take your scheduled dose.'),
                  sound: medicineSound,
                  speak: speakAlerts,
                  speechLang: getLangMeta(lang).speechLang,
                })
              }}
            >
              <Volume2 className="size-3.5" /> {tr('Test')}
            </Btn>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={speakAlerts}
                onChange={(e) => void updateProfile({ reminderSettings: { speakAlerts: e.target.checked } })}
                className="size-3.5 accent-[var(--primary)]"
              />
              <span>{tr('Speak medicine name aloud')}</span>
            </label>
            {notifPerm === 'default' && (
              <Btn variant="secondary" size="sm" onClick={enableBrowserNotifications}>
                {tr('Enable browser alerts')}
              </Btn>
            )}
          </div>
        </CollapsibleCard>
      </div>

      <Tabs
        tabs={[
          { id: 'schedule', label: t('med.tabSchedule') },
          { id: 'history', label: t('med.tabHistory') },
          { id: 'cabinet', label: t('med.tabCabinet') },
        ]}
        value={tab}
        onChange={setTab}
        className="self-start"
      />

      {tab === 'schedule' && (
        <div className="flex flex-col gap-4">
          {doses.length === 0 ? (
            <Card>
              <p className="py-4 text-sm text-muted-foreground">{t('dash.noMeds')}</p>
            </Card>
          ) : (
            <>
              <Card className="p-0 md:p-0">
                <div className="flex items-center justify-between border-b border-border px-5 py-3 md:px-6">
                  <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                    {t('med.upcomingDue')} ({doses.filter((d) => d.status === 'upcoming' || d.status === 'due' || d.status === 'snoozed').length})
                  </p>
                  <span className="text-xs text-muted-foreground">{today}</span>
                </div>
                {doses.filter((d) => d.status === 'upcoming' || d.status === 'due' || d.status === 'snoozed').length === 0 ? (
                  <p className="px-5 py-5 text-sm text-muted-foreground md:px-6">
                    No remaining upcoming reminders for today.
                  </p>
                ) : (
                  <ol className="relative flex flex-col">
                    {doses
                      .filter((d) => d.status === 'upcoming' || d.status === 'due' || d.status === 'snoozed')
                      .map((d) => (
                        <li key={`${d.med.id}-${d.time}`} className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-4 last:border-0 md:px-6">
                          <span className="w-20 shrink-0 font-serif text-xl text-primary">{formatTime(d.time)}</span>
                          <div className="flex min-w-0 flex-1 flex-col">
                            <span className="font-medium text-foreground">
                              {d.med.name} <span className="text-sm font-normal text-muted-foreground">· {d.med.dosage}</span>
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {tr('Course')}: {tr('From')} {d.med.startDate} {d.med.endDate ? `→ ${tr('To')} ${d.med.endDate}` : `(${tr('Ongoing')})`}
                              {d.med.instructions ? ` · ${d.med.instructions}` : ''}
                            </span>
                          </div>
                          <span
                            className={cn(
                              'rounded-full px-2.5 py-0.5 text-xs font-medium',
                              {
                                taken: 'bg-secondary text-primary',
                                missed: 'bg-destructive/10 text-destructive',
                                snoozed: 'bg-muted text-foreground',
                                due: 'bg-accent/30 text-accent-foreground',
                                upcoming: 'bg-muted text-muted-foreground',
                              }[d.status],
                            )}
                          >
                            {{ taken: 'Taken', missed: 'Missed', snoozed: 'Snoozed 30m', due: 'Overdue', upcoming: 'Upcoming' }[d.status]}
                          </span>
                          <div className="flex gap-1.5">
                            <Btn
                              size="sm"
                              variant="outline"
                              onClick={async () => {
                                await setDose(d.med.id, d.time, 'taken')
                                toast.success(`${d.med.name} · +5 pts`)
                              }}
                              aria-label={`Mark ${d.med.name} taken`}
                            >
                              <Check />
                            </Btn>
                            <Btn
                              size="sm"
                              variant={d.status === 'snoozed' ? 'secondary' : 'outline'}
                              aria-pressed={d.status === 'snoozed'}
                              onClick={async () => {
                                await setDose(d.med.id, d.time, d.status === 'snoozed' ? null : 'snoozed')
                                if (d.status !== 'snoozed') toast(`${d.med.name} snoozed 30 min`)
                              }}
                              aria-label={`Snooze ${d.med.name}`}
                              title="Snooze 30 minutes"
                            >
                              <Clock />
                            </Btn>
                            <Btn
                              size="sm"
                              variant="outline"
                              onClick={() => setDose(d.med.id, d.time, 'missed')}
                              aria-label={`Mark ${d.med.name} missed`}
                            >
                              <X />
                            </Btn>
                          </div>
                        </li>
                      ))}
                  </ol>
                )}
              </Card>

              <Card className="p-0 md:p-0">
                <div className="flex items-center justify-between border-b border-border px-5 py-3 md:px-6">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t('med.completedToday')} ({doses.filter((d) => d.status === 'taken' || d.status === 'missed').length})
                  </p>
                </div>
                {doses.filter((d) => d.status === 'taken' || d.status === 'missed').length === 0 ? (
                  <p className="px-5 py-5 text-sm text-muted-foreground md:px-6">No doses logged as taken or missed yet today.</p>
                ) : (
                  <ol className="relative flex flex-col">
                    {doses
                      .filter((d) => d.status === 'taken' || d.status === 'missed')
                      .map((d) => (
                        <li key={`${d.med.id}-${d.time}-done`} className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-4 last:border-0 md:px-6">
                          <span className="w-20 shrink-0 font-serif text-xl text-primary">{formatTime(d.time)}</span>
                          <div className="flex min-w-0 flex-1 flex-col">
                            <span className="font-medium text-foreground">
                              {d.med.name} <span className="text-sm font-normal text-muted-foreground">· {d.med.dosage}</span>
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {tr('Course')}: {tr('From')} {d.med.startDate} {d.med.endDate ? `→ ${tr('To')} ${d.med.endDate}` : `(${tr('Ongoing')})`}
                              {d.med.instructions ? ` · ${d.med.instructions}` : ''}
                            </span>
                          </div>
                          <span
                            className={cn(
                              'rounded-full px-2.5 py-0.5 text-xs font-medium',
                              d.status === 'taken' ? 'bg-secondary text-primary' : 'bg-destructive/10 text-destructive',
                            )}
                          >
                            {d.status === 'taken' ? 'Taken' : 'Missed'}
                          </span>
                          <Btn size="sm" variant="ghost" onClick={() => setDose(d.med.id, d.time, null)}>
                            Undo
                          </Btn>
                        </li>
                      ))}
                  </ol>
                )}
              </Card>
            </>
          )}
        </div>
      )}

      {tab === 'history' && (
        <Card className="flex flex-col gap-5 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <caption className="sr-only">Medicine history for the last 7 days</caption>
            <thead>
              <tr className="text-left text-muted-foreground">
                <th scope="col" className="pb-3 font-medium">Medicine</th>
                {historyDays.slice().reverse().map((d) => {
                  const [y, m, dd] = d.split('-').map(Number)
                  return <th key={d} scope="col" className="pb-3 text-center font-medium">{new Date(y, m - 1, dd).toLocaleDateString('en-IN', { weekday: 'short' })}</th>
                })}
              </tr>
            </thead>
            <tbody>
              {data.medicines.flatMap((med) =>
                med.times.map((time) => (
                  <tr key={`${med.id}-${time}`} className="border-t border-border">
                    <th scope="row" className="py-3 text-left font-normal">
                      <span className="font-medium text-foreground">{med.name}</span> <span className="text-muted-foreground">{formatTime(time)}</span>
                    </th>
                    {historyDays.slice().reverse().map((d) => {
                      const st = med.startDate > d ? null : (data.doseLogs[`${med.id}|${d}|${time}`] ?? 'missed')
                      return (
                        <td key={d} className="py-3 text-center">
                          {st === null ? <span className="text-muted-foreground">–</span> : (
                            <button type="button" onClick={() => setDose(med.id, time, st === 'taken' ? 'missed' : 'taken', d)} className={cn('mx-auto flex size-8 cursor-pointer items-center justify-center rounded-full', st === 'taken' ? 'bg-primary text-primary-foreground' : 'bg-destructive/10 text-destructive')} aria-label={`${med.name} ${d}: ${st}. Toggle`}>
                              {st === 'taken' ? <Check className="size-3.5" /> : <X className="size-3.5" />}
                            </button>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                )),
              )}
            </tbody>
          </table>
          {missed.length > 0 && (
            <p className="rounded-2xl bg-accent/15 p-4 text-sm leading-relaxed text-foreground">
              {missed.length} dose{missed.length > 1 ? 's were' : ' was'} not logged this week. Tap a cell to correct it. If you often miss a particular time, ask your doctor whether it can move.
            </p>
          )}
        </Card>
      )}

      {tab === 'cabinet' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="flex flex-col gap-4">
            <h2 className="font-serif text-2xl text-primary">Your medicines</h2>
            {data.medicines.length === 0 && <p className="text-sm text-muted-foreground">No medicines added yet.</p>}
            <ul className="flex flex-col divide-y divide-border">
              {data.medicines.map((m) => (
                <li key={m.id} className="flex items-start gap-3 py-3">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                      <span>{m.name}</span>
                      {m.remindersEnabled === false && (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {tr('Paused')}
                        </span>
                      )}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {m.dosage} · {m.frequency || 'Daily'} · {m.times.map(formatTime).join(', ')}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {tr('Course')}: {tr('From')} {m.startDate}{m.endDate ? ` → ${tr('To')} ${m.endDate}` : ` (${tr('Ongoing')})`}
                      {typeof m.remainingDoses === 'number' && (
                        <span
                          className={cn(
                            'ml-2 inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold',
                            m.remainingDoses <= 5
                              ? 'bg-destructive/15 text-destructive'
                              : 'bg-secondary text-primary',
                          )}
                        >
                          {m.remainingDoses === 0
                            ? tr('Out of stock')
                            : m.remainingDoses <= 5
                              ? tr('Low stock')
                              : tr('In stock')}{' '}
                          · {m.remainingDoses} {tr('left')}
                        </span>
                      )}
                      {m.refillDate ? ` · Refill ${m.refillDate}` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {typeof m.remainingDoses === 'number' && (
                      <Btn
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          await updateMedicine(m.id, { remainingDoses: (m.remainingDoses || 0) + 10 })
                          toast.success(`${m.name}: +10 doses restocked`)
                        }}
                      >
                        +10
                      </Btn>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        const nextEnabled = m.remindersEnabled === false
                        const ok = await updateMedicine(m.id, { remindersEnabled: nextEnabled })
                        if (ok) toast.success(`${m.name}: ${nextEnabled ? tr('Reminders resumed') : tr('Reminders paused')}`)
                      }}
                      className={cn(
                        'flex size-8 cursor-pointer items-center justify-center rounded-full hover:bg-muted',
                        m.remindersEnabled === false ? 'text-muted-foreground hover:text-primary' : 'text-primary',
                      )}
                      aria-label={m.remindersEnabled === false ? `Resume reminders for ${m.name}` : `Pause reminders for ${m.name}`}
                      title={m.remindersEnabled === false ? tr('Resume reminders') : tr('Pause reminders')}
                    >
                      {m.remindersEnabled === false ? <BellOff className="size-4" /> : <Bell className="size-4" />}
                    </button>
                    <button type="button" onClick={() => openEdit(m)} className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-primary" aria-label={`Edit ${m.name}`}>
                      <Pencil className="size-4" />
                    </button>
                    <button type="button" onClick={async () => { await removeMedicine(m.id); toast(`${m.name} removed`) }} className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-destructive" aria-label={`Remove ${m.name}`}>
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-col gap-2 rounded-2xl border border-border bg-secondary/35 p-3.5 text-xs">
              <p className="font-semibold text-primary">{tr('Caregiver Restock Contact Setup')}</p>
              <p className="text-muted-foreground">
                {tr('Save a caregiver’s name & phone here so you and your caregiver receive restock reminders when any medicine finishes or runs low.')}
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  value={caregiverName}
                  onChange={(e) => setCaregiverName(e.target.value)}
                  placeholder={tr('Caregiver name')}
                  className={cn(inputClass, 'h-9 w-full text-xs sm:min-w-[140px] sm:flex-1')}
                />
                <input
                  type="tel"
                  value={caregiverPhone}
                  onChange={(e) => setCaregiverPhone(e.target.value)}
                  placeholder={tr('Caregiver mobile number')}
                  className={cn(inputClass, 'h-9 w-full text-xs sm:min-w-[160px] sm:flex-1')}
                />
                <Btn
                  type="button"
                  size="sm"
                  onClick={async () => {
                    const ok = await updateProfile({
                      reminderSettings: { caregiverName: caregiverName.trim(), caregiverPhone: caregiverPhone.trim() },
                    })
                    if (ok) toast.success(tr('Caregiver contact saved for restock alerts'))
                  }}
                >
                  {tr('Save')}
                </Btn>
              </div>
            </div>
          </Card>
          <Card className="flex flex-col gap-4">
            <h2 className="font-serif text-2xl text-primary">Prescriptions & reports</h2>
            <input ref={fileRef} type="file" accept=".pdf,.png,.jpg,.jpeg" className="sr-only" onChange={onUpload} tabIndex={-1} aria-label="Upload prescription" />
            <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-border p-8 text-center transition hover:border-primary/40 hover:bg-secondary/30 disabled:opacity-50">
              <Upload className="size-6 text-primary" />
              <span className="text-sm font-medium text-foreground">{uploading ? 'Uploading…' : 'Upload a prescription'}</span>
              <span className="text-xs text-muted-foreground">PDF, PNG or JPG · up to 10 MB · private storage</span>
            </button>
            <ul className="flex flex-col gap-2">
              {data.prescriptions.map((p) => {
                const statusBadge =
                  p.scanStatus === 'verified'
                    ? { label: 'Verified', cls: 'bg-secondary text-primary' }
                    : p.scanStatus === 'pending_review'
                      ? { label: 'Needs review', cls: 'bg-amber-500/15 text-amber-800 dark:text-amber-200' }
                      : { label: 'Saved', cls: 'bg-muted text-muted-foreground' }
                const medCount = (p.extractedMedicines || []).length
                return (
                  <li key={p.id} className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-secondary/35 p-3 text-sm">
                    <div className="flex items-start gap-2.5">
                      <FileText className="mt-0.5 size-4 shrink-0 text-primary" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-medium text-foreground">{p.name}</span>
                          <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', statusBadge.cls)}>
                            {tr(statusBadge.label)}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                          <span>{tr('Scanned')}: {p.date}</span>
                          {p.prescriptionDate && <span>{tr('Rx date')}: {p.prescriptionDate}</span>}
                          {p.doctorName && <span>{p.doctorName}</span>}
                          {medCount > 0 && <span>{medCount} {tr('medicine(s)')}</span>}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void openHistoryDetail(p)}
                          className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-card hover:text-primary"
                          aria-label={`View ${p.name}`}
                          title={tr('View prescription & extracted medicines')}
                        >
                          <Eye className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void downloadApiFile(`/api/medicines/prescriptions/${p.id}/download`, p.name || 'prescription').catch((err) =>
                              toast.error(err instanceof ApiError ? err.message : 'Unable to download document.'),
                            )
                          }}
                          className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-card hover:text-primary"
                          aria-label={`Download ${p.name}`}
                          title={tr('Download original')}
                        >
                          <Download className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => { await deletePrescription(p.id); toast('Document removed') }}
                          className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-card hover:text-destructive"
                          aria-label={`Delete ${p.name}`}
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          </Card>

          <CollapsibleCard
            title={tr('Interaction & Duplicate Check')}
            subtitle={tr('Check active medicines for interactions & duplicate ingredients')}
            icon={<ShieldAlert className="size-5 shrink-0 text-primary" />}
            mobileCollapsed
          >
            <div className="flex flex-wrap gap-2">
              <input
                value={interactionCandidate}
                onChange={(e) => setInteractionCandidate(e.target.value)}
                placeholder={tr('Optional: new medicine to check (e.g. Ibuprofen)')}
                className={cn(inputClass, 'w-full sm:min-w-[200px] sm:flex-1')}
              />
              <Btn type="button" size="sm" disabled={interactionBusy} onClick={runInteractionCheck}>
                {interactionBusy && <Loader2 className="size-3.5 animate-spin" />}
                {tr('Check interactions')}
              </Btn>
            </div>
            {interactionResult && (
              <div className="flex flex-col gap-2.5 rounded-2xl bg-secondary/40 p-4 text-xs">
                <p className="font-medium text-foreground">{interactionResult.summary}</p>
                {interactionResult.warnings.map((w, idx) => (
                  <div
                    key={idx}
                    className={cn(
                      'rounded-xl border px-3 py-2',
                      w.severity === 'high'
                        ? 'border-destructive/40 bg-destructive/10 text-destructive'
                        : w.severity === 'moderate'
                          ? 'border-amber-500/40 bg-amber-500/10 text-foreground'
                          : 'border-border bg-card text-foreground',
                    )}
                  >
                    <p className="font-semibold">{w.title}</p>
                    <p className="mt-0.5 text-muted-foreground">{w.detail}</p>
                  </div>
                ))}
              </div>
            )}
          </CollapsibleCard>

          <CollapsibleCard
            title={tr('Side-Effect Journal')}
            subtitle={tr('Log any side effects into your Profile Health History')}
            mobileCollapsed
          >
            <form onSubmit={logSideEffect} className="flex flex-col gap-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  list="med-names-list"
                  value={seForm.medicineName}
                  onChange={(e) => setSeForm((f) => ({ ...f, medicineName: e.target.value }))}
                  placeholder={tr('Medicine name')}
                  className={inputClass}
                />
                <datalist id="med-names-list">
                  {data.medicines.map((m) => (
                    <option key={m.id} value={m.name} />
                  ))}
                </datalist>
                <select
                  value={seForm.severity}
                  onChange={(e) => setSeForm((f) => ({ ...f, severity: e.target.value as 'Mild' | 'Moderate' | 'Severe' }))}
                  className={inputClass}
                >
                  {(['Mild', 'Moderate', 'Severe'] as const).map((sev) => (
                    <option key={sev} value={sev}>{tr(sev)}</option>
                  ))}
                </select>
              </div>
              <input
                value={seForm.symptom}
                onChange={(e) => setSeForm((f) => ({ ...f, symptom: e.target.value }))}
                placeholder={tr('Side effect experienced (e.g. Nausea, dizziness, rash)')}
                className={inputClass}
              />
              <Btn type="submit" size="sm" disabled={seBusy} className="self-start">
                {seBusy && <Loader2 className="size-3.5 animate-spin" />}
                {tr('Log side effect')}
              </Btn>
            </form>
            {(() => {
              const entries = (data.healthReadings || []).filter((r) => r.label?.startsWith('Side Effect'))
              if (entries.length === 0) return null
              return (
                <ul className="flex flex-col gap-1.5 border-t border-border pt-3 text-xs">
                  {entries.slice(0, 5).map((e) => (
                    <li key={e.id} className="flex items-center justify-between gap-2 rounded-xl bg-secondary/40 px-3 py-2">
                      <span className="font-medium text-foreground">{e.label}: {e.value}</span>
                      <span className="text-muted-foreground">{new Date(e.measuredAt).toLocaleDateString('en-IN')}</span>
                    </li>
                  ))}
                </ul>
              )
            })()}
          </CollapsibleCard>
        </div>
      )}

      {/* Add / Edit Medicine Modal */}
      <Modal open={open} onClose={() => setOpen(false)} title={editingId ? tr('Edit medicine') : t('med.addBtn')} description={tr('Copy the details from your prescription or medicine strip.')}>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field label={t('med.nameLabel')} htmlFor="med-name" error={errors.name}>
            <input id="med-name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className={inputClass} placeholder="e.g. Metformin" autoFocus />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('med.dosageLabel')} htmlFor="med-dose" error={errors.dosage}>
              <input id="med-dose" value={form.dosage} onChange={(e) => setForm((f) => ({ ...f, dosage: e.target.value }))} className={inputClass} placeholder="500 mg · 1 tablet" />
            </Field>
            <Field label={t('med.frequencyLabel')} htmlFor="med-freq">
              <select id="med-freq" value={form.frequency} onChange={(e) => setForm((f) => ({ ...f, frequency: e.target.value }))} className={inputClass}>
                {['Daily', 'Twice daily', 'Before meals', 'After meals', 'Weekly', 'As needed'].map((fr) => (
                  <option key={fr} value={fr}>
                    {tr(fr)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">{tr('Meal timing')}:</span>
            {(['Before meals', 'After meals', 'With meals'] as const).map((mt) => {
              const active = form.instructions.toLowerCase().includes(mt.toLowerCase())
              return (
                <button
                  key={mt}
                  type="button"
                  onClick={() =>
                    setForm((f) => {
                      const cleaned = f.instructions
                        .replace(/\b(Before meals|After meals|With meals)\b\s*·?\s*/gi, '')
                        .trim()
                      return {
                        ...f,
                        instructions: active ? cleaned : cleaned ? `${mt} · ${cleaned}` : mt,
                      }
                    })
                  }
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-medium transition',
                    active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:border-primary/40',
                  )}
                >
                  {tr(mt)}
                </button>
              )
            })}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr('Dosage From (Start date)')} htmlFor="med-start">
              <input id="med-start" type="date" value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} className={inputClass} />
            </Field>
            <Field label={tr('Dosage To (End date)')} htmlFor="med-end" optional={t('onb.optional')} error={errors.endDate}>
              <input id="med-end" type="date" value={form.endDate} onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))} className={inputClass} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr('Refill reminder date')} htmlFor="med-refill" optional={t('onb.optional')}>
              <input id="med-refill" type="date" value={form.refillDate} onChange={(e) => setForm((f) => ({ ...f, refillDate: e.target.value }))} className={inputClass} />
            </Field>
            <Field label={tr('Doses remaining')} htmlFor="med-rem" optional={t('onb.optional')}>
              <input id="med-rem" type="number" min={0} max={500} value={form.remainingDoses} onChange={(e) => setForm((f) => ({ ...f, remainingDoses: e.target.value }))} placeholder="e.g. 30" className={inputClass} />
            </Field>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium text-foreground">{t('med.timesLabel')}</legend>
            <div className="mb-1 flex flex-wrap gap-1.5">
              {TIMING_SLOTS.map((slot) => {
                const active = form.times.includes(slot.time)
                return (
                  <button
                    key={slot.id}
                    type="button"
                    onClick={() =>
                      setForm((f) => {
                        const next = active
                          ? f.times.length > 1
                            ? f.times.filter((x) => x !== slot.time)
                            : f.times
                          : [...new Set([...f.times, slot.time])].slice(0, 4).sort()
                        return { ...f, times: next }
                      })
                    }
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-xs font-medium transition',
                      active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:border-primary/40',
                    )}
                  >
                    {tr(slot.label)} · {formatTime(slot.time)}
                  </button>
                )
              })}
            </div>
            {form.times.map((time, i) => (
              <div key={i} className="flex items-center gap-2">
                <input type="time" value={time} aria-label={`Dose ${i + 1} time`} onChange={(e) => setForm((f) => ({ ...f, times: f.times.map((x, j) => (j === i ? e.target.value : x)) }))} className={inputClass} />
                {form.times.length > 1 && (
                  <Btn variant="ghost" size="sm" onClick={() => setForm((f) => ({ ...f, times: f.times.filter((_, j) => j !== i) }))} aria-label={`Remove dose ${i + 1}`}><X /></Btn>
                )}
              </div>
            ))}
            {errors.times && <p className="text-sm text-destructive">{errors.times}</p>}
            {form.times.length < 4 && (
              <Btn variant="outline" size="sm" className="self-start" onClick={() => setForm((f) => ({ ...f, times: [...f.times, '20:00'] }))}><Plus /> {tr('Add another time')}</Btn>
            )}
          </fieldset>
          <Field label={tr('Instructions')} htmlFor="med-ins" optional={t('onb.optional')}>
            <input id="med-ins" value={form.instructions} onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))} className={inputClass} placeholder={tr('After food')} />
          </Field>
          <div className="flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setOpen(false)}>{t('common.cancel')}</Btn>
            <Btn type="submit" disabled={saving}>{saving ? tr('Saving…') : t('common.save')}</Btn>
          </div>
        </form>
      </Modal>

      {/* AI Prescription Scanner & Mandatory Review Modal */}
      <Modal
        open={scanOpen}
        onClose={() => {
          setScanOpen(false)
          resetScannerModal()
        }}
        title={scanStep === 'upload' ? 'AI Prescription Scanner' : 'Review & Verify Prescription'}
        description={
          scanStep === 'upload'
            ? 'Capture a clear photo or upload a JPG, PNG, or PDF prescription for AI extraction.'
            : 'Check every extracted medicine, dosage, schedule, and date against your original prescription before activating reminders.'
        }
        wide
      >
        {scanStep === 'upload' ? (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => void handleScannerCameraPick()}
                className="flex cursor-pointer items-center gap-3 rounded-2xl border border-border bg-card p-4 text-left transition hover:border-primary/50 hover:bg-secondary/35"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Camera className="size-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-foreground">{tr('Take Photo')}</p>
                  <p className="text-xs text-muted-foreground">{tr('Use camera to photograph prescription')}</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => void handleScannerGalleryPick()}
                className="flex cursor-pointer items-center gap-3 rounded-2xl border border-border bg-card p-4 text-left transition hover:border-primary/50 hover:bg-secondary/35"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Upload className="size-5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-foreground">{tr('Gallery or PDF')}</p>
                  <p className="text-xs text-muted-foreground">{tr('JPG, JPEG, PNG or PDF · up to 10 MB')}</p>
                </div>
              </button>
            </div>

            {scanUploadError && (
              <div className="flex items-start gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>{scanUploadError}</span>
              </div>
            )}

            {scanFile ? (
              <div className="flex flex-col gap-3 rounded-2xl border border-border bg-secondary/25 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    {scanPreviewIsPdf ? (
                      <FileText className="size-4 shrink-0 text-primary" />
                    ) : (
                      <ImageIcon className="size-4 shrink-0 text-primary" />
                    )}
                    <span className="truncate text-sm font-medium text-foreground">{scanFile.name}</span>
                  </div>
                  {scanQuality && (
                    <span
                      className={cn(
                        'rounded-full px-2.5 py-0.5 text-[11px] font-medium',
                        scanQuality.status === 'good'
                          ? 'bg-secondary text-primary'
                          : 'bg-amber-500/15 text-amber-800 dark:text-amber-200',
                      )}
                    >
                      {scanQuality.message}
                    </span>
                  )}
                </div>

                {scanPreviewUrl && (
                  <div className="overflow-hidden rounded-xl border border-border bg-card">
                    {scanPreviewIsPdf ? (
                      <object
                        data={scanPreviewUrl}
                        type="application/pdf"
                        className="h-64 w-full"
                        aria-label="Prescription PDF preview"
                      >
                        <div className="flex flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
                          <FileText className="size-8 text-primary" />
                          <p>{scanFile.name}</p>
                        </div>
                      </object>
                    ) : (
                      <img
                        src={scanPreviewUrl}
                        alt="Uploaded prescription preview"
                        className="mx-auto max-h-72 w-full object-contain"
                      />
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
                    <Btn type="button" variant="outline" size="sm" onClick={() => void handleScannerCameraPick()}>
                      <RefreshCw className="size-3.5" /> {tr('Retake')}
                    </Btn>
                    <Btn type="button" variant="outline" size="sm" onClick={() => void handleScannerGalleryPick()}>
                      <Upload className="size-3.5" /> {tr('Replace file')}
                    </Btn>
                  </div>
                  <Btn type="button" disabled={scanning} onClick={() => void runAiScanOnSelectedFile()}>
                    {scanning ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                    {scanning ? tr('Reading prescription…') : tr('Scan with AI')}
                  </Btn>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-border bg-secondary/20 p-6 text-center text-xs text-muted-foreground">
                {tr('Capture or choose a prescription image/PDF to preview quality before AI reading.')}
              </div>
            )}

            <div className="flex justify-end">
              <Btn
                type="button"
                variant="ghost"
                onClick={() => {
                  setScanOpen(false)
                  resetScannerModal()
                }}
              >
                {t('common.cancel')}
              </Btn>
            </div>
          </div>
        ) : (
          <form onSubmit={confirmScannedMedicines} className="flex flex-col gap-4">
            {scanPreviewUrl && (
              <div className="rounded-2xl border border-border bg-secondary/20 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">{tr('Uploaded Prescription Preview')}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowReviewPreview((v) => !v)}
                      className="cursor-pointer text-xs font-medium text-primary hover:underline"
                    >
                      {showReviewPreview ? tr('Hide preview') : tr('Show preview')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScanStep('upload')
                        setScanReviewError('')
                      }}
                      className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-primary"
                    >
                      {tr('Retake / Replace')}
                    </button>
                  </div>
                </div>
                {showReviewPreview && (
                  <div className="mt-2 overflow-hidden rounded-xl border border-border bg-card">
                    {scanPreviewIsPdf ? (
                      <object data={scanPreviewUrl} type="application/pdf" className="h-44 w-full">
                        <p className="p-3 text-center text-xs text-muted-foreground">{scanFile?.name || 'PDF document'}</p>
                      </object>
                    ) : (
                      <img src={scanPreviewUrl} alt="Prescription preview" className="mx-auto max-h-52 w-full object-contain" />
                    )}
                  </div>
                )}
              </div>
            )}

            {scanWarnings.length > 0 && (
              <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-foreground">
                <p className="font-semibold">{tr('Please check carefully')}:</p>
                <ul className="mt-1 list-disc pl-4">
                  {scanWarnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid gap-3 rounded-2xl border border-border bg-card p-3.5 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
                  <Stethoscope className="size-3.5" /> {tr('Doctor name (optional)')}
                </span>
                <input
                  value={scanDoctorName}
                  onChange={(e) => setScanDoctorName(e.target.value)}
                  placeholder="Dr. ..."
                  className={inputClass}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
                  <Calendar className="size-3.5" /> {tr('Prescription date (optional)')}
                </span>
                <input
                  value={scanPrescriptionDate}
                  onChange={(e) => setScanPrescriptionDate(e.target.value)}
                  placeholder="YYYY-MM-DD"
                  className={inputClass}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs sm:col-span-2">
                <span className="font-medium text-muted-foreground">{tr('Special instructions (optional)')}</span>
                <input
                  value={scanSpecialInstructions}
                  onChange={(e) => setScanSpecialInstructions(e.target.value)}
                  placeholder="Dietary notes, follow-up date, or lab instructions printed on prescription"
                  className={inputClass}
                />
              </label>
            </div>

            {scanCandidates.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border p-6 text-center">
                <p className="text-sm text-muted-foreground">
                  {tr('No medicines could be clearly read from this file. Add them manually while looking at the preview, or retake a clearer photo.')}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Btn type="button" size="sm" variant="outline" onClick={addBlankCandidateRow}>
                    <Plus className="size-3.5" /> {tr('Add medicine manually')}
                  </Btn>
                  <Btn type="button" size="sm" variant="ghost" onClick={() => setScanStep('upload')}>
                    <RefreshCw className="size-3.5" /> {tr('Retake / Replace')}
                  </Btn>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {scanCandidates.map((c, idx) => {
                  const isUncertainField = (key: string) =>
                    c.uncertainFields.includes(key) ||
                    (key === 'strength' && !c.strength.trim()) ||
                    (key === 'dosage' && !c.dosage.trim()) ||
                    (key === 'timing' && c.times.length === 0)

                  return (
                    <div
                      key={idx}
                      className={cn(
                        'flex flex-col gap-3 rounded-2xl border bg-card p-4',
                        c.confidence === 'uncertain' && !c.verifiedByUser
                          ? 'border-amber-500/60 bg-amber-500/5'
                          : 'border-border',
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
                          <input
                            type="checkbox"
                            checked={c.include}
                            onChange={(e) =>
                              setScanCandidates((list) =>
                                list.map((x, i) => (i === idx ? { ...x, include: e.target.checked } : x)),
                              )
                            }
                            className="size-4 accent-[var(--primary)]"
                          />
                          {tr('Include medicine')}
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              'rounded-full px-2.5 py-0.5 text-[11px] font-medium',
                              c.confidence === 'high' || c.verifiedByUser
                                ? 'bg-secondary text-primary'
                                : 'bg-amber-500/20 text-amber-800 dark:text-amber-200',
                            )}
                          >
                            {c.confidence === 'high'
                              ? 'Readable'
                              : c.verifiedByUser
                                ? 'Edited / Verified'
                                : `Uncertain${c.uncertainFields.length ? ` (${c.uncertainFields.join(', ')})` : ''} — verify`}
                          </span>
                          <label className="flex cursor-pointer items-center gap-1.5 rounded-full border border-border px-2.5 py-0.5 text-[11px] font-medium text-foreground">
                            <input
                              type="checkbox"
                              checked={c.remindersEnabled}
                              onChange={(e) =>
                                setScanCandidates((list) =>
                                  list.map((x, i) => (i === idx ? { ...x, remindersEnabled: e.target.checked } : x)),
                                )
                              }
                              className="size-3.5 accent-[var(--primary)]"
                            />
                            {tr('Reminders')}
                          </label>
                        </div>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="font-medium text-muted-foreground">{tr('Medicine name')}</span>
                          <input
                            value={c.name}
                            onChange={(e) =>
                              setScanCandidates((list) =>
                                list.map((x, i) => (i === idx ? { ...x, name: e.target.value, verifiedByUser: true } : x)),
                              )
                            }
                            placeholder="Medicine name"
                            className={cn(inputClass, isUncertainField('name') && 'border-amber-500')}
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="font-medium text-muted-foreground">{tr('Strength')}</span>
                          <input
                            value={c.strength}
                            onChange={(e) =>
                              setScanCandidates((list) =>
                                list.map((x, i) => (i === idx ? { ...x, strength: e.target.value, verifiedByUser: true } : x)),
                              )
                            }
                            placeholder="e.g. 500 mg"
                            className={cn(inputClass, isUncertainField('strength') && 'border-amber-500')}
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="font-medium text-muted-foreground">{tr('Dosage')}</span>
                          <input
                            value={c.dosage}
                            onChange={(e) =>
                              setScanCandidates((list) =>
                                list.map((x, i) => (i === idx ? { ...x, dosage: e.target.value, verifiedByUser: true } : x)),
                              )
                            }
                            placeholder="e.g. 1 tablet"
                            className={cn(inputClass, isUncertainField('dosage') && 'border-amber-500')}
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="font-medium text-muted-foreground">{tr('Frequency')}</span>
                          <select
                            value={c.frequency}
                            onChange={(e) =>
                              setScanCandidates((list) =>
                                list.map((x, i) => (i === idx ? { ...x, frequency: e.target.value, verifiedByUser: true } : x)),
                              )
                            }
                            className={inputClass}
                          >
                            {['Daily', 'Twice daily', 'Three times daily', 'Bedtime', 'Weekly', 'As needed'].map((fr) => (
                              <option key={fr} value={fr}>
                                {fr}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <span className={cn('text-xs font-medium', isUncertainField('timing') ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground')}>
                          {tr('Schedule timing (Morning / Afternoon / Evening / Bedtime)')}
                          {isUncertainField('timing') ? ` — ${tr('select at least one')}` : ''}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {TIMING_SLOTS.map((slot) => {
                            const active = c.timingSlots.includes(slot.id) || c.times.includes(slot.time)
                            return (
                              <button
                                key={slot.id}
                                type="button"
                                onClick={() =>
                                  setScanCandidates((list) =>
                                    list.map((x, i) => {
                                      if (i !== idx) return x
                                      const nextSlots = active
                                        ? x.timingSlots.filter((s) => s !== slot.id)
                                        : [...new Set([...x.timingSlots, slot.id])]
                                      const nextTimes = active
                                        ? x.times.filter((tm) => tm !== slot.time)
                                        : [...new Set([...x.times, slot.time])].sort()
                                      return { ...x, timingSlots: nextSlots, times: nextTimes, verifiedByUser: true }
                                    }),
                                  )
                                }
                                className={cn(
                                  'rounded-full border px-2.5 py-1 text-xs font-medium transition',
                                  active
                                    ? 'border-primary bg-primary text-primary-foreground'
                                    : 'border-border bg-card text-foreground hover:border-primary/40',
                                )}
                              >
                                {tr(slot.label)} ({formatTime(slot.time)})
                              </button>
                            )
                          })}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          {c.times.map((tm, ti) => (
                            <div key={ti} className="flex items-center gap-1">
                              <input
                                type="time"
                                value={tm}
                                onChange={(e) =>
                                  setScanCandidates((list) =>
                                    list.map((x, i) =>
                                      i === idx
                                        ? {
                                            ...x,
                                            times: x.times.map((old, j) => (j === ti ? e.target.value : old)),
                                            verifiedByUser: true,
                                          }
                                        : x,
                                    ),
                                  )
                                }
                                className={cn(inputClass, 'h-8 w-auto px-2 text-xs')}
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setScanCandidates((list) =>
                                    list.map((x, i) =>
                                      i === idx ? { ...x, times: x.times.filter((_, j) => j !== ti), verifiedByUser: true } : x,
                                    ),
                                  )
                                }
                                className="text-muted-foreground hover:text-destructive"
                                aria-label="Remove time"
                              >
                                <X className="size-3.5" />
                              </button>
                            </div>
                          ))}
                          {c.times.length < 6 && (
                            <Btn
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setScanCandidates((list) =>
                                  list.map((x, i) =>
                                    i === idx ? { ...x, times: [...x.times, '09:00'], verifiedByUser: true } : x,
                                  ),
                                )
                              }
                            >
                              <Plus className="size-3" /> {tr('Custom time')}
                            </Btn>
                          )}
                        </div>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-3">
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="font-medium text-muted-foreground">{tr('Duration (days)')}</span>
                          <input
                            type="number"
                            min={1}
                            max={365}
                            value={c.durationDays}
                            onChange={(e) => {
                              const dVal = e.target.value
                              setScanCandidates((list) =>
                                list.map((x, i) =>
                                  i === idx
                                    ? {
                                        ...x,
                                        durationDays: dVal,
                                        endDate: addDurationDays(x.startDate, dVal),
                                        verifiedByUser: true,
                                      }
                                    : x,
                                ),
                              )
                            }}
                            placeholder="e.g. 5"
                            className={cn(inputClass, isUncertainField('duration') && 'border-amber-500')}
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="font-medium text-muted-foreground">{tr('Start date')}</span>
                          <input
                            type="date"
                            value={c.startDate}
                            onChange={(e) => {
                              const sVal = e.target.value
                              setScanCandidates((list) =>
                                list.map((x, i) =>
                                  i === idx
                                    ? {
                                        ...x,
                                        startDate: sVal,
                                        endDate: x.durationDays ? addDurationDays(sVal, x.durationDays) : x.endDate,
                                        verifiedByUser: true,
                                      }
                                    : x,
                                ),
                              )
                            }}
                            className={inputClass}
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          <span className="font-medium text-muted-foreground">{tr('End date')}</span>
                          <input
                            type="date"
                            value={c.endDate}
                            onChange={(e) =>
                              setScanCandidates((list) =>
                                list.map((x, i) => (i === idx ? { ...x, endDate: e.target.value, verifiedByUser: true } : x)),
                              )
                            }
                            className={inputClass}
                          />
                        </label>
                      </div>

                      <input
                        value={c.instructions}
                        onChange={(e) =>
                          setScanCandidates((list) =>
                            list.map((x, i) => (i === idx ? { ...x, instructions: e.target.value, verifiedByUser: true } : x)),
                          )
                        }
                        placeholder="Instructions (e.g. After food, take with warm water)"
                        className={inputClass}
                      />
                    </div>
                  )
                })}

                <Btn type="button" size="sm" variant="outline" className="self-start" onClick={addBlankCandidateRow}>
                  <Plus className="size-3.5" /> {tr('Add another medicine from prescription')}
                </Btn>
              </div>
            )}

            <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-primary/30 bg-secondary/35 p-3 text-xs text-foreground">
              <input
                type="checkbox"
                checked={patientConfirmed}
                onChange={(e) => {
                  setPatientConfirmed(e.target.checked)
                  setScanReviewError('')
                }}
                className="mt-0.5 size-4 accent-[var(--primary)]"
              />
              <span>
                {tr('I have verified every medicine name, strength, dosage, schedule timing, and duration against my physical prescription before activating reminders.')}
              </span>
            </label>

            {scanReviewError && (
              <p className="rounded-xl bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                {scanReviewError}
              </p>
            )}

            <div className="flex flex-wrap justify-between gap-2">
              <Btn
                type="button"
                variant="ghost"
                onClick={() => {
                  setScanOpen(false)
                  resetScannerModal()
                }}
              >
                {t('common.cancel')}
              </Btn>
              {scanCandidates.length > 0 && (
                <Btn type="submit" disabled={savingScan || !patientConfirmed}>
                  {savingScan ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                  {savingScan ? tr('Saving…') : tr('Confirm & Activate Reminders')}
                </Btn>
              )}
            </div>
          </form>
        )}
      </Modal>

      {/* Prescription History Detail Modal */}
      <Modal
        open={Boolean(viewPrescription)}
        onClose={() => {
          setViewPrescription(null)
          if (historyPreviewUrl && historyPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(historyPreviewUrl)
          setHistoryPreviewUrl('')
        }}
        title={viewPrescription?.name || 'Prescription details'}
        description={
          viewPrescription
            ? `Scanned ${viewPrescription.date}${viewPrescription.doctorName ? ` · ${viewPrescription.doctorName}` : ''}`
            : ''
        }
        wide
      >
        {viewPrescription && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-3 rounded-2xl border border-border bg-secondary/30 p-3 text-xs">
              <span><strong>{tr('Scan date')}:</strong> {viewPrescription.date}</span>
              {viewPrescription.prescriptionDate && (
                <span><strong>{tr('Prescription date')}:</strong> {viewPrescription.prescriptionDate}</span>
              )}
              {viewPrescription.doctorName && (
                <span><strong>{tr('Doctor')}:</strong> {viewPrescription.doctorName}</span>
              )}
              <span>
                <strong>{tr('Status')}:</strong>{' '}
                {viewPrescription.scanStatus === 'verified'
                  ? tr('Verified by patient')
                  : viewPrescription.scanStatus === 'pending_review'
                    ? tr('Pending verification')
                    : tr('Saved file')}
              </span>
            </div>

            {viewPrescription.specialInstructions && (
              <p className="rounded-xl border border-border bg-card p-3 text-xs text-foreground">
                <strong>{tr('Special instructions')}:</strong> {viewPrescription.specialInstructions}
              </p>
            )}

            <div className="overflow-hidden rounded-2xl border border-border bg-card">
              {historyPreviewLoading ? (
                <div className="flex h-48 items-center justify-center text-xs text-muted-foreground">
                  <Loader2 className="mr-2 size-4 animate-spin" /> {tr('Loading original prescription…')}
                </div>
              ) : historyPreviewUrl ? (
                historyPreviewMime === 'application/pdf' || viewPrescription.name.toLowerCase().endsWith('.pdf') ? (
                  <object data={historyPreviewUrl} type="application/pdf" className="h-64 w-full">
                    <div className="p-6 text-center text-xs text-muted-foreground">{viewPrescription.name}</div>
                  </object>
                ) : (
                  <img src={historyPreviewUrl} alt={viewPrescription.name} className="mx-auto max-h-72 w-full object-contain" />
                )
              ) : (
                <div className="p-6 text-center text-xs text-muted-foreground">
                  {tr('Inline preview unavailable. Use Download Original below.')}
                </div>
              )}
            </div>

            {(viewPrescription.extractedMedicines || []).length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {tr('Extracted Medicines')}
                </p>
                <ul className="flex flex-col gap-2">
                  {(viewPrescription.extractedMedicines || []).map((em, i) => (
                    <li key={i} className="rounded-xl border border-border bg-card p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">
                          {em.name} {em.strength ? `(${em.strength})` : ''}
                        </span>
                        <span className="text-muted-foreground">
                          {em.dosage || 'Dosage not recorded'} · {em.frequency}
                        </span>
                      </div>
                      <p className="mt-1 text-muted-foreground">
                        {em.times?.length ? `Times: ${em.times.map(formatTime).join(', ')}` : 'No times set'}
                        {em.durationDays ? ` · ${em.durationDays} days` : ''}
                        {em.instructions ? ` · ${em.instructions}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap justify-between gap-2">
              <Btn
                type="button"
                variant="outline"
                onClick={() => {
                  void downloadApiFile(
                    `/api/medicines/prescriptions/${viewPrescription.id}/download`,
                    viewPrescription.name || 'prescription',
                  ).catch((err) => toast.error(err instanceof ApiError ? err.message : 'Unable to download document.'))
                }}
              >
                <Download className="size-4" /> {tr('Download Original')}
              </Btn>
              <div className="flex gap-2">
                <Btn type="button" variant="secondary" onClick={() => void openSavedPrescriptionInReview(viewPrescription)}>
                  <Sparkles className="size-4" /> {tr('Review / Create Reminders')}
                </Btn>
                <Btn type="button" variant="ghost" onClick={() => setViewPrescription(null)}>
                  {t('common.close') || 'Close'}
                </Btn>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
