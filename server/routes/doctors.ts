import crypto from 'crypto'
import { Router } from 'express'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth'
import { HttpError } from '../middleware/errorHandler'
import { Appointment, Doctor } from '../models/Doctor'
import { Notification } from '../models/WellnessProgress'
import { searchNearbyHealthcare } from '../services/places'
import { sendAppointmentConfirmationWhatsApp } from '../services/whatsapp'
import { validateAppointmentDateTime, validatePhoneNumber } from '../../lib/validation'

const router = Router()

const ISSUE_KEYWORD_MAP: Array<{ pattern: RegExp; keyword: string; label: string }> = [
  { pattern: /heart|chest|cardio|bp|blood pressure|palpitation/i, keyword: 'cardiologist heart specialist', label: 'Heart & Cardiology' },
  { pattern: /skin|rash|acne|itch|eczema|derma|hair/i, keyword: 'dermatologist skin specialist', label: 'Skin & Dermatology' },
  { pattern: /bone|joint|knee|back|spine|ortho|fracture|arthritis/i, keyword: 'orthopedic bone joint specialist', label: 'Bone & Orthopedics' },
  { pattern: /stomach|digest|acidity|gastr|bloat|liver|abdomen|ulcer/i, keyword: 'gastroenterologist digestive specialist', label: 'Digestive & Gastroenterology' },
  { pattern: /ear|nose|throat|sinus|tonsil|hearing|ent/i, keyword: 'ent specialist ear nose throat', label: 'ENT (Ear, Nose & Throat)' },
  { pattern: /child|baby|infant|pediatric|kid/i, keyword: 'pediatrician child specialist', label: 'Pediatrics & Child Care' },
  { pattern: /women|pregnan|period|pcos|gynec|obstetric|maternity/i, keyword: 'gynecologist obstetrician specialist', label: 'Gynecology & Women Health' },
  { pattern: /eye|vision|ophthalm|cataract|blur/i, keyword: 'ophthalmologist eye specialist', label: 'Eye & Ophthalmology' },
  { pattern: /tooth|teeth|gum|dental|dentist|cavity/i, keyword: 'dentist dental clinic', label: 'Dental Care' },
  { pattern: /nerve|migraine|headache|seizure|neuro|vertigo|numb/i, keyword: 'neurologist specialist', label: 'Neurology & Headache' },
  { pattern: /stress|anxiety|sleep|depress|mental|psych/i, keyword: 'psychiatrist mental wellness specialist', label: 'Mental Wellness' },
  { pattern: /diabet|sugar|thyroid|hormone|endocrin/i, keyword: 'diabetologist endocrinologist physician', label: 'Diabetes & Thyroid' },
  { pattern: /breath|lung|asthma|cough|pulmon|chest congestion/i, keyword: 'pulmonologist chest physician', label: 'Respiratory & Lungs' },
]

export function resolveIssueSearch(issue?: string): { keyword: string; matchedCategory: string } {
  const clean = (issue || '').trim()
  if (!clean || /^all$/i.test(clean) || /^general/i.test(clean) || /fever|cold|flu|viral|weakness|infection/i.test(clean)) {
    const label = /fever|cold|flu|viral/i.test(clean) ? 'Fever & General Physician' : clean || 'General Physician'
    return { keyword: 'general physician doctor', matchedCategory: label }
  }
  const hit = ISSUE_KEYWORD_MAP.find((m) => m.pattern.test(clean))
  if (hit) return { keyword: hit.keyword, matchedCategory: hit.label }
  return { keyword: `${clean} specialist doctor`, matchedCategory: clean }
}

