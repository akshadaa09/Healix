import { Router } from 'express'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth'
import { HttpError } from '../middleware/errorHandler'
import { HealthReading } from '../models/HealthReading'
import { User } from '../models/User'
import { UserProfile } from '../models/UserProfile'
import { Appointment } from '../models/Doctor'
import { Medicine, MedicineReminder, PrescriptionDocument } from '../models/Medicine'
import { ReminderRule } from '../models/PushNotification'
import { SavedScheme } from '../models/Scheme'
import { SymptomAssessment } from '../models/SymptomAssessment'
import { ActivityRecord, DietPlan, MealLog, SleepRecord, WaterIntake } from '../models/WellnessLogs'
import { BreathingSession } from '../models/WellnessLibrary'
import { WellnessProgress } from '../models/WellnessProgress'
import { awardPointsOnce, dateKey } from '../services/wellness'
import { buildPatientHealthReportPdf, buildTextSummaryPdfBuffer } from '../services/pdf'
import { generateDoctorReadySummary } from '../services/gemini'
import {
  parseCalendarDate,
  validateAddress,
  validateDobAndAge,
  validateEmail,
  validateHealthMetric,
  validatePersonName,
  validatePhoneNumber,
  validatePinCode,
  type HealthMetricKind,
} from '../../lib/validation'

const router = Router()

const LANG_ENUM = z.enum([
  'en',
  'hi',
  'as',
  'bn',
  'brx',
  'doi',
  'gu',
  'kn',
  'ks',
  'kok',
  'mai',
  'ml',
  'mni',
  'mr',
  'ne',
  'or',
  'pa',
  'sa',
  'sat',
  'sd',
  'ta',
  'te',
  'ur',
])

const SOUND_ENUM = z.enum(['soft-chime', 'water-drop', 'medical-beep', 'morning-bell'])

const profilePatchSchema = z.object({
  fullName: z.string().trim().max(120).optional(),
  dob: z.string().trim().max(20).optional(),
  age: z.string().trim().max(10).optional(),
  gender: z.enum(['', 'Prefer not to say', 'Female', 'Male', 'Non-binary', 'Other']).optional(),
  email: z.string().trim().max(160).optional(),
  address: z.string().trim().max(260).optional(),
  pinCode: z.string().trim().max(12).optional(),
  location: z.string().trim().max(160).optional(),
  language: z.string().trim().max(40).optional(),
  preferredLanguage: LANG_ENUM.optional(),
  height: z.string().trim().max(30).optional(),
  weight: z.string().trim().max(30).optional(),
  bloodGroup: z.string().trim().max(20).optional(),
  bloodPressure: z.string().trim().max(40).optional(),
  bloodSugar: z.string().trim().max(40).optional(),
  heartRate: z.string().trim().max(20).optional(),
  pulseRate: z.string().trim().max(20).optional(),
  bodyTemperature: z.string().trim().max(20).optional(),
  oxygenSaturation: z.string().trim().max(20).optional(),
  allergies: z.string().trim().max(300).optional(),
  conditions: z.string().trim().max(400).optional(),
  medications: z.string().trim().max(400).optional(),
  previousSurgeries: z.string().trim().max(400).optional(),
  food: z.string().trim().max(60).optional(),
  dietaryRestrictions: z.string().trim().max(300).optional(),
  sleepRoutine: z.string().trim().max(80).optional(),
  activityLevel: z.string().trim().max(60).optional(),
  waterIntake: z.string().trim().max(60).optional(),
  waterGoalGlasses: z.number().int().min(4).max(16).optional(),
  waterGlassMl: z.number().int().min(100).max(1000).optional(),
  fluidRestrictionEnabled: z.boolean().optional(),
  fluidRestrictionNote: z.string().trim().max(300).optional(),
  sleepScheduleBedtime: z.string().trim().max(10).optional(),
  sleepScheduleWakeTime: z.string().trim().max(10).optional(),
  quietHoursStart: z.string().trim().max(10).optional(),
  quietHoursEnd: z.string().trim().max(10).optional(),
  timezone: z.string().trim().max(60).optional(),
  phone: z.string().trim().max(30).optional(),
  emergencyContactName: z.string().trim().max(120).optional(),
  emergencyContactPhone: z.string().trim().max(30).optional(),
  emergencyContactRelation: z.string().trim().max(60).optional(),
  goals: z.array(z.string().max(80)).max(12).optional(),
  dietProfile: z
    .object({
      nutritionOnboarded: z.boolean().optional(),
      preferredCuisine: z.string().trim().max(80).optional(),
      budget: z.string().trim().max(40).optional(),
      dislikedFoods: z.string().trim().max(300).optional(),
    })
    .optional(),
  reminderSettings: z
    .object({
      hydrationEnabled: z.boolean().optional(),
      hydrationIntervalMin: z.number().int().min(30).max(240).optional(),
      hydrationStartTime: z.string().trim().regex(/^\d{2}:\d{2}$/).optional(),
      hydrationEndTime: z.string().trim().regex(/^\d{2}:\d{2}$/).optional(),
      hydrationSound: SOUND_ENUM.optional(),
      sleepBedtimeEnabled: z.boolean().optional(),
      sleepWakeEnabled: z.boolean().optional(),
      sleepSound: SOUND_ENUM.optional(),
      sleepWakeSound: SOUND_ENUM.optional(),
      medicineAlarmEnabled: z.boolean().optional(),
      medicineSound: SOUND_ENUM.optional(),
      speakAlerts: z.boolean().optional(),
      caregiverName: z.string().trim().max(120).optional(),
      caregiverPhone: z.string().trim().max(30).optional(),
      recurringVisits: z
        .array(
          z.object({
            id: z.string().min(1).max(60),
            title: z.string().trim().min(2).max(140),
            category: z.enum(['Vaccination', 'Dialysis / Kidney', 'Diagnostic Lab', 'Doctor Visit']),
            frequency: z.enum(['One-time', 'Weekly', 'Every 2 weeks', 'Monthly']),
            startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal('')).optional(),
            time: z.string().regex(/^\d{2}:\d{2}$/),
            clinic: z.string().trim().max(160).optional(),
            notes: z.string().trim().max(300).optional(),
            enabled: z.boolean(),
          }),
        )
        .max(40)
        .optional(),
    })
    .optional(),
  consent: z
    .object({
      healthDataGranted: z.boolean().optional(),
      aiContextGranted: z.boolean().optional(),
    })
    .optional(),
})

