'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  LocateFixed,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Pill,
  Search,
  ShieldAlert,
  Siren,
  Star,
  Stethoscope,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Btn, Card, Chip, CollapsibleCard, Modal, PageHeader, Tabs, inputClass } from '@/components/healix/ui'
import { ApiError, apiFetch } from '@/lib/api'
import { getCurrentPositionUnified } from '@/lib/native'
import { useApp } from '@/lib/store'
import { cn } from '@/lib/utils'

type PlaceType = 'Hospital' | 'Clinic' | 'Doctor' | 'Pharmacy' | 'Lab' | 'Emergency'

type VerifiedDoctorSummary = {
  id: string
  dbId: string
  name: string
  specialty: string
  experience: number
  rating: number
  languages: string[]
  fee: number
  hospital: string
  hospitalPlaceId?: string
  affiliationVerified: boolean
  clinicAddress?: string
  lat?: number
  lng?: number
  phone?: string
  verificationNote?: string
  city: string
  image: string
  slots: string[]
  availabilityDays: string[]
}

type NearbyPlace = {
  id: string
  name: string
  type: PlaceType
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
  verifiedDoctorsCount?: number
  verifiedDoctors?: VerifiedDoctorSummary[]
  affiliationStatus?: 'has_verified_doctors' | 'none_registered' | 'verified_affiliated' | 'independent_unverified'
}

const SERVICE_TYPES: PlaceType[] = ['Hospital', 'Clinic', 'Doctor', 'Pharmacy', 'Lab', 'Emergency']

function formatDistance(meters?: number): string {
  if (meters === undefined) return ''
  return `${(meters / 1000).toFixed(1)} km`
}

function decodePolyline(encoded: string): Array<{ lat: number; lng: number }> {
  const points: Array<{ lat: number; lng: number }> = []
  let index = 0
  let lat = 0
  let lng = 0
  while (index < encoded.length) {
    let b = 0
    let shift = 0
    let result = 0
    do {
      b = encoded.charCodeAt(index++) - 63
      result |= (b & 0x1f) << shift
      shift += 5
    } while (b >= 0x20)
    lat += result & 1 ? ~(result >> 1) : result >> 1
    shift = 0
    result = 0
    do {
      b = encoded.charCodeAt(index++) - 63
      result |= (b & 0x1f) << shift
      shift += 5
    } while (b >= 0x20)
    lng += result & 1 ? ~(result >> 1) : result >> 1
    points.push({ lat: lat / 1e5, lng: lng / 1e5 })
  }
  return points
}

declare global {
  interface Window {
    gm_authFailure?: () => void
    google?: {
      maps: {
        Map: new (el: HTMLElement, opts: Record<string, unknown>) => {
          setCenter: (pos: { lat: number; lng: number }) => void
        }
        Marker: new (opts: Record<string, unknown>) => {
          setMap: (m: unknown) => void
          addListener: (ev: string, fn: () => void) => void
        }
        Polyline: new (opts: Record<string, unknown>) => {
          setMap: (m: unknown) => void
        }
      }
    }
  }
}