router.get('/nearby', requireAuth, async (req, res, next) => {
  try {
    const query = z
      .object({
        lat: z.coerce.number().min(-90).max(90),
        lng: z.coerce.number().min(-180).max(180),
        locationLabel: z.string().trim().max(160).optional(),
        issue: z.string().trim().max(120).optional(),
        radius: z.coerce.number().min(2000).max(25000).optional().default(12000),
      })
      .parse(req.query)

    const { keyword, matchedCategory } = resolveIssueSearch(query.issue)
    const places = await searchNearbyHealthcare({
      lat: query.lat,
      lng: query.lng,
      type: 'Doctor',
      radiusMeters: query.radius,
      locationLabel: query.locationLabel,
      keyword,
    })

    const sortedByRating = [...places].sort((a, b) => {
      const rDiff = (b.rating ?? 0) - (a.rating ?? 0)
      if (Math.abs(rDiff) > 0.05) return rDiff
      const cDiff = (b.userRatingCount ?? 0) - (a.userRatingCount ?? 0)
      if (cDiff !== 0) return cDiff
      return (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0)
    })

    const topRated = sortedByRating.filter((p) => (p.rating ?? 0) >= 4.0)
    const otherNearby = sortedByRating
      .filter((p) => (p.rating ?? 0) < 4.0)
      .sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0))

    res.json({
      matchedCategory,
      keywordUsed: keyword,
      total: sortedByRating.length,
      topRated,
      otherNearby,
    })
  } catch (err) {
    next(err)
  }
})

router.get('/', async (req, res, next) => {
  try {
    const { specialty, city, language, q } = req.query
    const filter: Record<string, unknown> = { isActive: true }

    if (typeof specialty === 'string' && specialty && specialty !== 'All') {
      filter.specialty = specialty
    }
    if (typeof city === 'string' && city && city !== 'All') {
      filter.city = city
    }
    if (typeof language === 'string' && language && language !== 'All') {
      filter.languages = language
    }
    if (typeof q === 'string' && q.trim()) {
      const regex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      filter.$or = [{ name: regex }, { specialty: regex }, { hospital: regex }, { city: regex }]
    }

    const doctors = await Doctor.find(filter).sort({ rating: -1, experience: -1 }).lean()
    res.json({
      doctors: doctors.map((d) => ({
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
        whatsapp: d.whatsapp,
        bio: d.bio,
        slots: d.slots,
        availabilityDays: d.availabilityDays,
      })),
    })
  } catch (err) {
    next(err)
  }
})

router.get('/appointments', requireAuth, async (req, res, next) => {
  try {
    const list = await Appointment.find({ userId: req.user!.id }).sort({ date: -1, time: -1 }).lean()
    res.json({
      appointments: list.map((a) => ({
        id: a._id.toString(),
        doctorId: a.doctorSlug,
        doctorName: a.doctorName,
        doctorSpecialty: a.doctorSpecialty,
        hospital: a.hospital,
        city: a.city,
        date: a.date,
        time: a.time,
        mode: a.mode,
        reason: a.reason,
        status: a.status,
        referenceCode: a.referenceCode,
      })),
    })
  } catch (err) {
    next(err)
  }
})

