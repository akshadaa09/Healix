import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import bcrypt from 'bcryptjs'
import { Router } from 'express'
import { z } from 'zod'
import { env } from '../config/env'
import { requireAuth, requireRole, setAuthCookie, signAuthToken } from '../middleware/auth'
import { HttpError } from '../middleware/errorHandler'
import { authRateLimiter } from '../middleware/rateLimit'
import { uploadMedicalDocument, validateUploadedBinary } from '../middleware/upload'
import {
  validateEmail,
  validateMedicalRegNo,
  validatePassword,
  validatePersonName,
  validatePhoneNumber,
} from '../../lib/validation'
import { Appointment, Doctor } from '../models/Doctor'
import { HealthReading } from '../models/HealthReading'
import { Medicine, PrescriptionDocument } from '../models/Medicine'
import { ClinicalReportReview } from '../models/PortalData'
import { SymptomAssessment } from '../models/SymptomAssessment'
import { User } from '../models/User'
import { UserProfile } from '../models/UserProfile'
import { Notification } from '../models/WellnessProgress'

const router = Router()

const DB_TO_UI_STATUS: Record<string, 'Pending' | 'Confirmed' | 'In Consultation' | 'Completed' | 'Rescheduled' | 'Cancelled'> = {
  requested: 'Pending',
  confirmed: 'Confirmed',
  in_consultation: 'In Consultation',
  completed: 'Completed',
  rescheduled: 'Rescheduled',
  cancelled: 'Cancelled',
}

const UI_TO_DB_STATUS: Record<string, 'requested' | 'confirmed' | 'in_consultation' | 'completed' | 'rescheduled' | 'cancelled'> = {
  Pending: 'requested',
  Confirmed: 'confirmed',
  'In Consultation': 'in_consultation',
  Completed: 'completed',
  Rescheduled: 'rescheduled',
  Cancelled: 'cancelled',
  requested: 'requested',
  confirmed: 'confirmed',
  in_consultation: 'in_consultation',
  completed: 'completed',
  rescheduled: 'rescheduled',
  cancelled: 'cancelled',
}

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').toLowerCase(),
  password: z.string().min(1, 'Please enter your password.'),
})

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Please enter your full name.').max(120),
  email: z.string().trim().email('Please enter a valid email address.').toLowerCase(),
  regId: z.string().trim().min(4, 'Enter your Medical Council Registration ID.').max(60),
  specialty: z.string().trim().min(2, 'Enter your specialization.').max(80),
  qualifications: z.string().trim().max(160).optional().default(''),
  experience: z.coerce.number().int().min(0, 'Experience must be 0–75 years.').max(75, 'Experience must be 0–75 years.').optional().default(1),
  hospital: z.string().trim().max(120).optional().default('HEALIX Partner Clinic'),
  city: z.string().trim().max(80).optional().default('Pune'),
  phone: z.string().trim().max(30).optional().default(''),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
})

function serializeDoctorAccount(user: {
  _id: { toString(): string }
  name: string
  email?: string
  role: string
  doctorSlug?: string
  regId?: string
}, doc?: {
  specialty?: string
  hospital?: string
  city?: string
  regId?: string
  qualifications?: string
  experience?: number
  certificateName?: string
  verificationStatus?: string
  isActive?: boolean
} | null) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email || '',
    role: user.role,
    doctorSlug: user.doctorSlug || '',
    regId: doc?.regId || user.regId || 'NMC-PENDING',
    specialty: doc?.specialty || 'General Medicine',
    qualifications: doc?.qualifications || '',
    experience: doc?.experience ?? 0,
    certificateName: doc?.certificateName || '',
    hospital: doc?.hospital || 'HEALIX Partner Clinic',
    city: doc?.city || 'India',
    verificationStatus: doc?.verificationStatus || 'pending',
    isActive: Boolean(doc?.isActive),
  }
}

router.post('/auth/login', authRateLimiter, async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body)
    const user = await User.findOne({ email: body.email }).select('+passwordHash')
    if (!user || !user.passwordHash) {
      throw new HttpError(401, 'Invalid email or password.')
    }
    if (user.role !== 'doctor' && user.role !== 'admin') {
      throw new HttpError(403, 'This email belongs to a patient account. Please sign in through the Patient Portal or create a Doctor account.')
    }
    if (user.status === 'suspended') {
      throw new HttpError(403, 'This doctor account has been suspended by an administrator.')
    }

    const valid = await bcrypt.compare(body.password, user.passwordHash)
    if (!valid) {
      throw new HttpError(401, 'Invalid email or password.')
    }

    user.lastLoginAt = new Date()
    await user.save()

    const doc = await Doctor.findOne({
      $or: [{ ownerUserId: user._id }, ...(user.doctorSlug ? [{ slug: user.doctorSlug }] : [])],
    }).lean()

    const token = signAuthToken({ id: user._id.toString(), email: user.email, role: user.role }, true)
    setAuthCookie(res, token, true)

    res.json({
      token,
      doctor: serializeDoctorAccount(user, doc),
    })
  } catch (err) {
    next(err)
  }
})

