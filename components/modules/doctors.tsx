'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Bell, Calendar, CheckCircle2, Clock, Crosshair, ExternalLink, Loader2, MapPin, MessageCircle, Navigation, Phone, Pill, Plus, Search, Star, Stethoscope, Trash2, Video, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Btn, Card, Chip, CollapsibleCard, Field, Modal, PageHeader, Tabs, inputClass } from '@/components/healix/ui'
import { ApiError, apiFetch } from '@/lib/api'
import type { Appointment, RecurringVisitReminder } from '@/lib/health'
import { formatTime } from '@/lib/medicines'
import { getCurrentPositionUnified } from '@/lib/native'
import { useApp } from '@/lib/store'
import { cn } from '@/lib/utils'
import { validateAppointmentDateTime, validatePersonName, validatePhoneNumber } from '@/lib/validation'

type NearbyDoctorPlace = {
  id: string
  name: string
  type: string
  primaryType?: string
  address: string
  lat: number
  lng: number
  distanceMeters?: number
  rating?: number
  userRatingCount?: number
  openNow?: boolean
  openingHoursText?: string
  phone?: string
  websiteUri?: string
  googleMapsUri?: string
}

const HEALTH_ISSUES = [
  { id: 'General Physician', label: 'General / Fever & Cold' },
  { id: 'Heart & Cardiology', label: 'Heart / Chest / BP' },
  { id: 'Skin & Dermatology', label: 'Skin / Rash / Acne' },
  { id: 'Bone & Orthopedics', label: 'Bone / Joint / Back' },
  { id: 'Digestive & Gastroenterology', label: 'Stomach / Acidity' },
  { id: 'ENT', label: 'Ear, Nose & Throat' },
  { id: 'Pediatrics', label: 'Child Health' },
  { id: 'Gynecology', label: 'Women’s Health' },
  { id: 'Ophthalmology', label: 'Eye Care' },
  { id: 'Dental', label: 'Dental Care' },
  { id: 'Neurology', label: 'Migraine / Nerves' },
  { id: 'Diabetes & Thyroid', label: 'Diabetes / Thyroid' },
]

function formatDistance(meters?: number): string {
  if (meters === undefined || meters === null) return ''
  return meters < 1000 ? `${meters} m away` : `${(meters / 1000).toFixed(1)} km away`
}

function formatWhatsAppTarget(phoneRaw: string): { waDigits: string; isLikelyLandline: boolean } {
  const digits = (phoneRaw || '').replace(/\D/g, '')
  if (!digits) return { waDigits: '', isLikelyLandline: false }
  const noZero = digits.replace(/^0+/, '')
  // Indian 10-digit mobile starts with 6-9
  if (/^[6-9]\d{9}$/.test(noZero)) {
    return { waDigits: `91${noZero}`, isLikelyLandline: false }
  }
  // Indian 12-digit with 91 + mobile 6-9
  if (/^91[6-9]\d{9}$/.test(noZero)) {
    return { waDigits: noZero, isLikelyLandline: false }
  }
  // International (>=11 digits) not starting with Indian landline prefix
  if (noZero.length >= 11 && !noZero.startsWith('91')) {
    return { waDigits: noZero, isLikelyLandline: false }
  }
  // Likely a landline (e.g. 022..., 0731..., +91 22...)
  return { waDigits: noZero.startsWith('91') ? noZero : `91${noZero}`, isLikelyLandline: true }
}

function buildDoctorWhatsAppUrl(phoneRaw: string, msg: string): string {
  const { waDigits, isLikelyLandline } = formatWhatsAppTarget(phoneRaw)
  const encoded = encodeURIComponent(msg)
  // If landline or empty, omit phone so WhatsApp lets the user pick the doctor/receptionist mobile contact without throwing invalid-phone errors
  if (!waDigits || isLikelyLandline) {
    return `https://api.whatsapp.com/send?text=${encoded}`
  }
  return `https://api.whatsapp.com/send?phone=${waDigits}&text=${encoded}`
}