const readingSchema = z.object({
  type: z.enum(['blood_pressure', 'blood_glucose', 'weight', 'height', 'other']),
  label: z.string().trim().max(80).optional().default(''),
  value: z.string().trim().min(1, 'Please enter a reading value.').max(80),
  unit: z.string().trim().max(30).optional().default(''),
  measuredAt: z.string().optional(),
  source: z.enum(['self-reported', 'lab-report', 'clinic', 'device']).optional().default('self-reported'),
  notes: z.string().trim().max(300).optional().default(''),
})

router.use(requireAuth)

async function validateAndNormalizeProfilePatch(
  patch: z.infer<typeof profilePatchSchema>,
  userId: string,
  requireName = false,
): Promise<z.infer<typeof profilePatchSchema>> {
  const [existing, existingUser] = await Promise.all([
    UserProfile.findOne({ userId }).select('fullName dob age phone email').lean(),
    User.findById(userId).select('name email phoneNumber').lean(),
  ])

  const effectiveName = patch.fullName !== undefined ? patch.fullName : existing?.fullName || existingUser?.name || ''
  if (patch.fullName !== undefined || requireName) {
    const res = validatePersonName(effectiveName, { label: 'Full name', required: requireName })
    if (!res.ok) throw new HttpError(400, res.error || 'Enter a valid full name.')
    if (res.normalized !== undefined) patch.fullName = res.normalized
  }

  const effectiveEmail = patch.email !== undefined ? patch.email : existing?.email || existingUser?.email || ''
  if (requireName || (patch.email !== undefined && patch.email !== '')) {
    const em = validateEmail(effectiveEmail, { required: requireName })
    if (!em.ok) throw new HttpError(400, em.error || 'Enter a valid email address.')
    if (em.normalized) {
      patch.email = em.normalized
      const dup = await User.findOne({ email: em.normalized, _id: { $ne: userId } }).lean()
      if (dup) throw new HttpError(409, 'This email address is already registered to another account.')
    }
  }

  const effectivePhone = patch.phone !== undefined ? patch.phone : existing?.phone || existingUser?.phoneNumber || ''
  if (requireName || (patch.phone !== undefined && patch.phone !== '')) {
    const ph = validatePhoneNumber(effectivePhone, { required: requireName, label: 'Mobile number' })
    if (!ph.ok) throw new HttpError(400, ph.error || 'Enter a valid mobile number.')
    if (ph.normalized) {
      patch.phone = ph.normalized
      const dupPhone = await User.findOne({ phoneNumber: ph.normalized, _id: { $ne: userId } }).lean()
      if (dupPhone) throw new HttpError(409, 'This mobile number is already registered to another account.')
    }
  }

  if (patch.emergencyContactName !== undefined && patch.emergencyContactName !== '') {
    const ec = validatePersonName(patch.emergencyContactName, { label: 'Emergency contact name', required: false })
    if (!ec.ok) throw new HttpError(400, ec.error || 'Enter a valid emergency contact name.')
    patch.emergencyContactName = ec.normalized
  }

  if (patch.emergencyContactPhone !== undefined && patch.emergencyContactPhone !== '') {
    const ep = validatePhoneNumber(patch.emergencyContactPhone, { required: false, label: 'Emergency contact number' })
    if (!ep.ok) throw new HttpError(400, ep.error || 'Enter a valid emergency contact number.')
    patch.emergencyContactPhone = ep.normalized
  }

  if (patch.reminderSettings?.caregiverName) {
    const cg = validatePersonName(patch.reminderSettings.caregiverName, { label: 'Caregiver name', required: false })
    if (!cg.ok) throw new HttpError(400, cg.error || 'Enter a valid caregiver name.')
    patch.reminderSettings.caregiverName = cg.normalized
  }

  if (patch.reminderSettings?.caregiverPhone) {
    const cgp = validatePhoneNumber(patch.reminderSettings.caregiverPhone, { required: false, label: 'Caregiver mobile number' })
    if (!cgp.ok) throw new HttpError(400, cgp.error || 'Enter a valid caregiver mobile number.')
    patch.reminderSettings.caregiverPhone = cgp.normalized
  }

  if (patch.address !== undefined && patch.address !== '') {
    const addr = validateAddress(patch.address, false)
    if (!addr.ok) throw new HttpError(400, addr.error || 'Enter a valid address.')
    patch.address = addr.normalized
  }

  if (patch.pinCode !== undefined && patch.pinCode !== '') {
    const pin = validatePinCode(patch.pinCode, false)
    if (!pin.ok) throw new HttpError(400, pin.error || 'Enter a valid 6-digit PIN code.')
    patch.pinCode = pin.normalized
  }

  const effectiveDob = patch.dob !== undefined ? patch.dob : existing?.dob || ''
  const effectiveAge = patch.age !== undefined ? patch.age : existing?.age || ''
  if (requireName) {
    if (!String(effectiveDob || '').trim()) {
      throw new HttpError(400, 'Date of Birth is required.')
    }
    if (!String(effectiveAge || '').trim()) {
      throw new HttpError(400, 'Age is required.')
    }
  }
  const dobCheck = validateDobAndAge(effectiveDob, effectiveAge)
  if (!dobCheck.ok) {
    throw new HttpError(400, dobCheck.dobError || dobCheck.ageError || 'Invalid Date of Birth or Age.')
  }
  if (requireName) {
    patch.dob = String(effectiveDob).trim()
    patch.age = String(effectiveAge).trim()
  }

  const metricKeys: HealthMetricKind[] = [
    'height',
    'weight',
    'bloodPressure',
    'bloodSugar',
    'heartRate',
    'pulseRate',
    'bodyTemperature',
    'oxygenSaturation',
  ]
  for (const key of metricKeys) {
    const val = patch[key]
    if (typeof val === 'string' && val.trim()) {
      const m = validateHealthMetric(key, val)
      if (!m.ok) throw new HttpError(400, m.error || `Invalid ${key} value.`)
    }
  }

  return patch
}