export function Nearby() {
  const params = useSearchParams()
  const initialQueryParam = (params.get('q') || '').trim()
  const initialTypeParam = params.get('type') as PlaceType | null
  const fromSymptoms = params.get('fromSymptoms') === '1'
  const ctxRegion = (params.get('region') || '').trim()
  const ctxConcern = (params.get('concern') || '').trim()
  const ctxUrgency = (params.get('urgency') || '').trim()
  const { t, tr, data, updateProfile } = useApp()
  const browserKey = (process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '').trim()
  const [mapsConfig, setMapsConfig] = useState<{ configured: boolean; hasBrowserKey: boolean } | null>(null)
  const [mapLoadError, setMapLoadError] = useState('')
  const [type, setType] = useState<PlaceType>(
    initialTypeParam && SERVICE_TYPES.includes(initialTypeParam)
      ? initialTypeParam
      : ctxUrgency === 'urgent_emergency'
        ? 'Emergency'
        : 'Hospital',
  )
  const [manualQuery, setManualQuery] = useState(initialQueryParam || data?.profile.location || '')
  const [changingLocation, setChangingLocation] = useState(false)
  const [locationStatus, setLocationStatus] = useState<'idle' | 'detecting' | 'gps' | 'manual' | 'denied'>('idle')
  const [coords, setCoords] = useState<{ lat: number; lng: number; label: string; accuracy?: number; updatedAt?: string } | null>(null)
  const [places, setPlaces] = useState<NearbyPlace[]>([])
  const [directoryDoctors, setDirectoryDoctors] = useState<VerifiedDoctorSummary[]>([])
  const [selected, setSelected] = useState<NearbyPlace | null>(null)
  const [hospitalModalPlace, setHospitalModalPlace] = useState<NearbyPlace | null>(null)
  const [hospitalModalDoctors, setHospitalModalDoctors] = useState<VerifiedDoctorSummary[]>([])
  const [hospitalModalLoading, setHospitalModalLoading] = useState(false)

  // Emergency SOS state
  const [sosActive, setSosActive] = useState(false)
  const [sosIssue, setSosIssue] = useState(ctxConcern || 'Medical Emergency / Ambulance Needed')
  const [sosNotes, setSosNotes] = useState('')
  const [mobileCareView, setMobileCareView] = useState<'list' | 'map'>('list')
  const [doctorModalDoc, setDoctorModalDoc] = useState<{
    source: 'directory' | 'places'
    name: string
    specialty?: string
    hospital?: string
    affiliationVerified: boolean
    verificationNote?: string
    address: string
    phone?: string
    rating?: number
    userRatingCount?: number
    distanceMeters?: number
    lat: number
    lng: number
    fee?: number
    experience?: number
    languages?: string[]
    googleMapsUri?: string
    websiteUri?: string
    id?: string
  } | null>(null)
  const [routeInfo, setRouteInfo] = useState<{ distanceMeters: number; durationText: string; encodedPolyline?: string } | null>(null)
  const [travelMode, setTravelMode] = useState<'DRIVE' | 'WALK' | 'TWO_WHEELER'>('DRIVE')
  const [loading, setLoading] = useState(false)
  const [routing, setRouting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const mapContainerRef = useRef<HTMLDivElement>(null)
  const mapInstanceRef = useRef<InstanceType<NonNullable<typeof window.google>['maps']['Map']> | null>(null)
  const markersRef = useRef<Array<InstanceType<NonNullable<typeof window.google>['maps']['Marker']>>>([])
  const polylineRef = useRef<InstanceType<NonNullable<typeof window.google>['maps']['Polyline']> | null>(null)
  const autoInitRef = useRef(false)

  useEffect(() => {
    apiFetch<{ configured: boolean; hasBrowserKey: boolean }>('/api/nearby/config')
      .then(setMapsConfig)
      .catch(() => setMapsConfig({ configured: false, hasBrowserKey: false }))
  }, [])

  const fetchPlaces = useCallback(async (lat: number, lng: number, svcType: PlaceType, locationLabel?: string) => {
    setLoading(true)
    setErrorMsg('')
    setSelected(null)
    setRouteInfo(null)
    try {
      const qs = new URLSearchParams({
        lat: String(lat),
        lng: String(lng),
        type: svcType,
      })
      if (locationLabel) qs.set('locationLabel', locationLabel)
      const res = await apiFetch<{ places: NearbyPlace[] }>(`/api/nearby/places?${qs.toString()}`)
      setPlaces(res.places || [])
      if ((res.places || []).length > 0) setSelected(res.places[0])
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to fetch nearby healthcare services.'
      setErrorMsg(msg)
      setPlaces([])
    } finally {
      setLoading(false)
    }
  }, [])

  // Fetch Healix directory doctors ONLY matching the active city so users never see unrelated distant cities
  useEffect(() => {
    if (!coords) return
    const cityCandidates = coords.label
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !/^india$/i.test(s) && !/^\d{5,6}$/.test(s))
    apiFetch<{ doctors: VerifiedDoctorSummary[] }>('/api/doctors')
      .then((res) => {
        const docs = res.doctors || []
        const localOnly = docs.filter((d) =>
          cityCandidates.some((seg) => seg.toLowerCase().includes(d.city.toLowerCase()) || d.city.toLowerCase().includes(seg.toLowerCase())),
        )
        setDirectoryDoctors(localOnly)
      })
      .catch(() => setDirectoryDoctors([]))
  }, [coords])

  const geocodeAndSearch = useCallback(
    async (queryText: string, svcType: PlaceType) => {
      const cleaned = queryText.trim()
      if (cleaned.length < 2) {
        toast.error('Enter a city, area, or PIN code.')
        return
      }
      setLoading(true)
      setErrorMsg('')
      try {
        const geo = await apiFetch<{ lat: number; lng: number; formattedAddress: string }>(
          `/api/nearby/geocode?q=${encodeURIComponent(cleaned)}`,
        )
        const nextCoords = { lat: geo.lat, lng: geo.lng, label: geo.formattedAddress }
        setCoords(nextCoords)
        setLocationStatus('manual')
        setChangingLocation(false)
        await fetchPlaces(geo.lat, geo.lng, svcType, geo.formattedAddress)
      } catch (err) {
        setLoading(false)
        setErrorMsg(err instanceof ApiError ? err.message : 'Could not find that location.')
      }
    },
    [fetchPlaces],
  )

  const requestGps = useCallback(
    async (silentOnDeny = false) => {
      setLocationStatus('detecting')
      setLoading(true)
      setErrorMsg('')
      try {
        const pos = await getCurrentPositionUnified({ enableHighAccuracy: true, timeout: 10000 })
        const lat = pos.lat
        const lng = pos.lng
        let label = 'Your current location'
        try {
          const rev = await apiFetch<{ label: string }>(`/api/nearby/reverse?lat=${lat}&lng=${lng}`)
          if (rev.label) label = rev.label
        } catch {
          // Keep default label
        }
        const next = {
          lat,
          lng,
          label,
          accuracy: typeof pos.accuracy === 'number' ? Math.round(pos.accuracy) : undefined,
          updatedAt: new Date(pos.timestamp || Date.now()).toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        }
        setCoords(next)
        setLocationStatus('gps')
        setChangingLocation(false)
        fetchPlaces(next.lat, next.lng, type, label)
      } catch (err) {
        setLoading(false)
        setLocationStatus('denied')
        const code = err instanceof Error ? err.message : ''
        if (!silentOnDeny) {
          toast(
            code === 'PERMISSION_DENIED'
              ? 'Location permission declined — enter your city or PIN code manually.'
              : 'Unable to determine GPS position — enter your city or PIN code manually.',
          )
        }
      }
    },
    [fetchPlaces, type],
  )

  // Initial automatic resolution: explicit URL ?q= first, otherwise auto-request browser GPS and gracefully fall back if denied
  useEffect(() => {
    if (!data || autoInitRef.current) return
    autoInitRef.current = true
    if (initialQueryParam) {
      void geocodeAndSearch(initialQueryParam, type)
      return
    }
    requestGps(true)
  }, [data, geocodeAndSearch, initialQueryParam, requestGps, type])

  async function searchManual(e: React.FormEvent) {
    e.preventDefault()
    await geocodeAndSearch(manualQuery, type)
  }

  async function openHospitalDetails(place: NearbyPlace) {
    setHospitalModalPlace(place)
    setHospitalModalLoading(true)
    setHospitalModalDoctors(place.verifiedDoctors || [])
    try {
      const res = await apiFetch<{
        placeId: string
        hasVerifiedAffiliation: boolean
        verifiedDoctors: VerifiedDoctorSummary[]
      }>(`/api/nearby/hospital-details?placeId=${encodeURIComponent(place.id)}`)
      setHospitalModalDoctors(res.verifiedDoctors || [])
    } catch {
      // Keep whatever verifiedDoctors were returned from /places
    } finally {
      setHospitalModalLoading(false)
    }
  }

  function openPlaceDoctorModal(place: NearbyPlace) {
    const firstVerified = place.verifiedDoctors?.[0]
    setDoctorModalDoc({
      source: 'places',
      name: place.name,
      specialty: place.primaryType || (place.type === 'Doctor' ? 'Medical Practitioner / Clinic' : 'Independent Clinic'),
      hospital: firstVerified?.hospital,
      affiliationVerified: Boolean(firstVerified?.affiliationVerified),
      verificationNote:
        firstVerified?.verificationNote ||
        'Public clinic/doctor listing via Google Places. Hospital affiliation is not verified unless explicitly linked in Healix.',
      address: place.address,
      phone: place.phone,
      rating: place.rating,
      userRatingCount: place.userRatingCount,
      distanceMeters: place.distanceMeters,
      lat: place.lat,
      lng: place.lng,
      googleMapsUri: place.googleMapsUri,
      websiteUri: place.websiteUri,
    })
  }

  async function loadRoute(destLat: number, destLng: number, mode: 'DRIVE' | 'WALK' | 'TWO_WHEELER' = travelMode) {
    if (!coords) {
      toast.error('Select or detect your starting location first.')
      return
    }
    setRouting(true)
    try {
      const res = await apiFetch<{ route: { distanceMeters: number; durationText: string; encodedPolyline?: string } }>(
        '/api/nearby/route',
        {
          method: 'POST',
          json: {
            originLat: coords.lat,
            originLng: coords.lng,
            destLat,
            destLng,
            travelMode: mode,
          },
        },
      )
      setRouteInfo(res.route)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not compute route')
    } finally {
      setRouting(false)
    }
  }

  useEffect(() => {
    if (!browserKey || !coords || !mapContainerRef.current) return

    window.gm_authFailure = () => {
      setMapLoadError('Google Maps JavaScript API authentication failed. Check browser key referrer restrictions and billing in Google Cloud Console.')
    }

    const initMap = () => {
      if (!window.google?.maps || !mapContainerRef.current) return
      setMapLoadError('')
      if (!mapInstanceRef.current) {
        mapInstanceRef.current = new window.google.maps.Map(mapContainerRef.current, {
          center: { lat: coords.lat, lng: coords.lng },
          zoom: 13,
          mapTypeControl: false,
          streetViewControl: false,
        })
      } else {
        mapInstanceRef.current.setCenter({ lat: coords.lat, lng: coords.lng })
      }

      markersRef.current.forEach((m) => m.setMap(null))
      markersRef.current = []

      places.forEach((p) => {
        if (!window.google?.maps) return
        const marker = new window.google.maps.Marker({
          position: { lat: p.lat, lng: p.lng },
          map: mapInstanceRef.current,
          title: p.name,
        })
        marker.addListener('click', () => {
          setSelected(p)
          setRouteInfo(null)
        })
        markersRef.current.push(marker)
      })

      if (polylineRef.current) {
        polylineRef.current.setMap(null)
        polylineRef.current = null
      }
      if (routeInfo?.encodedPolyline) {
        polylineRef.current = new window.google.maps.Polyline({
          path: decodePolyline(routeInfo.encodedPolyline),
          geodesic: true,
          strokeColor: '#254c3b',
          strokeOpacity: 0.9,
          strokeWeight: 4,
          map: mapInstanceRef.current,
        })
      }
    }

    if (window.google?.maps) {
      initMap()
      return
    }

    const existing = document.getElementById('healix-gmaps-sdk')
    if (!existing) {
      const script = document.createElement('script')
      script.id = 'healix-gmaps-sdk'
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(browserKey)}`
      script.async = true
      script.onload = initMap
      script.onerror = () => setMapLoadError('Failed to load Google Maps JavaScript SDK.')
      document.head.appendChild(script)
    } else {
      existing.addEventListener('load', initMap)
      return () => existing.removeEventListener('load', initMap)
    }
  }, [browserKey, coords, places, routeInfo])

  if (!data) return null

  const activeCityHeading = coords?.label ? coords.label.split(',')[0]?.trim() : ''

  return (
    <div className="flex w-full min-w-0 flex-col gap-4 sm:gap-8">
      <PageHeader
        eyebrow={t('nav.nearby')}
        title={t('near.title')}
        description={tr('Locate nearby hospitals, clinics, independent doctors, pharmacies, labs and emergency care prioritized for your selected location.')}
        action={
          <div className="flex flex-wrap gap-2">
            <Btn
              type="button"
              size="sm"
              variant="coral"
              className="sm:h-10 sm:px-5"
              onClick={() => {
                setSosActive(true)
                if (coords) {
                  setType('Emergency')
                  void fetchPlaces(coords.lat, coords.lng, 'Emergency', coords.label)
                }
                toast.error(tr('EMERGENCY SOS ACTIVATED — Call 108/112 or share your patient card immediately'))
              }}
            >
              <Siren className="size-4 animate-pulse" /> {tr('Emergency SOS')}
            </Btn>
            <a href="tel:112" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-destructive/40 bg-destructive/10 px-3 text-xs font-medium text-destructive sm:h-10 sm:gap-2 sm:px-4 sm:text-sm">
              <Phone className="size-3.5 sm:size-4" /> 112 / 108
            </a>
            <Link href="/doctors" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground hover:border-primary/40 sm:h-10 sm:gap-2 sm:px-4 sm:text-sm">
              {tr('Doctors')}
            </Link>
          </div>
        }
      />

      {/* Emergency SOS & Ambulance Dispatch Section */}
      <Card
        className={cn(
          'flex flex-col gap-3 border-2 p-3.5 transition-colors sm:gap-4 sm:p-5',
          sosActive ? 'border-destructive bg-destructive/10' : 'border-destructive/25 bg-destructive/5',
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-destructive text-destructive-foreground sm:size-11 sm:rounded-2xl">
              <Siren className={cn('size-4 sm:size-5', sosActive && 'animate-bounce')} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-destructive sm:text-[11px]">
                {sosActive ? tr('SOS DISPATCH ACTIVE') : tr('Emergency SOS & Ambulance')}
              </p>
              <h2 className="break-words font-serif text-lg leading-snug text-foreground sm:text-2xl">
                {tr('Share blood group & live GPS emergently')}
              </h2>
            </div>
          </div>
          {!sosActive ? (
            <Btn
              type="button"
              size="sm"
              variant="coral"
              className="sm:h-10 sm:px-5"
              onClick={() => {
                setSosActive(true)
                if (coords) {
                  setType('Emergency')
                  void fetchPlaces(coords.lat, coords.lng, 'Emergency', coords.label)
                }
              }}
            >
              <Siren className="size-4" /> {tr('Trigger SOS')}
            </Btn>
          ) : (
            <Btn type="button" variant="outline" size="sm" onClick={() => setSosActive(false)}>
              {tr('Stand down SOS')}
            </Btn>
          )}
        </div>

        <div className="flex w-full min-w-0 flex-wrap gap-1.5">
          {[
            'Medical Emergency / Ambulance Needed',
            'Chest Pain / Heart Emergency',
            'Severe Breathing Difficulty',
            'Road Accident / Trauma',
            'Unconscious / Fainting / Stroke',
          ].map((preset) => (
            <Chip
              key={preset}
              active={sosIssue === preset}
              onClick={() => setSosIssue(preset)}
              className="h-auto min-h-8 rounded-full px-3 py-1.5 text-left text-xs leading-snug whitespace-normal break-words"
            >
              {tr(preset)}
            </Chip>
          ))}
        </div>

        {sosActive && (() => {
          const nearestHospital =
            places.find((p) => p.type === 'Emergency' || p.type === 'Hospital') || places[0]
          const mapLink = coords
            ? `https://www.google.com/maps?q=${coords.lat},${coords.lng}`
            : 'Location pending'
          const sosPacket = [
            `🚨 EMERGENCY SOS — IMMEDIATE AMBULANCE / HELP NEEDED`,
            data?.profile.fullName ? `Patient: ${data.profile.fullName}` : '',
            data?.profile.phone ? `Patient Phone: ${data.profile.phone}` : '',
            `Emergency Issue: ${sosIssue}${sosNotes ? ` (${sosNotes})` : ''}`,
            `Blood Group: ${data?.profile.bloodGroup || 'Unknown'}`,
            `Allergies: ${data?.profile.allergies || 'None recorded'}`,
            `Medical Conditions: ${data?.profile.conditions || 'None recorded'}`,
            `Patient Location: ${coords?.label || 'GPS'} · ${mapLink}`,
            nearestHospital ? `Nearest Hospital: ${nearestHospital.name} (${nearestHospital.address})` : '',
          ]
            .filter(Boolean)
            .join('\n')

          const familyDigits = (data?.profile.emergencyContactPhone || '').replace(/\D/g, '')
          const familyWaDigits = familyDigits.length === 10 ? `91${familyDigits}` : familyDigits
          const hospDigits = (nearestHospital?.phone || '').replace(/\D/g, '').replace(/^0+/, '')
          const hospWaDigits = /^[6-9]\d{9}$/.test(hospDigits) ? `91${hospDigits}` : ''

          return (
            <div className="flex flex-col gap-4 rounded-2xl border border-destructive/30 bg-card p-4">
              <div className="grid w-full min-w-0 gap-2.5 text-xs sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
                <div className="min-w-0 rounded-xl bg-secondary/40 p-3">
                  <p className="font-semibold uppercase text-muted-foreground">{tr('Blood Group')}</p>
                  <p className="mt-0.5 break-words text-base font-bold text-destructive">{data?.profile.bloodGroup || tr('Not recorded')}</p>
                </div>
                <div className="min-w-0 rounded-xl bg-secondary/40 p-3">
                  <p className="font-semibold uppercase text-muted-foreground">{tr('Allergies')}</p>
                  <p className="mt-0.5 break-words font-medium text-foreground">{data?.profile.allergies || tr('None recorded')}</p>
                </div>
                <div className="min-w-0 rounded-xl bg-secondary/40 p-3">
                  <p className="font-semibold uppercase text-muted-foreground">{tr('Conditions')}</p>
                  <p className="mt-0.5 break-words font-medium text-foreground">{data?.profile.conditions || tr('None recorded')}</p>
                </div>
                <div className="min-w-0 rounded-xl bg-secondary/40 p-3">
                  <p className="font-semibold uppercase text-muted-foreground">{tr('Nearest Hospital')}</p>
                  <p className="mt-0.5 break-words font-medium text-primary">
                    {nearestHospital ? `${nearestHospital.name} (${formatDistance(nearestHospital.distanceMeters)})` : tr('Detecting nearest facility...')}
                  </p>
                </div>
              </div>

              <input
                value={sosNotes}
                onChange={(e) => setSosNotes(e.target.value)}
                placeholder={tr('Add quick notes for ambulance / ER team (e.g. conscious, bleeding, landmark)...')}
                className={inputClass}
              />

              <div className="flex w-full min-w-0 flex-wrap gap-2">
                <a
                  href="tel:108"
                  className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-full bg-destructive px-4 py-2 text-xs font-semibold text-destructive-foreground"
                >
                  <Phone className="size-3.5 shrink-0" /> {tr('Call Ambulance 108')}
                </a>
                <a
                  href="tel:112"
                  className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-full border border-destructive bg-card px-4 py-2 text-xs font-semibold text-destructive"
                >
                  <Phone className="size-3.5 shrink-0" /> {tr('Call Emergency 112')}
                </a>
                {nearestHospital?.phone && (
                  <a
                    href={`tel:${nearestHospital.phone}`}
                    className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-full border border-primary/40 bg-secondary px-4 py-2 text-xs font-semibold text-primary"
                  >
                    <Phone className="size-3.5 shrink-0" /> {tr('Call Nearest Hospital')}
                  </a>
                )}
                {data?.profile.emergencyContactPhone && (
                  <a
                    href={`tel:${data.profile.emergencyContactPhone}`}
                    className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-full border border-destructive/40 bg-card px-4 py-2 text-xs font-semibold text-destructive"
                  >
                    <Phone className="size-3.5 shrink-0" /> {tr('Call Family Contact')}
                  </a>
                )}
                <a
                  href={`sms:${(nearestHospital?.phone || data?.profile.emergencyContactPhone || '').replace(/\s+/g, '')}?body=${encodeURIComponent(sosPacket)}`}
                  className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-full border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
                >
                  <MessageCircle className="size-3.5 shrink-0" /> <span>{tr('Send Emergency SMS (Blood Group & GPS)')}</span>
                </a>
                {data?.profile.emergencyContactPhone && (
                  <a
                    href={`sms:${data.profile.emergencyContactPhone.replace(/\s+/g, '')}?body=${encodeURIComponent(sosPacket)}`}
                    className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-full border border-primary/40 bg-secondary px-4 py-2 text-xs font-semibold text-primary"
                  >
                    <MessageCircle className="size-3.5 shrink-0" /> <span>{tr('SMS Family Contact')} ({data.profile.emergencyContactName || 'ICE'})</span>
                  </a>
                )}
                <a
                  href={
                    hospWaDigits
                      ? `https://api.whatsapp.com/send?phone=${hospWaDigits}&text=${encodeURIComponent(sosPacket)}`
                      : `https://api.whatsapp.com/send?text=${encodeURIComponent(sosPacket)}`
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground"
                >
                  <MessageCircle className="size-3.5 shrink-0" /> {tr('WhatsApp Hospital')}
                </a>
                {familyWaDigits && (
                  <a
                    href={`https://api.whatsapp.com/send?phone=${familyWaDigits}&text=${encodeURIComponent(sosPacket)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground"
                  >
                    <MessageCircle className="size-3.5 shrink-0" /> {tr('WhatsApp Family')}
                  </a>
                )}
              </div>
            </div>
          )
        })()}
      </Card>

      <p className="rounded-2xl border border-border bg-secondary/35 px-4 py-2.5 text-xs text-muted-foreground">
        {tr('Listings come live from Google Places for your active location. Hospital–doctor affiliations are shown only when explicitly verified in Healix; unlinked clinics and doctors are listed independently without assumed hospital ties.')}
      </p>

      {(fromSymptoms || ctxConcern || ctxRegion) && (
        <Card
          className={cn(
            'flex flex-wrap items-center justify-between gap-4',
            ctxUrgency === 'urgent_emergency' ? 'border-destructive/40 bg-destructive/5' : 'border-primary/25 bg-secondary/40',
          )}
        >
          <div className="text-sm">
            <p className="font-medium text-primary">
              {tr('Care context from Symptom Assessment')}
              {ctxConcern ? ` · ${ctxConcern}` : ''}
              {ctxRegion ? ` (${ctxRegion})` : ''}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {tr('Showing nearby hospitals, clinics, and doctors for your selected location. Confirm relevant clinical specialty directly with the facility.')}
            </p>
          </div>
          <Link
            href="/symptoms"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground hover:border-primary/40"
          >
            <ArrowLeft className="size-3.5" /> {tr('Back to Symptom Check')}
          </Link>
        </Card>
      )}

      {mapsConfig && !mapsConfig.configured && (
        <Card className="flex items-start gap-4 border-accent bg-accent/10">
          <AlertCircle className="mt-0.5 size-5 shrink-0 text-accent-foreground" />
          <div className="flex flex-col gap-1 text-sm">
            <p className="font-medium text-foreground">Google Maps & Places API key not configured yet</p>
            <p className="text-muted-foreground">
              Add <code className="rounded bg-card px-1.5 py-0.5 text-xs">GOOGLE_MAPS_SERVER_API_KEY</code> and{' '}
              <code className="rounded bg-card px-1.5 py-0.5 text-xs">NEXT_PUBLIC_GOOGLE_MAPS_API_KEY</code> to your{' '}
              <code className="rounded bg-card px-1.5 py-0.5 text-xs">.env</code> file to enable live nearby care search, map markers and directions.
            </p>
          </div>
        </Card>
      )}

      {locationStatus === 'denied' && !coords && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-accent/40 bg-accent/10">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 size-5 shrink-0 text-accent-foreground" />
            <div className="text-sm">
              <p className="font-medium text-foreground">Location permission was declined or unavailable</p>
              <p className="text-muted-foreground">
                Search your city, neighbourhood, or PIN code below (for example: Indore, 452001) to view real local healthcare options.
              </p>
            </div>
          </div>
          {data.profile.location && (
            <Btn
              size="sm"
              variant="secondary"
              onClick={() => {
                setManualQuery(data.profile.location)
                void geocodeAndSearch(data.profile.location, type)
              }}
            >
              Use saved area ({data.profile.location})
            </Btn>
          )}
        </Card>
      )}

      <Card className="flex flex-col gap-4">
        {coords && !changingLocation ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/20 bg-secondary/40 px-4 py-3">
            <div className="flex items-center gap-2.5 text-sm">
              <MapPin className="size-4 shrink-0 text-primary" />
              <span>
                Active location: <strong className="text-primary">{coords.label}</strong>
                {locationStatus === 'gps' && (
                  <span className="ml-2 inline-flex flex-wrap items-center gap-1.5 rounded-full bg-card px-2 py-0.5 text-[11px] text-primary">
                    GPS{typeof coords.accuracy === 'number' ? ` · ±${coords.accuracy}m` : ''}
                    {coords.updatedAt ? ` · Updated ${coords.updatedAt}` : ''}
                  </span>
                )}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Btn size="sm" variant="outline" onClick={() => setChangingLocation(true)}>
                {tr('Change location')}
              </Btn>
              <Btn size="sm" variant="ghost" onClick={() => requestGps(false)} disabled={loading}>
                <LocateFixed className="size-3.5" /> {tr('Refresh GPS')}
              </Btn>
              {data.profile.location !== coords.label && (
                <Btn
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const saved = await updateProfile({ location: coords.label })
                    if (saved) toast.success('Saved as your default location')
                  }}
                >
                  Save location
                </Btn>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-3">
            <Btn variant="secondary" onClick={() => requestGps(false)} disabled={loading}>
              <LocateFixed /> {locationStatus === 'detecting' ? 'Detecting location…' : t('near.useLocation')}
            </Btn>
            <form onSubmit={searchManual} className="flex w-full flex-col gap-2 sm:min-w-[240px] sm:flex-1 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={manualQuery}
                  onChange={(e) => setManualQuery(e.target.value)}
                  placeholder="Enter city, neighbourhood, or PIN code (e.g. Indore, Vijay Nagar)"
                  className={cn(inputClass, 'pl-10')}
                />
              </div>
              <Btn type="submit" disabled={loading}>
                {t('common.search')}
              </Btn>
              {coords && (
                <Btn type="button" variant="ghost" onClick={() => setChangingLocation(false)}>
                  Cancel
                </Btn>
              )}
            </form>
          </div>
        )}

        <div className="flex w-full min-w-0 flex-wrap gap-1.5 sm:gap-2">
          {SERVICE_TYPES.map((st) => (
            <Chip
              key={st}
              active={type === st}
              className="min-h-8 px-3 py-1 text-xs"
              onClick={() => {
                setType(st)
                if (coords) void fetchPlaces(coords.lat, coords.lng, st, coords.label)
              }}
            >
              {tr(st)}
            </Chip>
          ))}
        </div>
      </Card>

      {(errorMsg || mapLoadError) && (
        <Card className="border-destructive/30 bg-destructive/5 text-sm text-destructive" role="alert">
          {errorMsg || mapLoadError}
        </Card>
      )}

      <div className="lg:hidden">
        <Tabs
          tabs={[
            { id: 'list', label: `${tr('Nearby List')} (${places.length})` },
            { id: 'map', label: tr('Map View') },
          ]}
          value={mobileCareView}
          onChange={setMobileCareView}
          className="w-full"
        />
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[1.2fr_1fr] lg:gap-6">
        <Card className={cn('flex min-h-[340px] min-w-0 flex-col overflow-hidden p-0 md:p-0 lg:min-h-[380px]', mobileCareView !== 'map' && 'hidden lg:flex')}>
          {coords && browserKey && !mapLoadError ? (
            <div ref={mapContainerRef} className="h-[52dvh] min-h-[340px] max-h-[480px] w-full lg:h-[460px]" aria-label="Interactive Google Map of nearby care" />
          ) : (
            <div className="m-auto flex max-w-md flex-col items-center gap-3 p-8 text-center">
              <MapPin className="size-8 text-primary" />
              <p className="font-serif text-2xl text-primary">
                {mapLoadError
                  ? 'Map unavailable'
                  : coords
                    ? 'Interactive map requires browser Maps key'
                    : 'Share location or search an area'}
              </p>
              <p className="text-sm text-muted-foreground">
                {mapLoadError
                  ? mapLoadError
                  : coords
                    ? 'Set NEXT_PUBLIC_GOOGLE_MAPS_API_KEY in .env to render the interactive Google Map canvas.'
                    : 'Use your GPS location or enter a city/PIN code above to find real nearby hospitals, clinics, doctors, pharmacies and labs.'}
              </p>
            </div>
          )}
        </Card>

        <div className={cn('flex min-w-0 flex-col gap-3', mobileCareView !== 'list' && 'hidden lg:flex')}>
          {selected && (
            <Card className="flex flex-col gap-3 border-primary/30 bg-secondary/30">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                      {selected.primaryType || selected.type}
                    </span>
                    {selected.verifiedDoctorsCount && selected.verifiedDoctorsCount > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                        <CheckCircle2 className="size-3" /> {selected.verifiedDoctorsCount} verified affiliated{' '}
                        {selected.verifiedDoctorsCount === 1 ? 'doctor' : 'doctors'}
                      </span>
                    ) : (selected.type === 'Clinic' || selected.type === 'Doctor') && (
                      <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[11px] text-muted-foreground">
                        Independent clinic / affiliation unverified
                      </span>
                    )}
                  </div>
                  <h2 className="mt-1 font-serif text-2xl text-primary">{selected.name}</h2>
                </div>
                {selected.rating && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-card px-2.5 py-1 text-xs font-medium">
                    <Star className="size-3.5 fill-accent text-accent" /> {selected.rating}
                    {selected.userRatingCount ? ` (${selected.userRatingCount})` : ''}
                  </span>
                )}
              </div>
              <p className="text-sm text-foreground">{selected.address}</p>
              <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                {selected.distanceMeters !== undefined && <span>{formatDistance(selected.distanceMeters)} away</span>}
                {selected.openNow !== undefined && (
                  <span className={selected.openNow ? 'font-medium text-primary' : 'text-destructive'}>
                    {selected.openNow ? 'Open now' : 'Currently closed'}
                  </span>
                )}
                {selected.openingHoursText && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3.5" /> {selected.openingHoursText}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(['DRIVE', 'TWO_WHEELER', 'WALK'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setTravelMode(m)
                      if (routeInfo) void loadRoute(selected.lat, selected.lng, m)
                    }}
                    className={cn(
                      'rounded-full px-2.5 py-1 text-[11px] font-medium transition',
                      travelMode === m ? 'bg-primary text-primary-foreground' : 'bg-card text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {m === 'TWO_WHEELER' ? 'Two-wheeler' : m === 'WALK' ? 'Walk' : 'Drive'}
                  </button>
                ))}
              </div>

              {routeInfo && (
                <p className="rounded-2xl bg-card px-3 py-2 text-xs font-medium text-primary">
                  Route ({travelMode === 'TWO_WHEELER' ? 'Two-wheeler' : travelMode.toLowerCase()}):{' '}
                  {(routeInfo.distanceMeters / 1000).toFixed(1)} km · approx. {routeInfo.durationText}
                </p>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                {(selected.type === 'Hospital' || selected.type === 'Emergency') && (
                  <Btn size="sm" onClick={() => void openHospitalDetails(selected)}>
                    <Building2 /> Hospital & doctors
                  </Btn>
                )}
                {(selected.type === 'Doctor' || selected.type === 'Clinic') && (
                  <Btn size="sm" onClick={() => openPlaceDoctorModal(selected)}>
                    <Stethoscope /> Clinic & doctor details
                  </Btn>
                )}
                {selected.phone && (
                  <a
                    href={`tel:${selected.phone}`}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground hover:border-primary/40"
                  >
                    <Phone className="size-3.5 text-primary" /> {selected.phone}
                  </a>
                )}
                <Btn size="sm" variant="secondary" disabled={routing} onClick={() => void loadRoute(selected.lat, selected.lng)}>
                  <Navigation /> {routing ? 'Routing…' : 'Calculate route'}
                </Btn>
                {selected.googleMapsUri && (
                  <a
                    href={selected.googleMapsUri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground"
                  >
                    Google Maps <ExternalLink className="size-3" />
                  </a>
                )}
              </div>
            </Card>
          )}

          {loading ? (
            <Card className="h-48 animate-pulse bg-muted/40" />
          ) : places.length === 0 ? (
            <Card className="py-10 text-center text-sm text-muted-foreground">
              {coords ? `No ${type.toLowerCase()} results found near ${coords.label}.` : 'Results will appear here after locating or searching an area.'}
            </Card>
          ) : (
            <ul className="flex flex-col gap-2 lg:max-h-[340px] lg:overflow-y-auto lg:pr-1">
              {places.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(p)
                      setRouteInfo(null)
                    }}
                    className={cn(
                      'flex w-full cursor-pointer items-start justify-between gap-3 rounded-2xl border p-4 text-left transition',
                      selected?.id === p.id ? 'border-primary bg-secondary/40' : 'border-border bg-card hover:border-primary/40',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="break-words font-medium leading-snug text-foreground">{p.name}</p>
                        {p.verifiedDoctorsCount && p.verifiedDoctorsCount > 0 ? (
                          <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                            {p.verifiedDoctorsCount} verified
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 line-clamp-2 break-words text-xs text-muted-foreground">{p.address}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-0.5">
                      {p.distanceMeters !== undefined && (
                        <span className="text-xs font-medium text-primary">{formatDistance(p.distanceMeters)}</span>
                      )}
                      {p.rating && <span className="text-[11px] text-muted-foreground">★ {p.rating}</span>}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Independent Clinics & Local Healix Directory Doctors (strictly filtered to active city) */}
      {coords && (
        <Card className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-2xl text-primary">
                Independent Clinics & Healix Directory ({activeCityHeading || 'Selected area'})
              </h2>
              <p className="text-xs text-muted-foreground">
                Independent practices and doctors without verified hospital affiliation are shown separately. Results stay scoped to your selected city.
              </p>
            </div>
            <Link href="/doctors" className="text-xs font-medium text-primary hover:underline">
              Open full Doctor Directory →
            </Link>
          </div>

          {directoryDoctors.length === 0 ? (
            <div className="rounded-2xl border border-border bg-secondary/25 px-4 py-4 text-sm text-muted-foreground">
              No independent Healix-registered doctors are stored yet for <strong className="text-foreground">{activeCityHeading}</strong>. Switch to the{' '}
              <button
                type="button"
                onClick={() => {
                  setType('Doctor')
                  void fetchPlaces(coords.lat, coords.lng, 'Doctor', coords.label)
                }}
                className="font-medium text-primary underline underline-offset-2"
              >
                Doctor
              </button>{' '}
              or{' '}
              <button
                type="button"
                onClick={() => {
                  setType('Clinic')
                  void fetchPlaces(coords.lat, coords.lng, 'Clinic', coords.label)
                }}
                className="font-medium text-primary underline underline-offset-2"
              >
                Clinic
              </button>{' '}
              filter above to view live nearby practitioners in {activeCityHeading}.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {directoryDoctors.map((doc) => (
                <div key={doc.id} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
                  <div className="flex items-start gap-3">
                    <div className="relative size-12 shrink-0 overflow-hidden rounded-xl bg-secondary">
                      <Image src={doc.image} alt={doc.name} fill sizes="48px" className="object-cover object-top" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-serif text-lg text-primary">{doc.name}</p>
                      <p className="text-xs font-medium text-foreground">{doc.specialty}</p>
                      <span
                        className={cn(
                          'mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-medium',
                          doc.affiliationVerified ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
                        )}
                      >
                        {doc.affiliationVerified ? `Verified at ${doc.hospital}` : `Independent · ${doc.hospital}`}
                      </span>
                    </div>
                  </div>
                  <div className="mt-auto flex flex-wrap gap-2 pt-2">
                    <Btn
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setDoctorModalDoc({
                          source: 'directory',
                          id: doc.id,
                          name: doc.name,
                          specialty: doc.specialty,
                          hospital: doc.hospital,
                          affiliationVerified: Boolean(doc.affiliationVerified),
                          verificationNote: doc.verificationNote,
                          address: doc.clinicAddress || `${doc.hospital}, ${doc.city}`,
                          phone: doc.phone,
                          rating: doc.rating,
                          lat: doc.lat ?? coords.lat,
                          lng: doc.lng ?? coords.lng,
                          fee: doc.fee,
                          experience: doc.experience,
                          languages: doc.languages,
                        })
                      }
                    >
                      Doctor & clinic details
                    </Btn>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Hospital Details + Strictly Verified Associated Doctors Modal */}
      <Modal
        open={!!hospitalModalPlace}
        onClose={() => setHospitalModalPlace(null)}
        title={hospitalModalPlace?.name || 'Hospital details'}
        description={hospitalModalPlace?.address}
      >
        {hospitalModalPlace && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 rounded-2xl bg-secondary/35 p-4 text-sm">
              <div>
                <span className="text-xs text-muted-foreground">Category</span>
                <p className="font-medium text-foreground">{hospitalModalPlace.primaryType || hospitalModalPlace.type}</p>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">Distance</span>
                <p className="font-medium text-foreground">
                  {hospitalModalPlace.distanceMeters !== undefined ? `${formatDistance(hospitalModalPlace.distanceMeters)} away` : '—'}
                </p>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">Phone</span>
                <p className="font-medium text-foreground">{hospitalModalPlace.phone || 'Not listed on Google Places'}</p>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">Rating</span>
                <p className="font-medium text-foreground">
                  {hospitalModalPlace.rating
                    ? `${hospitalModalPlace.rating} ★ (${hospitalModalPlace.userRatingCount || 0})`
                    : 'Not rated'}
                </p>
              </div>
            </div>

            {hospitalModalPlace.openingHoursText && (
              <p className="text-xs text-muted-foreground">Hours: {hospitalModalPlace.openingHoursText}</p>
            )}

            <div className="flex flex-wrap gap-2">
              {hospitalModalPlace.phone && (
                <a
                  href={`tel:${hospitalModalPlace.phone}`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground"
                >
                  <Phone className="size-3.5" /> Call hospital
                </a>
              )}
              <Btn
                size="sm"
                variant="secondary"
                disabled={routing}
                onClick={() => {
                  void loadRoute(hospitalModalPlace.lat, hospitalModalPlace.lng)
                  setSelected(hospitalModalPlace)
                  setHospitalModalPlace(null)
                }}
              >
                <Navigation /> Show route on map
              </Btn>
              <Link
                href={`/medicines?fromCare=1&provider=${encodeURIComponent(hospitalModalPlace.name)}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground hover:border-primary/40"
              >
                <Pill className="size-3.5 text-primary" /> Log prescription manually
              </Link>
              {hospitalModalPlace.websiteUri && (
                <a
                  href={hospitalModalPlace.websiteUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground"
                >
                  <Globe className="size-3.5" /> Website
                </a>
              )}
              {hospitalModalPlace.googleMapsUri && (
                <a
                  href={hospitalModalPlace.googleMapsUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground"
                >
                  Open in Google Maps <ExternalLink className="size-3" />
                </a>
              )}
            </div>

            <div className="border-t border-border pt-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-primary">Verified Associated Doctors</h3>
                <span className="text-[11px] text-muted-foreground">Verified affiliation only</span>
              </div>

              {hospitalModalLoading ? (
                <div className="h-20 animate-pulse rounded-2xl bg-muted/40" />
              ) : hospitalModalDoctors.length === 0 ? (
                <div className="rounded-2xl border border-border bg-muted/30 p-4 text-xs leading-relaxed text-muted-foreground">
                  No verified affiliated doctors are on file in Healix for <strong className="text-foreground">{hospitalModalPlace.name}</strong>.
                  Healix only displays doctors with confirmed hospital linkage and never invents doctor–hospital affiliations. Use the hospital phone number or search the{' '}
                  <button
                    type="button"
                    className="font-medium text-primary underline"
                    onClick={() => {
                      setHospitalModalPlace(null)
                      setType('Doctor')
                      if (coords) void fetchPlaces(coords.lat, coords.lng, 'Doctor', coords.label)
                    }}
                  >
                    Doctor
                  </button>{' '}
                  filter for nearby practitioners.
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {hospitalModalDoctors.map((doc) => (
                    <div key={doc.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/20 bg-secondary/30 p-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-foreground">{doc.name}</p>
                          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                            <CheckCircle2 className="size-3" /> Verified affiliation
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {doc.specialty} · {doc.experience} yrs · ₹{doc.fee}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Link
                          href={`/doctors?q=${encodeURIComponent(doc.name)}`}
                          className="inline-flex h-8 items-center rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground"
                        >
                          Book / Profile
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Doctor / Independent Clinic Details Modal */}
      <Modal
        open={!!doctorModalDoc}
        onClose={() => setDoctorModalDoc(null)}
        title={doctorModalDoc?.name || 'Doctor details'}
        description={doctorModalDoc?.specialty}
      >
        {doctorModalDoc && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium',
                  doctorModalDoc.affiliationVerified ? 'bg-primary/10 text-primary' : 'border border-border bg-muted/40 text-muted-foreground',
                )}
              >
                {doctorModalDoc.affiliationVerified ? (
                  <>
                    <CheckCircle2 className="size-3.5" /> Verified Hospital Affiliation: {doctorModalDoc.hospital}
                  </>
                ) : (
                  'Independent Clinic / Hospital Affiliation Unverified'
                )}
              </span>
            </div>

            <div className="grid gap-3 rounded-2xl bg-secondary/35 p-4 text-sm sm:grid-cols-2">
              <div className="sm:col-span-2">
                <span className="text-xs text-muted-foreground">Clinic / Practice Address</span>
                <p className="font-medium text-foreground">{doctorModalDoc.address}</p>
              </div>
              {doctorModalDoc.phone && (
                <div>
                  <span className="text-xs text-muted-foreground">Phone</span>
                  <p className="font-medium text-foreground">{doctorModalDoc.phone}</p>
                </div>
              )}
              {doctorModalDoc.fee !== undefined && (
                <div>
                  <span className="text-xs text-muted-foreground">Consultation Fee</span>
                  <p className="font-medium text-foreground">₹{doctorModalDoc.fee}</p>
                </div>
              )}
              {doctorModalDoc.distanceMeters !== undefined && (
                <div>
                  <span className="text-xs text-muted-foreground">Distance</span>
                  <p className="font-medium text-foreground">{formatDistance(doctorModalDoc.distanceMeters)} away</p>
                </div>
              )}
              {doctorModalDoc.languages?.length ? (
                <div>
                  <span className="text-xs text-muted-foreground">Languages</span>
                  <p className="font-medium text-foreground">{doctorModalDoc.languages.join(', ')}</p>
                </div>
              ) : null}
            </div>

            {doctorModalDoc.verificationNote && (
              <p className="text-xs text-muted-foreground">{doctorModalDoc.verificationNote}</p>
            )}

            <div className="flex flex-wrap gap-2">
              {doctorModalDoc.phone && (
                <a
                  href={`tel:${doctorModalDoc.phone}`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground"
                >
                  <Phone className="size-3.5" /> Call clinic
                </a>
              )}
              <Btn
                size="sm"
                variant="secondary"
                disabled={routing}
                onClick={() => {
                  void loadRoute(doctorModalDoc.lat, doctorModalDoc.lng)
                  setDoctorModalDoc(null)
                }}
              >
                <Navigation /> Navigate / Route
              </Btn>
              {doctorModalDoc.googleMapsUri ? (
                <a
                  href={doctorModalDoc.googleMapsUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground"
                >
                  Google Maps <ExternalLink className="size-3" />
                </a>
              ) : (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${doctorModalDoc.name} ${doctorModalDoc.address}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground"
                >
                  Google Maps <ExternalLink className="size-3" />
                </a>
              )}
              {doctorModalDoc.id && (
                <Link
                  href={`/doctors?q=${encodeURIComponent(doctorModalDoc.name)}`}
                  className="inline-flex h-8 items-center rounded-full border border-primary/30 bg-card px-3 text-xs font-medium text-primary"
                >
                  Request consultation
                </Link>
              )}
              <Link
                href={`/medicines?fromCare=1&provider=${encodeURIComponent(doctorModalDoc.name)}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground hover:border-primary/40"
              >
                <Pill className="size-3.5 text-primary" /> Received prescription? Log medicine
              </Link>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