router.post('/auth/register', authRateLimiter, async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body)
    const nameCheck = validatePersonName(body.name, { label: 'Doctor name', required: true, allowTitlePrefix: true })
    if (!nameCheck.ok) throw new HttpError(400, nameCheck.error || 'Enter a valid doctor name.')

    const emailCheck = validateEmail(body.email, { required: true })
    if (!emailCheck.ok) throw new HttpError(400, emailCheck.error || 'Enter a valid email address.')

    const regCheck = validateMedicalRegNo(body.regId)
    if (!regCheck.ok) throw new HttpError(400, regCheck.error || 'Enter a valid Medical Council Registration ID.')

    if (!/\p{L}/u.test(body.specialty)) {
      throw new HttpError(400, 'Enter a valid specialization (letters required).')
    }
    if (body.qualifications && !/\p{L}/u.test(body.qualifications)) {
      throw new HttpError(400, 'Enter valid medical qualifications (e.g. MBBS, MD).')
    }

    let normalizedPhone = ''
    if (body.phone) {
      const ph = validatePhoneNumber(body.phone, { required: false, label: 'Contact number' })
      if (!ph.ok) throw new HttpError(400, ph.error || 'Enter a valid phone number.')
      normalizedPhone = ph.normalized || ''
    }

    const passCheck = validatePassword(body.password)
    if (!passCheck.ok) throw new HttpError(400, passCheck.error || 'Enter a stronger password.')

    const cleanEmail = emailCheck.normalized!
    const exists = await User.findOne({ email: cleanEmail }).lean()
    if (exists) {
      throw new HttpError(409, 'An account with this email already exists. Please sign in.')
    }

    const cleanName = nameCheck.normalized!
    const displayName = /^Dr\.?\s+/i.test(cleanName) ? cleanName : `Dr. ${cleanName}`
    const slug = `doc-${crypto.randomBytes(4).toString('hex')}`
    const passwordHash = await bcrypt.hash(body.password, 10)

    const user = await User.create({
      name: displayName,
      email: cleanEmail,
      phoneNumber: normalizedPhone || undefined,
      passwordHash,
      role: 'doctor',
      status: 'active',
      doctorSlug: slug,
      regId: regCheck.normalized!,
      lastLoginAt: new Date(),
    })

    const doc = await Doctor.create({
      slug,
      name: displayName,
      specialty: body.specialty,
      qualifications: body.qualifications || undefined,
      experience: body.experience,
      rating: 5.0,
      languages: ['English', 'Hindi'],
      fee: 500,
      hospital: body.hospital || 'HEALIX Partner Clinic',
      city: body.city || 'Pune',
      phone: normalizedPhone || undefined,
      bio: `${body.specialty} practitioner${body.qualifications ? ` (${body.qualifications})` : ''} registered through the HEALIX Doctor Portal.`,
      slots: ['10:00', '11:30', '16:00', '18:00'],
      regId: regCheck.normalized!,
      verificationStatus: 'pending',
      ownerUserId: user._id,
      isActive: false, // Activated in Patient directory once Admin verifies NMC credentials
    })

    await UserProfile.create({
      userId: user._id,
      fullName: displayName,
      email: cleanEmail,
      phone: normalizedPhone,
      location: body.city || 'Pune',
      onboarded: true,
    })

    const token = signAuthToken({ id: user._id.toString(), email: user.email, role: 'doctor' }, true)
    setAuthCookie(res, token, true)

    res.status(201).json({
      token,
      doctor: serializeDoctorAccount(user, doc),
    })
  } catch (err) {
    next(err)
  }
})