router.put('/', async (req, res, next) => {
  try {
    const userId = req.user!.id
    const patch = await validateAndNormalizeProfilePatch(profilePatchSchema.parse(req.body), userId, false)

    const updateObj: Record<string, unknown> = { ...patch }
    if (patch.dietProfile) {
      delete updateObj.dietProfile
      if (patch.dietProfile.nutritionOnboarded !== undefined) {
        updateObj['dietProfile.nutritionOnboarded'] = patch.dietProfile.nutritionOnboarded
      }
      if (patch.dietProfile.preferredCuisine !== undefined) {
        updateObj['dietProfile.preferredCuisine'] = patch.dietProfile.preferredCuisine
      }
      if (patch.dietProfile.budget !== undefined) {
        updateObj['dietProfile.budget'] = patch.dietProfile.budget
      }
      if (patch.dietProfile.dislikedFoods !== undefined) {
        updateObj['dietProfile.dislikedFoods'] = patch.dietProfile.dislikedFoods
      }
    }
    if (patch.reminderSettings) {
      delete updateObj.reminderSettings
      for (const [k, v] of Object.entries(patch.reminderSettings)) {
        if (v !== undefined) {
          updateObj[`reminderSettings.${k}`] = v
        }
      }
    }
    if (patch.consent) {
      delete updateObj.consent
      if (patch.consent.healthDataGranted !== undefined) {
        updateObj['consent.healthDataGranted'] = patch.consent.healthDataGranted
        if (patch.consent.healthDataGranted) updateObj['consent.consentedAt'] = new Date()
      }
      if (patch.consent.aiContextGranted !== undefined) {
        updateObj['consent.aiContextGranted'] = patch.consent.aiContextGranted
      }
    }

    const profile = await UserProfile.findOneAndUpdate(
      { userId },
      { $set: updateObj },
      { new: true, upsert: true },
    ).lean()

    // Synchronize ReminderRule records in MongoDB so Notification Centre & scheduler match profile reminderSettings
    if (patch.reminderSettings || patch.sleepScheduleBedtime || patch.sleepScheduleWakeTime) {
      const rs = profile?.reminderSettings
      const tz = profile?.timezone || 'Asia/Kolkata'
      const ops: Promise<unknown>[] = []
      if (patch.reminderSettings?.hydrationEnabled !== undefined || patch.reminderSettings?.hydrationStartTime || patch.reminderSettings?.hydrationIntervalMin) {
        ops.push(
          ReminderRule.findOneAndUpdate(
            { userId, category: 'hydration', title: 'Water intake reminder' },
            {
              $set: {
                enabled: Boolean(rs?.hydrationEnabled),
                time: rs?.hydrationStartTime || '08:00',
                body: `Every ${rs?.hydrationIntervalMin || 90} minutes — drink a glass of water`,
                timezone: tz,
              },
            },
            { upsert: true },
          ),
        )
      }
      if (patch.reminderSettings?.sleepBedtimeEnabled !== undefined || patch.sleepScheduleBedtime !== undefined) {
        const bedTime = profile?.sleepScheduleBedtime || '22:00'
        ops.push(
          ReminderRule.findOneAndUpdate(
            { userId, category: 'sleep', title: 'Bedtime sleep reminder' },
            {
              $set: {
                enabled: Boolean(rs?.sleepBedtimeEnabled),
                time: bedTime,
                body: `Bedtime wind-down scheduled for ${bedTime}`,
                timezone: tz,
              },
            },
            { upsert: true },
          ),
        )
      }
      if (patch.reminderSettings?.sleepWakeEnabled !== undefined || patch.sleepScheduleWakeTime !== undefined) {
        const wakeTime = profile?.sleepScheduleWakeTime || '06:00'
        ops.push(
          ReminderRule.findOneAndUpdate(
            { userId, category: 'sleep', title: 'Early wake-up alarm' },
            {
              $set: {
                enabled: Boolean(rs?.sleepWakeEnabled),
                time: wakeTime,
                body: `Early wake-up alarm scheduled for ${wakeTime}`,
                timezone: tz,
              },
            },
            { upsert: true },
          ),
        )
      }
      await Promise.all(ops).catch(() => {})
    }

    if (patch.fullName) {
      await User.updateOne({ _id: userId }, { $set: { name: patch.fullName } })
    }
    if (patch.phone) {
      const currentUser = await User.findById(userId).select('phoneNumber').lean()
      if (currentUser && currentUser.phoneNumber !== patch.phone) {
        await User.updateOne(
          { _id: userId },
          { $set: { phoneNumber: patch.phone, phoneVerified: false } },
        ).catch(() => {})
      }
    }
    if (patch.email) {
      const currentUser = await User.findById(userId).select('email').lean()
      if (currentUser && currentUser.email !== patch.email) {
        await User.updateOne(
          { _id: userId },
          { $set: { email: patch.email, emailVerified: false } },
        ).catch(() => {})
      }
    }

    res.json({ profile })
  } catch (err) {
    next(err)
  }
})

