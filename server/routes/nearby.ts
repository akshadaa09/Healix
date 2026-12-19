import { Router } from 'express'
import { z } from 'zod'
import { env } from '../config/env'
import { requireAuth } from '../middleware/auth'
import { Doctor } from '../models/Doctor'
import { HttpError } from '../middleware/errorHandler'
import { validateLatLng } from '../../lib/validation'
import {
  computeRoute,
  describeCoordinates,
  geocodeLocation,
  searchNearbyHealthcare,
  type NearbyPlaceType,
} from '../services/places'

const router = Router()

function serializeVerifiedDoctor(d: {
  _id: { toString(): string }
  slug: string
  name: string
  specialty: string
  experience: number
  rating: number
  languages: string[]
  fee: number
  hospital: string
  hospitalPlaceId?: string
  affiliationVerified?: boolean
  clinicAddress?: string
  lat?: number
  lng?: number
  phone?: string
  verificationNote?: string
  city: string
  image: string
  slots: string[]
  availabilityDays: string[]
}) {
  return {
    id: d.slug,
    dbId: d._id.toString(),
    name: d.name,
    specialty: d.specialty,
    experience: d.experience,
    rating: d.rating,
    languages: d.languages,
    fee: d.fee,
    hospital: d.hospital,
    hospitalPlaceId: d.hospitalPlaceId,
    affiliationVerified: Boolean(d.affiliationVerified),
    clinicAddress: d.clinicAddress,
    lat: d.lat,
    lng: d.lng,
    phone: d.phone,
    verificationNote: d.verificationNote,
    city: d.city,
    image: d.image,
    slots: d.slots,
    availabilityDays: d.availabilityDays,
  }
}

router.get('/config', (_req, res) => {
  res.json({
    configured: Boolean(env.GOOGLE_MAPS_SERVER_API_KEY),
    hasBrowserKey: Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY),
  })
})

router.get('/geocode', requireAuth, async (req, res, next) => {
  try {
    const q = z.string().trim().min(2, 'Enter a city, area, or PIN code.').max(120).parse(req.query.q)
    const result = await geocodeLocation(q)
    res.json(result)
  } catch (err) {
    next(err)
  }
})

router.get('/reverse', requireAuth, async (req, res, next) => {
  try {
    const query = z
      .object({
        lat: z.coerce.number().min(-90).max(90),
        lng: z.coerce.number().min(-180).max(180),
      })
      .parse(req.query)
    const result = await describeCoordinates(query.lat, query.lng)
    res.json(result)
  } catch (err) {
    next(err)
  }
})

router.get('/places', requireAuth, async (req, res, next) => {
  try {
    const query = z
      .object({
        lat: z.coerce.number().min(-90).max(90),
        lng: z.coerce.number().min(-180).max(180),
        type: z
          .enum(['Hospital', 'Clinic', 'Doctor', 'Pharmacy', 'Lab', 'Emergency'])
          .optional()
          .default('Hospital'),
        radius: z.coerce.number().min(500).max(25000).optional().default(6000),
        locationLabel: z.string().trim().max(160).optional(),
        keyword: z.string().trim().max(100).optional(),
      })
      .parse(req.query)

    const coordCheck = validateLatLng(query.lat, query.lng)
    if (!coordCheck.ok) throw new HttpError(400, coordCheck.error || 'Invalid GPS coordinates.')

    const places = await searchNearbyHealthcare({
      lat: query.lat,
      lng: query.lng,
      type: query.type as NearbyPlaceType,
      radiusMeters: query.radius,
      locationLabel: query.locationLabel,
      keyword: query.keyword,
    })

    const placeIds = places.map((p) => p.id).filter(Boolean)
    const verifiedDocs = placeIds.length
      ? await Doctor.find({
          isActive: true,
          affiliationVerified: true,
          hospitalPlaceId: { $in: placeIds },
        }).lean()
      : []

    const docsByPlace = new Map<string, ReturnType<typeof serializeVerifiedDoctor>[]>()
    for (const doc of verifiedDocs) {
      const key = doc.hospitalPlaceId
      if (!key) continue
      const list = docsByPlace.get(key) || []
      list.push(serializeVerifiedDoctor(doc))
      docsByPlace.set(key, list)
    }

    const enriched = places.map((place) => {
      const affiliated = docsByPlace.get(place.id) || []
      return {
        ...place,
        verifiedDoctorsCount: affiliated.length,
        verifiedDoctors: affiliated,
        affiliationStatus:
          place.type === 'Doctor' || place.type === 'Clinic'
            ? affiliated.length > 0
              ? 'verified_affiliated'
              : 'independent_unverified'
            : affiliated.length > 0
              ? 'has_verified_doctors'
              : 'none_registered',
      }
    })

    res.json({ places: enriched })
  } catch (err) {
    next(err)
  }
})

router.get('/hospital-details', requireAuth, async (req, res, next) => {
  try {
    const query = z
      .object({
        placeId: z.string().trim().min(1).max(200),
      })
      .parse(req.query)

    // Strictly return doctors whose hospitalPlaceId AND affiliationVerified are verified — never guess or fabricate relationships.
    const verifiedDoctors = await Doctor.find({
      isActive: true,
      affiliationVerified: true,
      hospitalPlaceId: query.placeId,
    })
      .sort({ rating: -1, experience: -1 })
      .lean()

    res.json({
      placeId: query.placeId,
      hasVerifiedAffiliation: verifiedDoctors.length > 0,
      verifiedDoctors: verifiedDoctors.map(serializeVerifiedDoctor),
    })
  } catch (err) {
    next(err)
  }
})

router.post('/route', requireAuth, async (req, res, next) => {
  try {
    const body = z
      .object({
        originLat: z.number().min(-90).max(90),
        originLng: z.number().min(-180).max(180),
        destLat: z.number().min(-90).max(90),
        destLng: z.number().min(-180).max(180),
        travelMode: z.enum(['DRIVE', 'WALK', 'TWO_WHEELER']).optional().default('DRIVE'),
      })
      .parse(req.body)

    const origCheck = validateLatLng(body.originLat, body.originLng)
    const destCheck = validateLatLng(body.destLat, body.destLng)
    if (!origCheck.ok || !destCheck.ok) throw new HttpError(400, 'Invalid origin or destination coordinates.')

    const route = await computeRoute(body)
    res.json({ route })
  } catch (err) {
    next(err)
  }
})

export default router