router.post(
  '/certificates',
  requireAuth,
  requireRole('doctor', 'admin'),
  uploadMedicalDocument.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) {
        throw new HttpError(400, 'Please upload a valid PDF, PNG, or JPG medical registration certificate (max 10 MB).')
      }
      const binCheck = validateUploadedBinary(req.file.path, req.file.mimetype)
      if (!binCheck.ok) throw new HttpError(400, binCheck.error || 'Unreadable certificate file.')
      const user = await User.findById(req.user!.id).lean()
      const doc = await Doctor.findOneAndUpdate(
        {
          $or: [{ ownerUserId: req.user!.id }, ...(user?.doctorSlug ? [{ slug: user.doctorSlug }] : [])],
        },
        {
          $set: {
            certificateName: req.file.originalname,
            certificateStoredFilename: req.file.filename,
            certificateMimeType: req.file.mimetype,
          },
        },
        { returnDocument: 'after' },
      ).lean()
      if (!doc) throw new HttpError(404, 'Doctor profile not found.')
      res.status(201).json({
        ok: true,
        certificateName: doc.certificateName,
      })
    } catch (err) {
      next(err)
    }
  },
)

router.get('/workspace', requireAuth, requireRole('doctor', 'admin'), async (req, res, next) => {
  try {
    const user = await User.findById(req.user!.id).lean()
    if (!user) throw new HttpError(404, 'Doctor account not found.')

    const doc = await Doctor.findOne({
      $or: [{ ownerUserId: user._id }, ...(user.doctorSlug ? [{ slug: user.doctorSlug }] : [])],
    }).lean()

    // Query real appointments for this clinician (or all clinic appointments if doctor matches seeded clinic / newly registered without bookings yet show clinic overview)
    const ownSlug = doc?.slug || user.doctorSlug
    const ownAppointments = ownSlug
      ? await Appointment.find({ doctorSlug: ownSlug }).sort({ date: -1, time: -1 }).limit(80).lean()
      : []
    const appointments =
      ownAppointments.length > 0
        ? ownAppointments
        : await Appointment.find({}).sort({ date: -1, time: -1 }).limit(80).lean()

    const apptPatientIds = Array.from(new Set(appointments.map((a) => a.userId.toString())))
    const consentedProfiles = await UserProfile.find({
      $or: [
        { userId: { $in: apptPatientIds } },
        { 'consent.healthDataGranted': true },
      ],
    })
      .sort({ updatedAt: -1 })
      .limit(50)
      .lean()

    const allPatientUserIds = Array.from(
      new Set([
        ...apptPatientIds,
        ...consentedProfiles.map((p) => p.userId.toString()),
      ]),
    )

    const [patientUsers, patientProfiles, patientReadings, patientMeds, patientPrescriptions, patientSymptoms, savedReviews] =
      await Promise.all([
        User.find({ _id: { $in: allPatientUserIds }, role: 'user' }).select('_id name email phoneNumber').lean(),
        UserProfile.find({ userId: { $in: allPatientUserIds } }).lean(),
        HealthReading.find({ userId: { $in: allPatientUserIds } }).sort({ measuredAt: -1 }).limit(120).lean(),
        Medicine.find({ userId: { $in: allPatientUserIds } }).lean(),
        PrescriptionDocument.find({ userId: { $in: allPatientUserIds } }).sort({ uploadedAt: -1 }).limit(60).lean(),
        SymptomAssessment.find({ userId: { $in: allPatientUserIds } }).sort({ createdAt: -1 }).limit(40).lean(),
        ClinicalReportReview.find({ patientUserId: { $in: allPatientUserIds } }).lean(),
      ])

    const userMap = new Map(patientUsers.map((u) => [u._id.toString(), u]))
    const profileMap = new Map(patientProfiles.map((p) => [p.userId.toString(), p]))
    const reviewMap = new Map(savedReviews.map((r) => [r.reportKey, r]))

    const mappedRequests = appointments.map((a) => {
      const uid = a.userId.toString()
      const prof = profileMap.get(uid)
      const usr = userMap.get(uid)
      const ageGenderParts = [prof?.age ? `${prof.age} yrs` : '', prof?.gender && prof.gender !== 'Prefer not to say' ? prof.gender : ''].filter(Boolean)
      return {
        id: a._id.toString(),
        referenceCode: a.referenceCode,
        patientUserId: uid,
        patientName: prof?.fullName || usr?.name || 'Healix Patient',
        ageGender: ageGenderParts.join(' · ') || 'Adult Patient',
        city: prof?.location || a.city || 'India',
        requestedSlot: `${a.date} · ${a.time}`,
        date: a.date,
        time: a.time,
        mode: a.mode,
        reason: a.reason || `${a.doctorSpecialty} consultation`,
        doctorName: a.doctorName,
        doctorNote: a.doctorNote || '',
        status: DB_TO_UI_STATUS[a.status] || 'Pending',
      }
    })

    // Build real clinical reports from uploaded prescriptions, lab readings & symptom assessments
    const reports: Array<{
      id: string
      reportKey: string
      patientUserId: string
      patientName: string
      reportTitle: string
      reportType: 'Lab Report' | 'Prescription' | 'Vitals Summary'
      sharedOn: string
      keyHighlights: string[]
      reviewed: boolean
      doctorNote: string
      downloadId?: string
    }> = []

    for (const p of patientPrescriptions) {
      const uid = p.userId.toString()
      const prof = profileMap.get(uid)
      const usr = userMap.get(uid)
      if (!prof?.consent?.healthDataGranted && !apptPatientIds.includes(uid)) continue
      const reportKey = `rx:${p._id.toString()}`
      const rev = reviewMap.get(reportKey)
      reports.push({
        id: p._id.toString(),
        reportKey,
        patientUserId: uid,
        patientName: prof?.fullName || usr?.name || 'Healix Patient',
        reportTitle: p.originalName,
        reportType: p.category === 'report' ? 'Lab Report' : 'Prescription',
        sharedOn: p.uploadedAt.toISOString().slice(0, 10),
        keyHighlights: [
          p.category === 'report' ? 'Uploaded Medical Report' : 'Uploaded Prescription',
          p.mimeType,
          prof?.bloodGroup ? `Blood Group: ${prof.bloodGroup}` : 'Patient consented file',
        ],
        reviewed: Boolean(rev?.reviewed),
        doctorNote: rev?.doctorNote || '',
        downloadId: p._id.toString(),
      })
    }

    for (const s of patientSymptoms) {
      const uid = s.userId.toString()
      const prof = profileMap.get(uid)
      const usr = userMap.get(uid)
      if (!prof?.consent?.healthDataGranted && !apptPatientIds.includes(uid)) continue
      const reportKey = `sym:${s._id.toString()}`
      const rev = reviewMap.get(reportKey)
      reports.push({
        id: s._id.toString(),
        reportKey,
        patientUserId: uid,
        patientName: prof?.fullName || usr?.name || 'Healix Patient',
        reportTitle: `Symptom Summary · ${(s.regions || []).slice(0, 2).join(', ') || 'General'}`,
        reportType: 'Vitals Summary',
        sharedOn: s.createdAt.toISOString().slice(0, 10),
        keyHighlights: [
          `Severity: ${s.severity}`,
          s.duration ? `Duration: ${s.duration}` : 'Symptom Check',
          ...(s.symptoms || []).slice(0, 2),
        ],
        reviewed: Boolean(rev?.reviewed),
        doctorNote: rev?.doctorNote || '',
      })
    }

    // Build patient roster from real MongoDB patient records
    const patients = patientUsers.map((u) => {
      const uid = u._id.toString()
      const prof = profileMap.get(uid)
      const meds = patientMeds.filter((m) => m.userId.toString() === uid)
      const reads = patientReadings.filter((r) => r.userId.toString() === uid)
      const appts = mappedRequests.filter((a) => a.patientUserId === uid)
      const bpRead = reads.find((r) => r.type === 'bp')
      const sugarRead = reads.find((r) => r.type === 'sugar')
      const ageGender = [prof?.age ? `${prof.age} yrs` : '', prof?.gender && prof.gender !== 'Prefer not to say' ? prof.gender : ''].filter(Boolean).join(' · ')
      const medStrings = meds.length
        ? meds.map((m) => `${m.name} (${m.dosage} · ${m.frequency || m.times.join(', ')})`)
        : prof?.medications && prof.medications !== 'none' && prof.medications !== 'later'
          ? [prof.medications]
          : ['No active medicines logged']

      return {
        id: uid,
        name: prof?.fullName || u.name,
        ageGender: ageGender || 'Patient',
        location: prof?.location || 'India',
        conditionFocus:
          (prof?.conditions && !['unknown', 'later', 'none'].includes(prof.conditions) ? prof.conditions : '') ||
          (prof?.goals?.[0] || 'General Wellness'),
        lastVisit: appts[0]?.date || reads[0]?.measuredAt?.toISOString().slice(0, 10) || 'Recent',
        bp: bpRead ? `${bpRead.value} ${bpRead.unit}` : prof?.bloodPressure || 'Not recorded',
        heartRate: prof?.heartRate ? `${prof.heartRate} bpm` : 'Not recorded',
        hba1cOrSugar: sugarRead ? `${sugarRead.value} ${sugarRead.unit}` : prof?.bloodSugar || 'Not recorded',
        activeMedicines: medStrings,
      }
    })

    // Aggregate weekday consultation counts from appointments
    const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    const dayCounts = new Map<string, { day: string; consults: number; video: number }>(
      ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => [d, { day: d, consults: 0, video: 0 }]),
    )
    for (const a of appointments) {
      const dt = new Date(`${a.date}T00:00:00Z`)
      const label = dayLabels[Number.isNaN(dt.getTime()) ? 1 : dt.getUTCDay()] || 'Mon'
      const bucket = dayCounts.get(label)
      if (bucket) {
        bucket.consults += 1
        if (a.mode === 'Video') bucket.video += 1
      }
    }

    res.json({
      doctor: serializeDoctorAccount(user, doc),
      requests: mappedRequests,
      reports,
      patients,
      weeklyConsultations: Array.from(dayCounts.values()),
    })
  } catch (err) {
    next(err)
  }
})