router.post('/onboarding', async (req, res, next) => {
  try {
    const userId = req.user!.id
    const body = await validateAndNormalizeProfilePatch(profilePatchSchema.parse(req.body), userId, true)

    const updateObj: Record<string, unknown> = {
      ...body,
      onboarded: true,
    }
    delete updateObj.consent

    const hasSensitiveMedical = [
      body.bloodGroup,
      body.bloodPressure,
      body.bloodSugar,
      body.allergies,
      body.conditions,
      body.medications,
      body.previousSurgeries,
    ].some((v) => v && v !== 'unknown' && v !== 'later')

    if (hasSensitiveMedical && body.consent?.healthDataGranted === false) {
      throw new HttpError(400, 'Please confirm your consent before storing sensitive medical details, or mark them as "Add later".')
    }

    if (body.consent) {
      updateObj['consent.healthDataGranted'] = Boolean(body.consent.healthDataGranted)
      updateObj['consent.aiContextGranted'] = body.consent.aiContextGranted ?? true
      if (body.consent.healthDataGranted) updateObj['consent.consentedAt'] = new Date()
    }

    const profile = await UserProfile.findOneAndUpdate(
      { userId },
      { $set: updateObj },
      { new: true, upsert: true },
    ).lean()

    const userPatch: Record<string, unknown> = { name: (body.fullName || '').trim() }
    const currentUser = await User.findById(userId).select('email phoneNumber').lean()
    if (body.email && currentUser && currentUser.email !== body.email) {
      userPatch.email = body.email
      userPatch.emailVerified = false
    }
    if (body.phone && currentUser && currentUser.phoneNumber !== body.phone) {
      userPatch.phoneNumber = body.phone
      userPatch.phoneVerified = false
    }
    await User.updateOne({ _id: userId }, { $set: userPatch })

    // Record initial baseline health readings with date & source when provided
    const readingOps: Promise<unknown>[] = []
    const now = new Date()
    if (body.bloodPressure && !['unknown', 'later'].includes(body.bloodPressure)) {
      readingOps.push(
        HealthReading.create({
          userId,
          type: 'blood_pressure',
          label: 'Onboarding baseline',
          value: body.bloodPressure,
          unit: 'mmHg',
          measuredAt: now,
          source: 'self-reported',
        }),
      )
    }
    if (body.bloodSugar && !['unknown', 'later'].includes(body.bloodSugar)) {
      readingOps.push(
        HealthReading.create({
          userId,
          type: 'blood_glucose',
          label: 'Onboarding baseline',
          value: body.bloodSugar,
          unit: 'mg/dL',
          measuredAt: now,
          source: 'self-reported',
        }),
      )
    }
    if (body.weight && !['unknown', 'later'].includes(body.weight)) {
      readingOps.push(
        HealthReading.create({
          userId,
          type: 'weight',
          label: 'Onboarding baseline',
          value: body.weight,
          unit: 'kg',
          measuredAt: now,
          source: 'self-reported',
        }),
      )
    }
    await Promise.all(readingOps)
    await awardPointsOnce(userId, 'onboarding', 'Completed your health profile', 50, dateKey())

    res.json({ ok: true, profile })
  } catch (err) {
    next(err)
  }
})