router.post('/appointments', requireAuth, async (req, res, next) => {
  try {
    const body = z
      .object({
        doctorId: z.string().min(1),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a valid appointment date.'),
        time: z.string().regex(/^\d{2}:\d{2}$/, 'Choose a valid time slot.'),
        mode: z.enum(['In-clinic', 'Video']),
        reason: z.string().trim().max(500).optional().default(''),
        doctorName: z.string().trim().max(300).optional(),
        doctorSpecialty: z.string().trim().max(200).optional(),
        hospital: z.string().trim().max(300).optional(),
        city: z.string().trim().max(200).optional(),
        phone: z.string().trim().max(40).optional(),
      })
      .parse(req.body)

    const dtCheck = validateAppointmentDateTime(body.date, body.time)
    if (!dtCheck.ok) throw new HttpError(400, dtCheck.error || 'Choose a valid future appointment date and time.')

    if (body.phone) {
      const ph = validatePhoneNumber(body.phone, { required: false, label: 'Contact phone' })
      if (!ph.ok) throw new HttpError(400, ph.error || 'Enter a valid contact phone number.')
      body.phone = ph.normalized
    }

    const doctor = await Doctor.findOne({ slug: body.doctorId, isActive: true }).lean()
    if (!doctor && !body.doctorName) {
      throw new HttpError(404, 'Selected doctor not found.')
    }

    const resolvedName = (doctor?.name || body.doctorName!).slice(0, 160)
    const resolvedSpecialty = (doctor?.specialty || body.doctorSpecialty || 'Specialist').slice(0, 120)
    const resolvedHospital = (doctor?.hospital || body.hospital || resolvedName).slice(0, 200)
    const resolvedCity = (doctor?.city || body.city || 'India').slice(0, 120)
    const resolvedSlug = doctor?.slug || body.doctorId

    const refCode = `HLX-${crypto.randomBytes(3).toString('hex').toUpperCase()}`

    const appt = await Appointment.create({
      userId: req.user!.id,
      ...(doctor ? { doctorId: doctor._id } : {}),
      doctorSlug: resolvedSlug,
      doctorName: resolvedName,
      doctorSpecialty: resolvedSpecialty,
      hospital: resolvedHospital,
      city: resolvedCity,
      ...(body.phone ? { phone: body.phone } : {}),
      date: body.date,
      time: body.time,
      mode: body.mode,
      reason: body.reason,
      status: 'requested',
      referenceCode: refCode,
    })

    await Notification.create({
      userId: req.user!.id,
      type: 'appointment',
      title: `Appointment request submitted (${refCode})`.slice(0, 155),
      body: `Requested ${body.mode} consultation with ${resolvedName} on ${body.date} at ${body.time}.`.slice(0, 390),
      href: '/doctors',
    }).catch(() => {})

    const whatsappResult = await sendAppointmentConfirmationWhatsApp({
      userId: req.user!.id,
      doctorName: resolvedName,
      hospital: resolvedHospital,
      date: body.date,
      time: body.time,
      mode: body.mode,
      referenceCode: refCode,
      status: 'requested',
    }).catch((err) => ({
      sent: false,
      status: 'failed' as const,
      error: err instanceof Error ? err.message : 'WhatsApp notification failed.',
    }))

    res.status(201).json({
      appointment: {
        id: appt._id.toString(),
        doctorId: appt.doctorSlug,
        doctorName: appt.doctorName,
        doctorSpecialty: appt.doctorSpecialty,
        hospital: appt.hospital,
        city: appt.city,
        date: appt.date,
        time: appt.time,
        mode: appt.mode,
        reason: appt.reason,
        status: appt.status,
        referenceCode: appt.referenceCode,
      },
      whatsapp: whatsappResult,
    })
  } catch (err) {
    next(err)
  }
})

router.patch('/appointments/:id', requireAuth, async (req, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(['requested', 'rescheduled', 'cancelled']).optional(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
        mode: z.enum(['In-clinic', 'Video']).optional(),
      })
      .parse(req.body)

    const appt = await Appointment.findOne({ _id: req.params.id, userId: req.user!.id })
    if (!appt) throw new HttpError(404, 'Appointment not found.')

    if (body.date || body.time) {
      const dtCheck = validateAppointmentDateTime(body.date || appt.date, body.time || appt.time)
      if (!dtCheck.ok) throw new HttpError(400, dtCheck.error || 'Choose a valid future appointment date and time.')
    }

    if (body.date) appt.date = body.date
    if (body.time) appt.time = body.time
    if (body.mode) appt.mode = body.mode
    if (body.status) appt.status = body.status
    else if (body.date || body.time) appt.status = 'rescheduled'

    await appt.save()

    const whatsappResult = await sendAppointmentConfirmationWhatsApp({
      userId: req.user!.id,
      doctorName: appt.doctorName,
      hospital: appt.hospital,
      date: appt.date,
      time: appt.time,
      mode: appt.mode,
      referenceCode: appt.referenceCode,
      status: appt.status,
    }).catch((err) => ({
      sent: false,
      status: 'failed' as const,
      error: err instanceof Error ? err.message : 'WhatsApp notification failed.',
    }))

    res.json({
      appointment: {
        id: appt._id.toString(),
        doctorId: appt.doctorSlug,
        doctorName: appt.doctorName,
        doctorSpecialty: appt.doctorSpecialty,
        hospital: appt.hospital,
        city: appt.city,
        date: appt.date,
        time: appt.time,
        mode: appt.mode,
        reason: appt.reason,
        status: appt.status,
        referenceCode: appt.referenceCode,
      },
      whatsapp: whatsappResult,
    })
  } catch (err) {
    next(err)
  }
})

export default router