router.patch('/appointments/:id/status', requireAuth, requireRole('doctor', 'admin'), async (req, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum([
          'Pending',
          'Confirmed',
          'In Consultation',
          'Completed',
          'Rescheduled',
          'Cancelled',
          'requested',
          'confirmed',
          'in_consultation',
          'completed',
          'rescheduled',
          'cancelled',
        ]),
        doctorNote: z.string().trim().max(1000).optional(),
      })
      .parse(req.body)

    const nextDbStatus = UI_TO_DB_STATUS[body.status]
    const appt = await Appointment.findById(req.params.id)
    if (!appt) throw new HttpError(404, 'Appointment not found.')

    appt.status = nextDbStatus
    if (body.doctorNote !== undefined) {
      appt.doctorNote = body.doctorNote
    }
    await appt.save()

    const uiLabel = DB_TO_UI_STATUS[nextDbStatus] || body.status
    await Notification.create({
      userId: appt.userId,
      type: 'appointment',
      title: `Appointment ${uiLabel}: ${appt.doctorName}`,
      body: `Ref ${appt.referenceCode} (${appt.date} at ${appt.time}) updated to ${uiLabel}.`,
      href: '/doctors',
      dedupeKey: `appt-status:${appt._id.toString()}:${nextDbStatus}:${Date.now()}`,
    })

    res.json({
      ok: true,
      id: appt._id.toString(),
      status: uiLabel,
      doctorNote: appt.doctorNote || '',
    })
  } catch (err) {
    next(err)
  }
})