router.delete('/health-data', async (req, res, next) => {
  try {
    const userId = req.user!.id
    await Promise.all([
      UserProfile.updateOne(
        { userId },
        {
          $set: {
            bloodGroup: '',
            bloodPressure: '',
            bloodSugar: '',
            allergies: '',
            conditions: '',
            medications: '',
            previousSurgeries: '',
            'consent.healthDataGranted': false,
            'consent.aiContextGranted': false,
          },
        },
      ),
      HealthReading.deleteMany({ userId }),
    ])
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

router.get('/readings', async (req, res, next) => {
  try {
    const readings = await HealthReading.find({ userId: req.user!.id }).sort({ measuredAt: -1 }).limit(100).lean()
    res.json({
      readings: readings.map((r) => ({
        id: r._id.toString(),
        type: r.type,
        label: r.label,
        value: r.value,
        unit: r.unit,
        measuredAt: r.measuredAt.toISOString(),
        source: r.source,
        notes: r.notes,
      })),
    })
  } catch (err) {
    next(err)
  }
})

router.post('/readings', async (req, res, next) => {
  try {
    const body = readingSchema.parse(req.body)
    const metricMap: Partial<Record<typeof body.type, HealthMetricKind>> = {
      blood_pressure: 'bloodPressure',
      blood_glucose: 'bloodSugar',
      weight: 'weight',
      height: 'height',
    }
    const kind = metricMap[body.type]
    if (kind) {
      const check = validateHealthMetric(kind, body.value)
      if (!check.ok) throw new HttpError(400, check.error || 'Invalid measurement value.')
    }
    let measuredDate = new Date()
    if (body.measuredAt) {
      const parsed = /^\d{4}-\d{2}-\d{2}$/.test(body.measuredAt) ? parseCalendarDate(body.measuredAt) : new Date(body.measuredAt)
      if (!parsed || Number.isNaN(parsed.getTime())) {
        throw new HttpError(400, 'Invalid measurement date.')
      }
      if (parsed.getTime() > Date.now() + 86400000) {
        throw new HttpError(400, 'Measurement date cannot be in the future.')
      }
      measuredDate = parsed
    }

    const reading = await HealthReading.create({
      userId: req.user!.id,
      type: body.type,
      label: body.label,
      value: body.value,
      unit: body.unit,
      measuredAt: measuredDate,
      source: body.source,
      notes: body.notes,
    })

    // Sync latest reading back to summary profile fields
    const profileSync: Record<string, string> = {}
    if (body.type === 'blood_pressure') profileSync.bloodPressure = body.value
    if (body.type === 'blood_glucose') profileSync.bloodSugar = body.value
    if (body.type === 'weight') profileSync.weight = body.value
    if (body.type === 'height') profileSync.height = body.value
    if (Object.keys(profileSync).length) {
      await UserProfile.updateOne({ userId: req.user!.id }, { $set: profileSync })
    }

    res.status(201).json({
      reading: {
        id: reading._id.toString(),
        type: reading.type,
        label: reading.label,
        value: reading.value,
        unit: reading.unit,
        measuredAt: reading.measuredAt.toISOString(),
        source: reading.source,
        notes: reading.notes,
      },
    })
  } catch (err) {
    next(err)
  }
})

router.delete('/readings/:id', async (req, res, next) => {
  try {
    const deleted = await HealthReading.findOneAndDelete({ _id: req.params.id, userId: req.user!.id })
    if (!deleted) throw new HttpError(404, 'Health reading not found.')
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

async function gatherUserExportBundle(userId: string) {
  const [
    profile,
    readings,
    medicines,
    reminders,
    prescriptions,
    appointments,
    symptoms,
    waters,
    sleeps,
    activities,
    meals,
    dietPlans,
    breathing,
    savedSchemes,
    progress,
  ] = await Promise.all([
    UserProfile.findOne({ userId }).lean(),
    HealthReading.find({ userId }).sort({ measuredAt: -1 }).lean(),
    Medicine.find({ userId }).lean(),
    MedicineReminder.find({ userId }).lean(),
    PrescriptionDocument.find({ userId }).select('-storedFilename').sort({ createdAt: -1 }).lean(),
    Appointment.find({ userId }).sort({ date: -1 }).lean(),
    SymptomAssessment.find({ userId }).sort({ createdAt: -1 }).lean(),
    WaterIntake.find({ userId }).sort({ date: -1 }).lean(),
    SleepRecord.find({ userId }).sort({ date: -1 }).lean(),
    ActivityRecord.find({ userId }).sort({ date: -1 }).lean(),
    MealLog.find({ userId }).sort({ date: -1 }).lean(),
    DietPlan.find({ userId }).sort({ createdAt: -1 }).lean(),
    BreathingSession.find({ userId }).lean(),
    SavedScheme.find({ userId }).lean(),
    WellnessProgress.findOne({ userId }).lean(),
  ])

  return {
    exportedAt: new Date().toISOString(),
    profile,
    readings,
    medicines,
    reminders,
    prescriptions,
    appointments,
    symptoms,
    waters,
    sleeps,
    activities,
    meals,
    dietPlans,
    breathing,
    savedSchemes,
    progress,
  }
}

router.get('/export-pdf', async (req, res, next) => {
  try {
    const userId = req.user!.id
    const bundle = await gatherUserExportBundle(userId)
    const pdfBuffer = buildPatientHealthReportPdf({
      exportedAt: bundle.exportedAt,
      account: { id: userId, name: req.user!.name, email: req.user!.email },
      profile: bundle.profile as Record<string, unknown> | null,
      readings: bundle.readings as unknown as Array<Record<string, unknown>>,
      medicines: bundle.medicines as unknown as Array<Record<string, unknown>>,
      prescriptions: bundle.prescriptions as unknown as Array<Record<string, unknown>>,
      appointments: bundle.appointments as unknown as Array<Record<string, unknown>>,
      symptoms: bundle.symptoms as unknown as Array<Record<string, unknown>>,
      waters: bundle.waters as unknown as Array<Record<string, unknown>>,
      sleeps: bundle.sleeps as unknown as Array<Record<string, unknown>>,
      activities: bundle.activities as unknown as Array<Record<string, unknown>>,
      meals: bundle.meals as unknown as Array<Record<string, unknown>>,
      dietPlans: bundle.dietPlans as unknown as Array<Record<string, unknown>>,
      progress: bundle.progress as { points?: Array<{ points?: number }>; currentStreak?: number } | null,
    })

    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', 'attachment; filename="healix-overall-health-report.pdf"')
    res.send(pdfBuffer)
  } catch (err) {
    next(err)
  }
})

router.post('/summary-pdf', async (req, res, next) => {
  try {
    const body = z
      .object({
        title: z.string().trim().min(1).max(120).optional().default('Doctor-Ready Health Summary'),
        summary: z.string().trim().min(1, 'Summary text is required.').max(25000),
      })
      .parse(req.body)

    const profile = await UserProfile.findOne({ userId: req.user!.id }).lean()
    const pdfBuffer = buildTextSummaryPdfBuffer({
      title: body.title,
      patientName: String(profile?.fullName || req.user!.name || req.user!.email || 'Patient'),
      bodyText: body.summary,
    })

    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', 'attachment; filename="healix-doctor-summary.pdf"')
    res.send(pdfBuffer)
  } catch (err) {
    next(err)
  }
})

router.get('/export', async (req, res, next) => {
  try {
    const userId = req.user!.id
    const bundle = await gatherUserExportBundle(userId)

    if (String(req.query.format || '').toLowerCase() === 'pdf') {
      const pdfBuffer = buildPatientHealthReportPdf({
        exportedAt: bundle.exportedAt,
        account: { id: userId, name: req.user!.name, email: req.user!.email },
        profile: bundle.profile as Record<string, unknown> | null,
        readings: bundle.readings as unknown as Array<Record<string, unknown>>,
        medicines: bundle.medicines as unknown as Array<Record<string, unknown>>,
        prescriptions: bundle.prescriptions as unknown as Array<Record<string, unknown>>,
        appointments: bundle.appointments as unknown as Array<Record<string, unknown>>,
        symptoms: bundle.symptoms as unknown as Array<Record<string, unknown>>,
        waters: bundle.waters as unknown as Array<Record<string, unknown>>,
        sleeps: bundle.sleeps as unknown as Array<Record<string, unknown>>,
        activities: bundle.activities as unknown as Array<Record<string, unknown>>,
        meals: bundle.meals as unknown as Array<Record<string, unknown>>,
        dietPlans: bundle.dietPlans as unknown as Array<Record<string, unknown>>,
        progress: bundle.progress as { points?: Array<{ points?: number }>; currentStreak?: number } | null,
      })
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', 'attachment; filename="healix-overall-health-report.pdf"')
      res.send(pdfBuffer)
      return
    }

    res.setHeader('Content-Disposition', 'attachment; filename="healix-health-export.json"')
    res.json({
      exportedAt: bundle.exportedAt,
      account: { id: userId, name: req.user!.name, email: req.user!.email },
      profile: bundle.profile,
      healthReadings: bundle.readings,
      medicines: bundle.medicines,
      medicineReminders: bundle.reminders,
      prescriptions: bundle.prescriptions,
      appointments: bundle.appointments,
      symptomAssessments: bundle.symptoms,
      wellnessLogs: {
        waters: bundle.waters,
        sleeps: bundle.sleeps,
        activities: bundle.activities,
        meals: bundle.meals,
        dietPlans: bundle.dietPlans,
        breathingSessions: bundle.breathing,
      },
      savedSchemes: bundle.savedSchemes,
      wellnessProgress: bundle.progress,
    })
  } catch (err) {
    next(err)
  }
})

function flagReadingStatus(type: string, value: string): 'elevated' | 'low' | 'normal' {
  const txt = String(value || '').trim()
  if (type === 'blood_pressure') {
    const m = txt.match(/(\d{2,3})\s*\/\s*(\d{2,3})/)
    if (m) {
      const sys = Number(m[1])
      const dia = Number(m[2])
      if (sys >= 140 || dia >= 90) return 'elevated'
      if (sys < 90 || dia < 60) return 'low'
    }
  } else if (type === 'blood_sugar') {
    const num = parseFloat(txt)
    if (!Number.isNaN(num)) {
      if (num >= 140) return 'elevated'
      if (num < 70) return 'low'
    }
  } else if (type === 'heart_rate') {
    const num = parseFloat(txt)
    if (!Number.isNaN(num)) {
      if (num > 100) return 'elevated'
      if (num < 50) return 'low'
    }
  }
  return 'normal'
}

router.post('/summary', async (req, res, next) => {
  try {
    const body = z.object({ lang: LANG_ENUM.optional().default('en') }).parse(req.body || {})
    const userId = req.user!.id
    const [profile, readings, medicines, symptoms, prescriptions] = await Promise.all([
      UserProfile.findOne({ userId }).lean(),
      HealthReading.find({ userId }).sort({ measuredAt: -1 }).limit(15).lean(),
      Medicine.find({ userId }).lean(),
      SymptomAssessment.find({ userId }).sort({ createdAt: -1 }).limit(10).lean(),
      PrescriptionDocument.find({ userId }).select('originalName').lean(),
    ])

    const flaggedReadings = readings.map((r) => ({
      id: r._id.toString(),
      type: r.type,
      value: r.value,
      unit: r.unit,
      measuredAt: r.measuredAt,
      status: flagReadingStatus(r.type, r.value),
    }))

    let summary = ''
    try {
      const aiRes = await generateDoctorReadySummary({
        userName: req.user!.name,
        profile,
        readings,
        medicines,
        symptoms,
        reportNames: prescriptions.map((p) => p.originalName),
        lang: body.lang,
      })
      summary = aiRes.summary
    } catch {
      const abnormal = flaggedReadings.filter((x) => x.status !== 'normal')
      summary = [
        `Patient: ${req.user!.name}`,
        `Blood Group: ${profile?.bloodGroup || 'Not set'} | Allergies: ${profile?.allergies || 'None'} | Conditions: ${profile?.conditions || 'None'}`,
        `Active Medicines: ${medicines.length ? medicines.map((m) => `${m.name} (${m.dosage})`).join(', ') : 'None'}`,
        `Flagged Readings: ${abnormal.length ? abnormal.map((a) => `${a.type} ${a.value} ${a.unit} [${a.status.toUpperCase()}]`).join(', ') : 'None'}`,
        `Uploaded Reports: ${prescriptions.length ? prescriptions.map((p) => p.originalName).join(', ') : 'None'}`,
      ].join('\n')
    }

    res.json({ summary, flaggedReadings })
  } catch (err) {
    next(err)
  }
})

export default router