export function Doctors() {
  const params = useSearchParams()
  const initialIssue = params.get('issue') || params.get('specialty') || params.get('q') || ''
  const initialCity = (params.get('city') || '').trim()
  const { t, tr, data, account, today, updateProfile, rescheduleAppointment, cancelAppointment, refreshMe } = useApp()

  const [tab, setTab] = useState<'browse' | 'appointments' | 'vaccinations'>('browse')
  const [visitBusy, setVisitBusy] = useState(false)
  const [visitForm, setVisitForm] = useState<{
    title: string
    category: RecurringVisitReminder['category']
    frequency: RecurringVisitReminder['frequency']
    startDate: string
    endDate: string
    time: string
    clinic: string
    notes: string
  }>({
    title: '',
    category: 'Vaccination',
    frequency: 'Weekly',
    startDate: today,
    endDate: '',
    time: '09:00',
    clinic: '',
    notes: '',
  })

  async function addRecurringVisit(e: React.FormEvent) {
    e.preventDefault()
    if (visitForm.title.trim().length < 2) {
      return toast.error(tr('Enter the vaccination, dialysis, or checkup title.'))
    }
    setVisitBusy(true)
    const current = data?.profile.reminderSettings?.recurringVisits || []
    const entry: RecurringVisitReminder = {
      id: `visit-${Date.now()}`,
      title: visitForm.title.trim(),
      category: visitForm.category,
      frequency: visitForm.frequency,
      startDate: visitForm.startDate || today,
      endDate: visitForm.endDate || undefined,
      time: visitForm.time || '09:00',
      clinic: visitForm.clinic.trim() || undefined,
      notes: visitForm.notes.trim() || undefined,
      enabled: true,
    }
    const ok = await updateProfile({
      reminderSettings: { recurringVisits: [entry, ...current] },
    })
    setVisitBusy(false)
    if (ok) {
      setVisitForm((f) => ({ ...f, title: '', clinic: '', notes: '' }))
      toast.success(tr('Vaccination / recurring checkup reminder saved'))
    }
  }

  async function toggleRecurringVisit(id: string) {
    const current = data?.profile.reminderSettings?.recurringVisits || []
    const next = current.map((v) => (v.id === id ? { ...v, enabled: !v.enabled } : v))
    await updateProfile({ reminderSettings: { recurringVisits: next } })
  }

  async function removeRecurringVisit(id: string) {
    const current = data?.profile.reminderSettings?.recurringVisits || []
    const next = current.filter((v) => v.id !== id)
    await updateProfile({ reminderSettings: { recurringVisits: next } })
    toast(tr('Reminder removed'))
  }

  // All-India GPS + manual location state
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null)
  const [locationLabel, setLocationLabel] = useState('')
  const [cityQuery, setCityQuery] = useState('')
  const [locating, setLocating] = useState(false)
  const [locationError, setLocationError] = useState('')

  // Health issue & Places API results state
  const [issueQuery, setIssueQuery] = useState(initialIssue || 'General Physician')
  const [matchedCategory, setMatchedCategory] = useState('')
  const [topRated, setTopRated] = useState<NearbyDoctorPlace[]>([])
  const [otherNearby, setOtherNearby] = useState<NearbyDoctorPlace[]>([])
  const [loading, setLoading] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [selectedPlace, setSelectedPlace] = useState<NearbyDoctorPlace | null>(null)
  const [bookPlace, setBookPlace] = useState<NearbyDoctorPlace | null>(null)
  const [bookingBusy, setBookingBusy] = useState(false)
  const [confirmedBooking, setConfirmedBooking] = useState<{
    referenceCode: string
    doctorName: string
    waUrl: string
    msg: string
    isLikelyLandline: boolean
  } | null>(null)
  const [apptForm, setApptForm] = useState({
    patientName: '',
    patientPhone: '',
    date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    time: '10:30',
    mode: 'In-clinic' as 'In-clinic' | 'Video',
    reason: '',
    receptionistPhone: '',
    attachSummary: true,
  })

  function openBookingModal(place: NearbyDoctorPlace) {
    setSelectedPlace(null)
    setConfirmedBooking(null)
    setBookPlace(place)
    setApptForm((f) => ({
      ...f,
      patientName: f.patientName || data?.profile.fullName || account?.name || '',
      patientPhone: f.patientPhone || data?.profile.phone || data?.profile.whatsapp?.phone || '',
      receptionistPhone: place.phone || '',
      reason: issueQuery ? `Consultation for ${issueQuery}` : f.reason,
    }))
  }

  function composeBookingMessage(place: NearbyDoctorPlace, refCode?: string) {
    const profileSnapshot = apptForm.attachSummary && data?.profile
      ? [
          data.profile.bloodGroup ? `Blood Group: ${data.profile.bloodGroup}` : '',
          data.profile.allergies ? `Allergies: ${data.profile.allergies}` : '',
          data.profile.conditions ? `Conditions: ${data.profile.conditions}` : '',
        ]
          .filter(Boolean)
          .join(' | ')
      : ''
    const patientEmail = account?.email || data?.profile.email || ''
    return [
      `Hello ${place.name} Reception Desk,`,
      `I would like to book an appointment:`,
      refCode ? `Reference: ${refCode}` : '',
      apptForm.patientName ? `Patient Name: ${apptForm.patientName}` : '',
      apptForm.patientPhone ? `Patient Mobile: ${apptForm.patientPhone}` : '',
      patientEmail ? `Patient Email: ${patientEmail}` : '',
      `Date & Time: ${apptForm.date} at ${formatTime(apptForm.time)} (${apptForm.mode})`,
      apptForm.reason ? `Reason / Questions: ${apptForm.reason}` : '',
      profileSnapshot ? `Health Summary: ${profileSnapshot}` : '',
    ]
      .filter(Boolean)
      .join('\n')
  }

  async function submitBooking(e: React.FormEvent) {
    e.preventDefault()
    if (!bookPlace) return

    if (apptForm.patientName.trim()) {
      const nCheck = validatePersonName(apptForm.patientName, { label: 'Patient name', required: false })
      if (!nCheck.ok) return toast.error(nCheck.error || 'Enter a valid patient name.')
    }
    if (apptForm.patientPhone.trim()) {
      const pCheck = validatePhoneNumber(apptForm.patientPhone, { required: false, label: 'Patient phone' })
      if (!pCheck.ok) return toast.error(pCheck.error || 'Enter a valid patient mobile number.')
    }
    const dtCheck = validateAppointmentDateTime(apptForm.date, apptForm.time)
    if (!dtCheck.ok) return toast.error(dtCheck.error || 'Choose a valid future appointment date and time.')

    setBookingBusy(true)
    try {
      const res = await apiFetch<{ appointment: Appointment }>('/api/doctors/appointments', {
        method: 'POST',
        json: {
          doctorId: bookPlace.id,
          doctorName: bookPlace.name.slice(0, 160),
          doctorSpecialty: (bookPlace.primaryType || matchedCategory || issueQuery || 'Specialist').slice(0, 120),
          hospital: bookPlace.name.slice(0, 200),
          city: (locationLabel || 'India').slice(0, 120),
          phone: (apptForm.receptionistPhone || bookPlace.phone || '').slice(0, 40),
          date: apptForm.date,
          time: apptForm.time,
          mode: apptForm.mode,
          reason: (apptForm.reason || '').slice(0, 500),
        },
      })
      await refreshMe()
      const msg = composeBookingMessage(bookPlace, res.appointment.referenceCode)
      const phoneInput = apptForm.receptionistPhone || bookPlace.phone || ''
      const { isLikelyLandline } = formatWhatsAppTarget(phoneInput)
      const waUrl = buildDoctorWhatsAppUrl(phoneInput, msg)

      setConfirmedBooking({
        referenceCode: res.appointment.referenceCode || 'Saved',
        doctorName: bookPlace.name,
        waUrl,
        msg,
        isLikelyLandline,
      })
      toast.success(tr('Appointment saved! Tap "Open WhatsApp" below to send the details.'))
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tr('Could not book appointment right now.'))
    } finally {
      setBookingBusy(false)
    }
  }

  // Appointments reschedule modal state
  const [editingAppt, setEditingAppt] = useState<Appointment | null>(null)
  const [bookForm, setBookForm] = useState({ date: today, time: '', mode: 'In-clinic' as 'In-clinic' | 'Video' })
  const [submitting, setSubmitting] = useState(false)

  const initRef = useRef(false)
  const latestSymptom = data?.symptomAssessments?.[0]

  const fetchDoctorsByCoords = useCallback(
    async (lat: number, lng: number, label: string, issue: string) => {
      setLoading(true)
      setSearchError('')
      try {
        const qs = new URLSearchParams({
          lat: String(lat),
          lng: String(lng),
          locationLabel: label,
          issue: issue || 'General Physician',
          radius: '12000',
        })
        const res = await apiFetch<{
          matchedCategory: string
          topRated: NearbyDoctorPlace[]
          otherNearby: NearbyDoctorPlace[]
        }>(`/api/doctors/nearby?${qs.toString()}`)
        setMatchedCategory(res.matchedCategory || issue || 'General Physician')
        setTopRated(res.topRated || [])
        setOtherNearby(res.otherNearby || [])
      } catch (err) {
        setTopRated([])
        setOtherNearby([])
        setSearchError(err instanceof ApiError ? err.message : 'Could not fetch doctors from Google Places right now.')
      } finally {
        setLoading(false)
      }
    },
    [],
  )

  const geocodeAndFetch = useCallback(
    async (queryText: string, issue: string) => {
      if (queryText.trim().length < 2) return
      setLocating(true)
      setLocationError('')
      try {
        const geo = await apiFetch<{ lat: number; lng: number; formattedAddress: string }>(
          `/api/nearby/geocode?q=${encodeURIComponent(queryText.trim())}`,
        )
        setCoords({ lat: geo.lat, lng: geo.lng })
        setLocationLabel(geo.formattedAddress)
        setLocating(false)
        await fetchDoctorsByCoords(geo.lat, geo.lng, geo.formattedAddress, issue)
      } catch (err) {
        setLocating(false)
        setLocationError(err instanceof ApiError ? err.message : 'Could not locate that Indian city or area.')
      }
    },
    [fetchDoctorsByCoords],
  )

  const detectGpsLocation = useCallback(
    async (issueOverride?: string) => {
      const targetIssue = issueOverride ?? issueQuery
      setLocating(true)
      setLocationError('')
      try {
        const pos = await getCurrentPositionUnified({ enableHighAccuracy: true, timeout: 10000 })
        const lat = pos.lat
        const lng = pos.lng
        setCoords({ lat, lng })
        let label = `Current GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`
        try {
          const rev = await apiFetch<{ label: string }>(`/api/nearby/reverse?lat=${lat}&lng=${lng}`)
          if (rev?.label) label = rev.label
        } catch {
          // keep coordinate fallback
        }
        setLocationLabel(label)
        setLocating(false)
        await fetchDoctorsByCoords(lat, lng, label, targetIssue)
      } catch (err) {
        setLocating(false)
        const code = err instanceof Error ? err.message : ''
        if (data?.profile.location) {
          await geocodeAndFetch(data.profile.location, targetIssue)
        } else {
          setLocationError(
            code === 'PERMISSION_DENIED'
              ? 'Location permission was declined. Enter any city, town, or PIN code in India below.'
              : 'GPS unavailable or disabled. Enter your city, town, or PIN code in India below.',
          )
        }
      }
    },
    [data?.profile.location, fetchDoctorsByCoords, geocodeAndFetch, issueQuery],
  )

  const lastAppliedQueryRef = useRef('')

  useEffect(() => {
    if (!data) return
    const querySignature = `${initialIssue}|${initialCity}`
    if (!initRef.current) {
      initRef.current = true
      lastAppliedQueryRef.current = querySignature
      const issueToUse =
        initialIssue ||
        (latestSymptom?.symptoms?.length ? latestSymptom.symptoms[0] : '') ||
        'General Physician'
      setIssueQuery(issueToUse)
      if (initialCity) {
        setCityQuery(initialCity)
        void geocodeAndFetch(initialCity, issueToUse)
      } else {
        void detectGpsLocation(issueToUse)
      }
      return
    }
    if (querySignature !== lastAppliedQueryRef.current && (initialIssue || initialCity)) {
      lastAppliedQueryRef.current = querySignature
      const nextIssue = initialIssue || issueQuery || 'General Physician'
      setIssueQuery(nextIssue)
      if (initialCity) {
        setCityQuery(initialCity)
        void geocodeAndFetch(initialCity, nextIssue)
      } else if (coords) {
        void fetchDoctorsByCoords(coords.lat, coords.lng, locationLabel, nextIssue)
      } else {
        void detectGpsLocation(nextIssue)
      }
    }
  }, [data, initialIssue, initialCity, latestSymptom, detectGpsLocation, geocodeAndFetch, fetchDoctorsByCoords, coords, locationLabel, issueQuery])

  if (!data) return null
  const appointments = data.appointments || []

  function applyIssueFilter(nextIssue: string) {
    setIssueQuery(nextIssue)
    if (coords) {
      void fetchDoctorsByCoords(coords.lat, coords.lng, locationLabel, nextIssue)
    }
  }

  async function submitReschedule(e: React.FormEvent) {
    e.preventDefault()
    if (!editingAppt || !bookForm.date || !bookForm.time) return toast.error('Please pick a date and time slot.')
    setSubmitting(true)
    const ok = await rescheduleAppointment(editingAppt.id, {
      date: bookForm.date,
      time: bookForm.time,
      mode: bookForm.mode,
      status: 'rescheduled',
    })
    setSubmitting(false)
    if (ok) {
      toast.success(tr('Appointment request rescheduled'))
      setEditingAppt(null)
    }
  }

  function renderDoctorCard(doc: NearbyDoctorPlace, highlightTop: boolean) {
    const mapsHref =
      doc.googleMapsUri || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${doc.name} ${doc.address}`)}`
    return (
      <Card
        key={doc.id}
        className={cn(
          'flex flex-col gap-3 transition hover:border-primary/40',
          highlightTop && 'border-primary/25 bg-card',
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {highlightTop && (
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                  {tr('Top rated')}
                </span>
              )}
              {doc.primaryType && (
                <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[11px] text-primary">
                  {tr(doc.primaryType)}
                </span>
              )}
              {doc.openNow !== undefined && (
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[11px] font-medium',
                    doc.openNow ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200' : 'bg-muted text-muted-foreground',
                  )}
                >
                  {doc.openNow ? tr('Open now') : tr('Closed now')}
                </span>
              )}
            </div>
            <h3 className="mt-1.5 font-serif text-xl leading-snug text-primary text-pretty">{doc.name}</h3>
          </div>
          {doc.rating !== undefined && (
            <div className="flex shrink-0 flex-col items-end rounded-2xl bg-secondary/50 px-2.5 py-1.5 text-right">
              <span className="inline-flex items-center gap-1 text-sm font-semibold text-primary">
                <Star className="size-3.5 fill-amber-500 text-amber-500" /> {doc.rating.toFixed(1)}
              </span>
              {doc.userRatingCount !== undefined && (
                <span className="text-[10px] text-muted-foreground">({doc.userRatingCount})</span>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          <span className="flex items-start gap-1.5">
            <MapPin className="mt-0.5 size-3.5 shrink-0 text-primary" />
            <span>{doc.address}</span>
          </span>
          {doc.distanceMeters !== undefined && (
            <span className="font-medium text-foreground">{formatDistance(doc.distanceMeters)}</span>
          )}
          {doc.openingHoursText && <span>{doc.openingHoursText}</span>}
        </div>

        <div className="mt-auto flex flex-wrap gap-2 pt-2">
          <Btn size="sm" onClick={() => openBookingModal(doc)}>
            <Calendar className="size-3.5" /> {tr('Book Appointment')}
          </Btn>
          {doc.phone && (
            <a
              href={`tel:${doc.phone}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-primary/30 bg-card px-3 text-xs font-medium text-primary transition hover:bg-secondary/50"
            >
              <Phone className="size-3.5" /> {tr('Call')}
            </a>
          )}
          <a
            href={mapsHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-primary hover:border-primary/40"
          >
            <Navigation className="size-3.5" /> {tr('Directions')}
            <ExternalLink className="size-3" />
          </a>
          <Btn size="sm" variant="outline" onClick={() => setSelectedPlace(doc)}>
            {t('common.details')}
          </Btn>
        </div>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-8">
      <PageHeader
        eyebrow={t('nav.doctors')}
        title={t('doc.title')}
        description={tr('Find real doctors & clinics near your GPS location anywhere across India, prioritized by rating for your health issue.')}
      />

      <Tabs
        tabs={[
          { id: 'browse', label: tr('Nearby Doctors (All India)') },
          { id: 'appointments', label: `${t('doc.tabAppointments')} (${appointments.length})` },
          {
            id: 'vaccinations',
            label: `${tr('Vaccinations & Recurring Visits')} (${(data.profile.reminderSettings?.recurringVisits || []).length})`,
          },
        ]}
        value={tab}
        onChange={setTab}
        className="self-start"
      />

      {tab === 'browse' && (
        <div className="flex flex-col gap-6">
          {/* Location & Issue Search Card */}
          <Card className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm">
                <MapPin className="size-4 text-primary" />
                <span className="font-medium text-foreground">
                  {locationLabel ? `${tr('Showing doctors near')}: ${locationLabel}` : tr('Detecting your location across India…')}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Btn size="sm" variant="outline" onClick={() => detectGpsLocation()} disabled={locating}>
                  {locating ? <Loader2 className="animate-spin size-3.5" /> : <Crosshair className="size-3.5" />}
                  {tr('Use my GPS')}
                </Btn>
                {locationLabel && (
                  <Btn
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      await updateProfile({ location: locationLabel })
                      toast.success(tr('Saved location to profile'))
                    }}
                  >
                    {tr('Save location')}
                  </Btn>
                )}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                void geocodeAndFetch(cityQuery, issueQuery)
              }}
              className="grid gap-3 md:grid-cols-[1fr_auto]"
            >
              <div className="relative">
                <MapPin className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={cityQuery}
                  onChange={(e) => setCityQuery(e.target.value)}
                  placeholder={tr('Change location: enter any Indian city, town, area or PIN code (e.g. Indore, Jaipur, Nashik, 452001)')}
                  className={cn(inputClass, 'pl-10')}
                />
              </div>
              <Btn type="submit" variant="outline" disabled={locating || cityQuery.trim().length < 2}>
                {tr('Update city / area')}
              </Btn>
            </form>

            {locationError && (
              <p className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
                {tr(locationError)}
              </p>
            )}

            <div className="flex flex-col gap-2 border-t border-border/60 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
                  <Stethoscope className="size-3.5" /> {tr('Match doctors to your health issue')}
                </p>
                {latestSymptom?.symptoms?.length ? (
                  <button
                    type="button"
                    onClick={() => applyIssueFilter(latestSymptom.symptoms[0])}
                    className="cursor-pointer rounded-full bg-secondary px-3 py-1 text-xs font-medium text-primary hover:bg-secondary/80"
                  >
                    {tr('From your symptom check')}: {tr(latestSymptom.symptoms[0])}
                  </button>
                ) : null}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  applyIssueFilter(issueQuery)
                }}
                className="grid gap-3 md:grid-cols-[1fr_auto]"
              >
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    value={issueQuery}
                    onChange={(e) => setIssueQuery(e.target.value)}
                    placeholder={tr('Describe your issue or specialty (e.g. skin rash, knee pain, acidity, heart checkup, fever)…')}
                    className={cn(inputClass, 'pl-10')}
                  />
                </div>
                <Btn type="submit" disabled={loading || !coords}>
                  {loading ? <Loader2 className="animate-spin size-3.5" /> : <Search className="size-3.5" />}
                  {tr('Find doctors')}
                </Btn>
              </form>

              <div className="flex flex-wrap gap-2 pt-0.5">
                {HEALTH_ISSUES.map((h) => {
                  const qLower = issueQuery.toLowerCase()
                  const isActive =
                    qLower === h.id.toLowerCase() ||
                    (h.id === 'General Physician' && /fever|cold|flu|general/i.test(qLower))
                  return (
                    <Chip
                      key={h.id}
                      active={isActive}
                      onClick={() => applyIssueFilter(h.id)}
                      className="h-8 px-3.5 text-xs sm:h-9"
                    >
                      {tr(h.label)}
                    </Chip>
                  )
                })}
              </div>
            </div>
          </Card>

          {searchError && (
            <Card className="border-destructive/30 bg-destructive/10 text-sm text-destructive">{searchError}</Card>
          )}

          {loading ? (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <Card key={i} className="h-56 animate-pulse bg-muted/40" />
              ))}
            </div>
          ) : !coords ? (
            <Card className="py-12 text-center">
              <p className="font-serif text-2xl text-primary">{tr('Allow GPS or enter your Indian city above')}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {tr('Healix uses Google Places API to surface real doctors near your exact location across India — never unrelated metro listings.')}
              </p>
            </Card>
          ) : topRated.length === 0 && otherNearby.length === 0 ? (
            <Card className="py-12 text-center">
              <p className="font-serif text-2xl text-primary">{tr('No nearby doctors found for that query')}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {tr('Try broadening your health issue to "General Physician" or searching a wider area/city name.')}
              </p>
            </Card>
          ) : (
            <div className="flex flex-col gap-8">
              {/* Section 1: High-Rated Doctors Near User Matched to Issue */}
              <section className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-serif text-2xl text-primary">
                      {tr('Highest-rated doctors near you')} ({topRated.length})
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {tr('Rated 4.0★ & above via Google Places for')}: <strong>{tr(matchedCategory || issueQuery)}</strong>
                    </p>
                  </div>
                </div>
                {topRated.length === 0 ? (
                  <Card className="text-sm text-muted-foreground">
                    {tr('No listings rated 4.0★ or above matched closely right nearby — see additional local clinics below.')}
                  </Card>
                ) : (
                  <div className="no-scrollbar -mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-1 md:mx-0 md:grid md:grid-cols-2 md:gap-4 md:overflow-visible md:px-0 lg:grid-cols-3">
                    {topRated.map((doc) => (
                      <div key={doc.id} className="w-[84vw] max-w-sm shrink-0 snap-start md:w-auto md:max-w-none">
                        {renderDoctorCard(doc, true)}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Section 2: Other Nearby Doctors & Clinics */}
              {otherNearby.length > 0 && (
                <section className="flex flex-col gap-3">
                  <div>
                    <h2 className="font-serif text-2xl text-primary">
                      {tr('Other nearby doctors & clinics')} ({otherNearby.length})
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {tr('Local practitioners under 4.0★ or newly listed without public Google ratings yet, sorted by distance.')}
                    </p>
                  </div>
                  <div className="no-scrollbar -mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-1 md:mx-0 md:grid md:grid-cols-2 md:gap-4 md:overflow-visible md:px-0 lg:grid-cols-3">
                    {otherNearby.map((doc) => (
                      <div key={doc.id} className="w-[84vw] max-w-sm shrink-0 snap-start md:w-auto md:max-w-none">
                        {renderDoctorCard(doc, false)}
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'vaccinations' && (
        <div className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
          <Card className="flex flex-col gap-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                {tr('Preventive Care & Chronic Schedule')}
              </p>
              <h2 className="font-serif text-2xl text-primary">{tr('Add Vaccination, Dialysis or Checkup Reminder')}</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {tr('Set one-time vaccinations or weekly/monthly kidney dialysis, blood tests, and follow-up visits with exact dates, time periods, and alarm alerts.')}
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                { title: 'Weekly Kidney Dialysis', cat: 'Dialysis / Kidney' as const, freq: 'Weekly' as const },
                { title: 'Seasonal Flu Vaccination', cat: 'Vaccination' as const, freq: 'One-time' as const },
                { title: 'Hepatitis B / Vaccine Dose', cat: 'Vaccination' as const, freq: 'Monthly' as const },
                { title: 'Kidney / HbA1c Lab Test', cat: 'Diagnostic Lab' as const, freq: 'Monthly' as const },
              ].map((preset) => (
                <Chip
                  key={preset.title}
                  active={visitForm.title === preset.title}
                  onClick={() =>
                    setVisitForm((f) => ({
                      ...f,
                      title: preset.title,
                      category: preset.cat,
                      frequency: preset.freq,
                    }))
                  }
                >
                  {tr(preset.title)}
                </Chip>
              ))}
            </div>

            <form onSubmit={addRecurringVisit} className="flex flex-col gap-3">
              <Field label={tr('Visit / Vaccination / Diagnosis Name')}>
                <input
                  value={visitForm.title}
                  onChange={(e) => setVisitForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder={tr('e.g. Weekly Kidney Dialysis or Tetanus Booster')}
                  className={inputClass}
                  required
                />
              </Field>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={tr('Category')}>
                  <select
                    value={visitForm.category}
                    onChange={(e) =>
                      setVisitForm((f) => ({ ...f, category: e.target.value as RecurringVisitReminder['category'] }))
                    }
                    className={inputClass}
                  >
                    {(['Vaccination', 'Dialysis / Kidney', 'Diagnostic Lab', 'Doctor Visit'] as const).map((c) => (
                      <option key={c} value={c}>
                        {tr(c)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={tr('Repeat Frequency')}>
                  <select
                    value={visitForm.frequency}
                    onChange={(e) =>
                      setVisitForm((f) => ({ ...f, frequency: e.target.value as RecurringVisitReminder['frequency'] }))
                    }
                    className={inputClass}
                  >
                    {(['One-time', 'Weekly', 'Every 2 weeks', 'Monthly'] as const).map((fr) => (
                      <option key={fr} value={fr}>
                        {tr(fr)}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={tr('From Date')}>
                  <input
                    type="date"
                    value={visitForm.startDate}
                    onChange={(e) => setVisitForm((f) => ({ ...f, startDate: e.target.value }))}
                    className={inputClass}
                    required
                  />
                </Field>
                <Field label={tr('Until Date')} optional={t('onb.optional')}>
                  <input
                    type="date"
                    value={visitForm.endDate}
                    onChange={(e) => setVisitForm((f) => ({ ...f, endDate: e.target.value }))}
                    className={inputClass}
                  />
                </Field>
                <Field label={tr('Reminder Time')}>
                  <input
                    type="time"
                    value={visitForm.time}
                    onChange={(e) => setVisitForm((f) => ({ ...f, time: e.target.value }))}
                    className={inputClass}
                    required
                  />
                </Field>
              </div>

              <Field label={tr('Hospital / Dialysis Center / Clinic')} optional={t('onb.optional')}>
                <input
                  value={visitForm.clinic}
                  onChange={(e) => setVisitForm((f) => ({ ...f, clinic: e.target.value }))}
                  placeholder={tr('e.g. City Nephrology Center')}
                  className={inputClass}
                />
              </Field>

              <Field label={tr('Preparation / Fasting Notes')} optional={t('onb.optional')}>
                <input
                  value={visitForm.notes}
                  onChange={(e) => setVisitForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder={tr('e.g. Carry previous creatinine report, fasting blood sample')}
                  className={inputClass}
                />
              </Field>

              <Btn type="submit" disabled={visitBusy}>
                {visitBusy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                {tr('Save Vaccination / Visit Reminder')}
              </Btn>
            </form>
          </Card>

          <Card className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif text-2xl text-primary">{tr('Scheduled Vaccinations & Checkups')}</h2>
              <Bell className="size-5 text-primary" />
            </div>
            {(data.profile.reminderSettings?.recurringVisits || []).length === 0 ? (
              <p className="py-6 text-sm text-muted-foreground">
                {tr('No vaccination or recurring dialysis/diagnosis reminders added yet.')}
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {(data.profile.reminderSettings?.recurringVisits || []).map((v) => (
                  <li key={v.id} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-block rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                          {tr(v.category)} · {tr(v.frequency)}
                        </span>
                        <h3 className="mt-1 font-serif text-xl text-foreground">{v.title}</h3>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Btn
                          size="sm"
                          variant={v.enabled ? 'secondary' : 'outline'}
                          onClick={() => void toggleRecurringVisit(v.id)}
                        >
                          {v.enabled ? tr('Active') : tr('Paused')}
                        </Btn>
                        <button
                          type="button"
                          onClick={() => void removeRecurringVisit(v.id)}
                          aria-label={`Remove ${v.title}`}
                          className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-destructive"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      <Clock className="mr-1 inline size-3.5 text-primary" />
                      {formatTime(v.time)} · {tr('From')} {v.startDate}
                      {v.endDate ? ` → ${tr('To')} ${v.endDate}` : ` · ${tr('Ongoing')}`}
                    </p>
                    {v.clinic && <p className="text-xs text-foreground">{tr('Facility')}: {v.clinic}</p>}
                    {v.notes && <p className="text-xs text-muted-foreground">{v.notes}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === 'appointments' && (
        <div className="flex flex-col gap-4">
          {appointments.length === 0 ? (
            <Card className="py-12 text-center">
              <p className="font-serif text-2xl text-primary">{tr('No saved appointment requests yet')}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {tr('Call or navigate directly to a top-rated doctor near you from the Nearby Doctors tab.')}
              </p>
              <Btn className="mt-4" variant="secondary" onClick={() => setTab('browse')}>
                {tr('Browse nearby doctors')}
              </Btn>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {appointments.map((a) => (
                <Card key={a.id} className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">{a.referenceCode || 'Request'}</span>
                    <span
                      className={cn(
                        'rounded-full px-2.5 py-0.5 text-xs font-medium capitalize',
                        a.status === 'cancelled'
                          ? 'bg-destructive/10 text-destructive'
                          : a.status === 'rescheduled'
                            ? 'bg-accent/25 text-accent-foreground'
                            : 'bg-secondary text-primary',
                      )}
                    >
                      {a.status || 'requested'}
                    </span>
                  </div>
                  <div>
                    <h3 className="font-serif text-2xl text-primary">{a.doctorName || a.doctorId}</h3>
                    <p className="text-sm text-muted-foreground">
                      {a.doctorSpecialty} · {a.hospital}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-4 text-sm text-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="size-4 text-primary" /> {a.date}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="size-4 text-primary" /> {formatTime(a.time)}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Video className="size-4 text-primary" /> {a.mode}
                    </span>
                  </div>
                  {a.status !== 'cancelled' && (
                    <div className="mt-auto flex flex-wrap gap-2 pt-1">
                      <a
                        href={buildDoctorWhatsAppUrl(
                          a.phone || '',
                          `Hello ${a.doctorName || a.hospital}, following up on my Healix appointment request (${a.referenceCode || 'Scheduled'}) on ${a.date} at ${formatTime(a.time)} (${a.mode}).`,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90"
                      >
                        <MessageCircle className="size-3.5" /> {tr('WhatsApp Clinic')}
                      </a>
                      <Link
                        href={`/medicines?fromCare=1&provider=${encodeURIComponent(a.doctorName || a.hospital || 'Doctor consultation')}`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-primary/30 bg-card px-3 text-xs font-medium text-primary hover:bg-secondary/40"
                      >
                        <Pill className="size-3.5" /> {tr('Log prescription manually')}
                      </Link>
                      <Btn
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setEditingAppt(a)
                          setBookForm({ date: a.date, time: a.time, mode: a.mode })
                        }}
                      >
                        {tr('Reschedule')}
                      </Btn>
                      <Btn
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          const ok = await cancelAppointment(a.id)
                          if (ok) toast(tr('Appointment request cancelled'))
                        }}
                      >
                        <X /> {tr('Cancel')}
                      </Btn>
                    </div>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'vaccinations' && (
        <div className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
          <Card className="flex flex-col gap-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                {tr('Preventive Care & Chronic Schedule')}
              </p>
              <h2 className="font-serif text-2xl text-primary">{tr('Add Vaccination, Dialysis or Checkup Reminder')}</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {tr('Set one-time vaccinations or weekly/monthly kidney dialysis, blood tests, and follow-up visits with exact dates, time periods, and alarm alerts.')}
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                { title: 'Weekly Kidney Dialysis', cat: 'Dialysis / Kidney' as const, freq: 'Weekly' as const },
                { title: 'Seasonal Flu Vaccination', cat: 'Vaccination' as const, freq: 'One-time' as const },
                { title: 'Hepatitis B / Vaccine Dose', cat: 'Vaccination' as const, freq: 'Monthly' as const },
                { title: 'Kidney / HbA1c Lab Test', cat: 'Diagnostic Lab' as const, freq: 'Monthly' as const },
              ].map((preset) => (
                <Chip
                  key={preset.title}
                  active={visitForm.title === preset.title}
                  onClick={() =>
                    setVisitForm((f) => ({
                      ...f,
                      title: preset.title,
                      category: preset.cat,
                      frequency: preset.freq,
                    }))
                  }
                >
                  {tr(preset.title)}
                </Chip>
              ))}
            </div>

            <form onSubmit={addRecurringVisit} className="flex flex-col gap-3">
              <Field label={tr('Visit / Vaccination / Diagnosis Name')}>
                <input
                  value={visitForm.title}
                  onChange={(e) => setVisitForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder={tr('e.g. Weekly Kidney Dialysis or Tetanus Booster')}
                  className={inputClass}
                  required
                />
              </Field>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={tr('Category')}>
                  <select
                    value={visitForm.category}
                    onChange={(e) =>
                      setVisitForm((f) => ({ ...f, category: e.target.value as RecurringVisitReminder['category'] }))
                    }
                    className={inputClass}
                  >
                    {(['Vaccination', 'Dialysis / Kidney', 'Diagnostic Lab', 'Doctor Visit'] as const).map((c) => (
                      <option key={c} value={c}>
                        {tr(c)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={tr('Repeat Frequency')}>
                  <select
                    value={visitForm.frequency}
                    onChange={(e) =>
                      setVisitForm((f) => ({ ...f, frequency: e.target.value as RecurringVisitReminder['frequency'] }))
                    }
                    className={inputClass}
                  >
                    {(['One-time', 'Weekly', 'Every 2 weeks', 'Monthly'] as const).map((fr) => (
                      <option key={fr} value={fr}>
                        {tr(fr)}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={tr('From Date')}>
                  <input
                    type="date"
                    value={visitForm.startDate}
                    onChange={(e) => setVisitForm((f) => ({ ...f, startDate: e.target.value }))}
                    className={inputClass}
                    required
                  />
                </Field>
                <Field label={tr('Until Date')} optional={t('onb.optional')}>
                  <input
                    type="date"
                    value={visitForm.endDate}
                    onChange={(e) => setVisitForm((f) => ({ ...f, endDate: e.target.value }))}
                    className={inputClass}
                  />
                </Field>
                <Field label={tr('Reminder Time')}>
                  <input
                    type="time"
                    value={visitForm.time}
                    onChange={(e) => setVisitForm((f) => ({ ...f, time: e.target.value }))}
                    className={inputClass}
                    required
                  />
                </Field>
              </div>

              <Field label={tr('Hospital / Dialysis Center / Clinic')} optional={t('onb.optional')}>
                <input
                  value={visitForm.clinic}
                  onChange={(e) => setVisitForm((f) => ({ ...f, clinic: e.target.value }))}
                  placeholder={tr('e.g. City Nephrology Center')}
                  className={inputClass}
                />
              </Field>

              <Field label={tr('Preparation / Fasting Notes')} optional={t('onb.optional')}>
                <input
                  value={visitForm.notes}
                  onChange={(e) => setVisitForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder={tr('e.g. Carry previous creatinine report, fasting blood sample')}
                  className={inputClass}
                />
              </Field>

              <Btn type="submit" disabled={visitBusy}>
                {visitBusy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                {tr('Save Vaccination / Visit Reminder')}
              </Btn>
            </form>
          </Card>

          <Card className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif text-2xl text-primary">{tr('Scheduled Vaccinations & Checkups')}</h2>
              <Bell className="size-5 text-primary" />
            </div>
            {(data.profile.reminderSettings?.recurringVisits || []).length === 0 ? (
              <p className="py-6 text-sm text-muted-foreground">
                {tr('No vaccination or recurring dialysis/diagnosis reminders added yet.')}
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {(data.profile.reminderSettings?.recurringVisits || []).map((v) => (
                  <li key={v.id} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-block rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                          {tr(v.category)} · {tr(v.frequency)}
                        </span>
                        <h3 className="mt-1 font-serif text-xl text-foreground">{v.title}</h3>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Btn
                          size="sm"
                          variant={v.enabled ? 'secondary' : 'outline'}
                          onClick={() => void toggleRecurringVisit(v.id)}
                        >
                          {v.enabled ? tr('Active') : tr('Paused')}
                        </Btn>
                        <button
                          type="button"
                          onClick={() => void removeRecurringVisit(v.id)}
                          aria-label={`Remove ${v.title}`}
                          className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-destructive"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      <Clock className="mr-1 inline size-3.5 text-primary" />
                      {formatTime(v.time)} · {tr('From')} {v.startDate}
                      {v.endDate ? ` → ${tr('To')} ${v.endDate}` : ` · ${tr('Ongoing')}`}
                    </p>
                    {v.clinic && <p className="text-xs text-foreground">{tr('Facility')}: {v.clinic}</p>}
                    {v.notes && <p className="text-xs text-muted-foreground">{v.notes}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {/* Nearby Doctor Details Modal */}
      <Modal
        open={!!selectedPlace}
        onClose={() => setSelectedPlace(null)}
        title={selectedPlace?.name || ''}
        description={selectedPlace?.primaryType || tr('Google Places healthcare listing')}
      >
        {selectedPlace && (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 rounded-2xl bg-secondary/40 p-4 text-sm">
              <div>
                <span className="text-xs text-muted-foreground">{tr('Address')}</span>
                <p className="font-medium text-foreground">{selectedPlace.address}</p>
              </div>
              <div className="flex flex-wrap gap-4">
                {selectedPlace.rating !== undefined && (
                  <div>
                    <span className="text-xs text-muted-foreground">{tr('Google Rating')}</span>
                    <p className="flex items-center gap-1 font-medium text-primary">
                      <Star className="size-3.5 fill-amber-500 text-amber-500" /> {selectedPlace.rating.toFixed(1)} ({selectedPlace.userRatingCount || 0})
                    </p>
                  </div>
                )}
                {selectedPlace.distanceMeters !== undefined && (
                  <div>
                    <span className="text-xs text-muted-foreground">{tr('Distance')}</span>
                    <p className="font-medium text-foreground">{formatDistance(selectedPlace.distanceMeters)}</p>
                  </div>
                )}
              </div>
              {selectedPlace.openingHoursText && (
                <div>
                  <span className="text-xs text-muted-foreground">{tr('Hours')}</span>
                  <p className="text-xs text-foreground">{selectedPlace.openingHoursText}</p>
                </div>
              )}
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <CheckCircle2 className="size-3.5 text-primary" />
                {tr('Live Google Places result scoped to your selected location. Confirm specialist availability directly when calling.')}
              </p>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <Btn onClick={() => openBookingModal(selectedPlace)}>
                <Calendar className="size-3.5" /> {tr('Book Appointment')}
              </Btn>
              {selectedPlace.phone && (
                <a
                  href={`tel:${selectedPlace.phone}`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground"
                >
                  <Phone className="size-3.5" /> {selectedPlace.phone}
                </a>
              )}
              {selectedPlace.websiteUri && (
                <a
                  href={selectedPlace.websiteUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground"
                >
                  {tr('Website')} <ExternalLink className="size-3" />
                </a>
              )}
              <Link
                href={`/nearby?q=${encodeURIComponent(selectedPlace.address || selectedPlace.name)}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-primary/30 bg-card px-3 text-xs font-medium text-primary"
              >
                <Navigation className="size-3.5" /> {tr('Route on Find Care')}
              </Link>
              <Link
                href={`/medicines?fromCare=1&provider=${encodeURIComponent(selectedPlace.name)}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground"
              >
                <Pill className="size-3.5 text-primary" /> {tr('Log prescription')}
              </Link>
              <Btn variant="ghost" onClick={() => setSelectedPlace(null)}>
                {t('common.close')}
              </Btn>
            </div>
          </div>
        )}
      </Modal>

      {/* Book Appointment & WhatsApp Receptionist Modal */}
      <Modal
        open={!!bookPlace}
        onClose={() => {
          setBookPlace(null)
          setConfirmedBooking(null)
        }}
        title={bookPlace ? `${tr('Book Appointment')} · ${bookPlace.name}` : ''}
        description={tr('Fill your appointment details below — your formatted message is generated and ready to send directly to the doctor/receptionist on WhatsApp.')}
      >
        {bookPlace && confirmedBooking ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-2xl border border-primary/25 bg-secondary/40 p-4 text-sm">
              <p className="flex items-center gap-2 font-semibold text-primary">
                <CheckCircle2 className="size-4" /> {tr('Appointment Request Saved')} ({confirmedBooking.referenceCode})
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {confirmedBooking.isLikelyLandline
                  ? tr('Note: The listed clinic number appears to be a landline. WhatsApp will open with your formatted message ready so you can select the clinic’s mobile contact.')
                  : tr('Your formatted appointment message is ready to send on WhatsApp.')}
              </p>
            </div>
            <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-border bg-card p-3.5 font-sans text-xs leading-relaxed text-foreground">
              {confirmedBooking.msg}
            </pre>
            <div className="flex flex-wrap justify-end gap-2">
              <Btn
                type="button"
                variant="outline"
                onClick={() => {
                  navigator.clipboard?.writeText(confirmedBooking.msg)
                  toast.success(tr('Appointment message copied'))
                }}
              >
                {tr('Copy Message')}
              </Btn>
              <a
                href={confirmedBooking.waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                <MessageCircle className="size-4" /> {tr('Open WhatsApp & Send')}
              </a>
              <Btn
                type="button"
                variant="ghost"
                onClick={() => {
                  setBookPlace(null)
                  setConfirmedBooking(null)
                  setTab('appointments')
                }}
              >
                {tr('View Appointments')}
              </Btn>
            </div>
          </div>
        ) : bookPlace && (
          <form onSubmit={submitBooking} className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={tr('Patient Name')}>
                <input
                  value={apptForm.patientName}
                  onChange={(e) => setApptForm((f) => ({ ...f, patientName: e.target.value }))}
                  placeholder={tr('Your full name')}
                  className={inputClass}
                />
              </Field>
              <Field label={tr('Patient Mobile Number')}>
                <input
                  type="tel"
                  value={apptForm.patientPhone}
                  onChange={(e) => setApptForm((f) => ({ ...f, patientPhone: e.target.value }))}
                  placeholder="+91 98765 43210"
                  className={inputClass}
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={tr('Preferred Date')}>
                <input
                  type="date"
                  required
                  min={new Date().toISOString().slice(0, 10)}
                  value={apptForm.date}
                  onChange={(e) => setApptForm((f) => ({ ...f, date: e.target.value }))}
                  className={inputClass}
                />
              </Field>
              <Field label={tr('Time Slot')}>
                <select
                  value={apptForm.time}
                  onChange={(e) => setApptForm((f) => ({ ...f, time: e.target.value }))}
                  className={inputClass}
                >
                  {['09:30', '10:30', '11:30', '16:00', '17:30', '18:30'].map((slot) => (
                    <option key={slot} value={slot}>
                      {formatTime(slot)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={tr('Consultation Mode')}>
                <div className="flex gap-2">
                  {(['In-clinic', 'Video'] as const).map((m) => (
                    <Chip
                      key={m}
                      active={apptForm.mode === m}
                      onClick={() => setApptForm((f) => ({ ...f, mode: m }))}
                    >
                      {tr(m)}
                    </Chip>
                  ))}
                </div>
              </Field>
              <Field label={tr('Doctor / Receptionist WhatsApp Number')}>
                <input
                  type="tel"
                  placeholder="+91 98765 43210 (10-digit WhatsApp mobile)"
                  value={apptForm.receptionistPhone}
                  onChange={(e) => setApptForm((f) => ({ ...f, receptionistPhone: e.target.value }))}
                  className={inputClass}
                />
              </Field>
            </div>

            <Field label={tr('Details or questions for the doctor / receptionist')}>
              <textarea
                rows={3}
                placeholder={tr('Describe your symptoms, preferred doctor, or questions about consultation fees/timings...')}
                value={apptForm.reason}
                onChange={(e) => setApptForm((f) => ({ ...f, reason: e.target.value }))}
                className={cn(inputClass, 'h-auto py-2.5')}
              />
            </Field>

            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={apptForm.attachSummary}
                onChange={(e) => setApptForm((f) => ({ ...f, attachSummary: e.target.checked }))}
                className="accent-primary"
              />
              {tr('Attach my consented health snapshot (blood group, allergies, conditions) in WhatsApp message')}
            </label>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Btn type="button" variant="ghost" onClick={() => setBookPlace(null)}>
                {t('common.cancel')}
              </Btn>
              <Btn type="submit" disabled={bookingBusy}>
                {bookingBusy ? <Loader2 className="size-3.5 animate-spin" /> : <MessageCircle className="size-3.5" />}
                {tr('Generate Appointment & WhatsApp Message')}
              </Btn>
            </div>
          </form>
        )}
      </Modal>

      {/* Appointment Reschedule Modal */}
      <Modal
        open={!!editingAppt}
        onClose={() => setEditingAppt(null)}
        title={tr('Reschedule appointment')}
        description={tr('Update preferred date, time, or consultation mode.')}
      >
        <form onSubmit={submitReschedule} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr('Preferred date')} htmlFor="appt-date">
              <input
                id="appt-date"
                type="date"
                min={today}
                value={bookForm.date}
                onChange={(e) => setBookForm((f) => ({ ...f, date: e.target.value }))}
                className={inputClass}
                required
              />
            </Field>
            <Field label={tr('Consultation mode')} htmlFor="appt-mode">
              <select
                id="appt-mode"
                value={bookForm.mode}
                onChange={(e) => setBookForm((f) => ({ ...f, mode: e.target.value as 'In-clinic' | 'Video' }))}
                className={inputClass}
              >
                <option value="In-clinic">In-clinic</option>
                <option value="Video">Video</option>
              </select>
            </Field>
          </div>
          <Field label={tr('Time slot')} htmlFor="appt-time">
            <div className="flex flex-wrap gap-2">
              {['09:30', '11:00', '14:30', '17:00'].map((s) => (
                <Chip key={s} active={bookForm.time === s} onClick={() => setBookForm((f) => ({ ...f, time: s }))}>
                  {formatTime(s)}
                </Chip>
              ))}
            </div>
          </Field>
          <div className="flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setEditingAppt(null)}>
              {t('common.cancel')}
            </Btn>
            <Btn type="submit" disabled={submitting}>
              {submitting ? tr('Saving…') : tr('Save changes')}
            </Btn>
          </div>
        </form>
      </Modal>
    </div>
  )
}