router.put('/reports/:reportKey/review', requireAuth, requireRole('doctor', 'admin'), async (req, res, next) => {
  try {
    const body = z
      .object({
        patientUserId: z.string().min(1),
        reviewed: z.boolean(),
        doctorNote: z.string().trim().max(1500).optional().default(''),
      })
      .parse(req.body)

    const reportKey = decodeURIComponent(String(req.params.reportKey || '')).trim()
    if (!reportKey) throw new HttpError(400, 'Invalid report identifier.')

    const saved = await ClinicalReportReview.findOneAndUpdate(
      { reportKey },
      {
        $set: {
          patientUserId: body.patientUserId,
          doctorUserId: req.user!.id,
          reviewed: body.reviewed,
          doctorNote: body.doctorNote,
          ...(body.reviewed ? { reviewedAt: new Date() } : {}),
        },
      },
      { upsert: true, returnDocument: 'after' },
    ).lean()

    res.json({
      ok: true,
      reportKey: saved.reportKey,
      reviewed: saved.reviewed,
      doctorNote: saved.doctorNote,
    })
  } catch (err) {
    next(err)
  }
})

router.get('/prescriptions/:id/download', requireAuth, requireRole('doctor', 'admin'), async (req, res, next) => {
  try {
    const doc = await PrescriptionDocument.findById(req.params.id).lean()
    if (!doc) throw new HttpError(404, 'Document not found.')

    const profile = await UserProfile.findOne({ userId: doc.userId }).lean()
    const hasAppt = await Appointment.exists({ userId: doc.userId })
    if (!profile?.consent?.healthDataGranted && !hasAppt) {
      throw new HttpError(403, 'Patient has not granted report access.')
    }

    const fullPath = path.resolve(env.UPLOAD_DIR, doc.storedFilename)
    if (!fs.existsSync(fullPath)) throw new HttpError(404, 'Stored file unavailable on server.')

    res.setHeader('Content-Type', doc.mimeType)
    res.setHeader('Content-Disposition', `attachment; filename="${doc.originalName.replace(/"/g, '')}"`)
    res.sendFile(fullPath)
  } catch (err) {
    next(err)
  }
})

export default router
