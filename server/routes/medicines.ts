import fs from 'fs'
import path from 'path'
import { Router } from 'express'
import { z } from 'zod'
import { env } from '../config/env'
import { requireAuth } from '../middleware/auth'
import { HttpError } from '../middleware/errorHandler'
import { aiRateLimiter } from '../middleware/rateLimit'
import { extractDocumentText, uploadMedicalDocument, validateUploadedBinary } from '../middleware/upload'
import { HealthReading } from '../models/HealthReading'
import { PrescriptionDocument, Medicine, MedicineReminder, type IPrescriptionDocument, type IMedicine } from '../models/Medicine'
import { UserProfile } from '../models/UserProfile'
import { Notification } from '../models/WellnessProgress'
import { checkMedicineInteractions, scanPrescriptionOrMedicine } from '../services/gemini'
import { syncMedicineReminders } from '../services/reminders'
import { awardPointsOnce, dateKey, ensureProgress } from '../services/wellness'
import { parseCalendarDate, sanitizeText, validatePersonName } from '../../lib/validation'

const router = Router()
router.use(requireAuth)

function serializeMedicine(m: Pick<IMedicine, '_id' | 'name' | 'dosage' | 'frequency' | 'times' | 'instructions' | 'startDate' | 'endDate' | 'refillDate' | 'remainingDoses' | 'remindersEnabled' | 'prescriptionId'>) {
  return {
    id: m._id.toString(),
    name: m.name,
    dosage: m.dosage,
    frequency: m.frequency,
    times: m.times,
    instructions: m.instructions,
    startDate: m.startDate,
    endDate: m.endDate || '',
    refillDate: m.refillDate || '',
    remainingDoses: m.remainingDoses ?? null,
    remindersEnabled: m.remindersEnabled,
    prescriptionId: m.prescriptionId ? m.prescriptionId.toString() : undefined,
  }
}

function serializePrescription(
  p: Pick<
    IPrescriptionDocument,
    | '_id'
    | 'originalName'
    | 'mimeType'
    | 'sizeBytes'
    | 'category'
    | 'uploadedAt'
    | 'doctorName'
    | 'prescriptionDate'
    | 'specialInstructions'
    | 'warnings'
    | 'scanStatus'
    | 'confirmedAt'
    | 'extractedMedicines'
  >,
) {
  return {
    id: p._id.toString(),
    name: p.originalName,
    date: p.uploadedAt.toISOString().slice(0, 10),
    category: p.category,
    mimeType: p.mimeType,
    sizeBytes: p.sizeBytes,
    doctorName: p.doctorName || '',
    prescriptionDate: p.prescriptionDate || '',
    specialInstructions: p.specialInstructions || '',
    warnings: p.warnings || [],
    scanStatus: p.scanStatus || 'uploaded',
    confirmedAt: p.confirmedAt ? p.confirmedAt.toISOString() : undefined,
    extractedMedicines: (p.extractedMedicines || []).map((em) => ({
      name: em.name,
      strength: em.strength || '',
      dosage: em.dosage || '',
      frequency: em.frequency || 'Daily',
      timingSlots: em.timingSlots || [],
      times: em.times || [],
      durationDays: em.durationDays ?? null,
      instructions: em.instructions || '',
      confidence: em.confidence === 'high' ? 'high' : 'uncertain',
      uncertainFields: em.uncertainFields || [],
      savedMedicineId: em.savedMedicineId ? em.savedMedicineId.toString() : undefined,
    })),
  }
}

const medicineSchema = z.object({
  name: z.string().trim().min(2, 'Enter the medicine name.').max(140),
  dosage: z.string().trim().min(1, 'Enter the prescribed dosage.').max(140),
  frequency: z.string().trim().max(80).optional().default('Daily'),
  times: z.array(z.string().regex(/^\d{2}:\d{2}$/, 'Invalid time format (HH:MM).')).min(1).max(8),
  instructions: z.string().trim().max(300).optional().default(''),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal('')).optional(),
  refillDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal('')).optional(),
  remainingDoses: z.number().int().min(0).max(500).nullable().optional(),
  remindersEnabled: z.boolean().optional().default(true),
})

router.get('/', async (req, res, next) => {
  try {
    const userId = req.user!.id
    await syncMedicineReminders().catch(() => {})
    const [medicines, reminders, prescriptions] = await Promise.all([
      Medicine.find({ userId, active: true }).sort({ createdAt: 1 }).lean(),
      MedicineReminder.find({ userId }).sort({ scheduledDate: -1, scheduledTime: 1 }).limit(100).lean(),
      PrescriptionDocument.find({ userId }).sort({ uploadedAt: -1 }).lean(),
    ])

    res.json({
      medicines: medicines.map((m) => serializeMedicine(m)),
      reminders: reminders.map((r) => ({
        id: r._id.toString(),
        medicineId: r.medicineId.toString(),
        medicineName: r.medicineName,
        dosage: r.dosage,
        scheduledDate: r.scheduledDate,
        scheduledTime: r.scheduledTime,
        status: r.status,
      })),
      prescriptions: prescriptions.map((p) => serializePrescription(p)),
    })
  } catch (err) {
    next(err)
  }
})

router.post('/', async (req, res, next) => {
  try {
    const body = medicineSchema.parse(req.body)
    if (!/\p{L}/u.test(body.name)) {
      throw new HttpError(400, 'Medicine name must contain letters.')
    }
    const startStr = body.startDate || dateKey()
    const startDt = parseCalendarDate(startStr)
    if (!startDt) throw new HttpError(400, 'Enter a valid start date.')
    if (body.endDate) {
      const endDt = parseCalendarDate(body.endDate)
      if (!endDt) throw new HttpError(400, 'Enter a valid end date.')
      if (endDt.getTime() < startDt.getTime()) {
        throw new HttpError(400, 'End date cannot be earlier than start date.')
      }
    }
    const med = await Medicine.create({
      userId: req.user!.id,
      name: body.name,
      dosage: body.dosage,
      frequency: body.frequency,
      times: Array.from(new Set(body.times)).sort(),
      instructions: body.instructions,
      startDate: body.startDate || dateKey(),
      endDate: body.endDate || undefined,
      refillDate: body.refillDate || undefined,
      remainingDoses: body.remainingDoses ?? undefined,
      remindersEnabled: body.remindersEnabled,
    })

    await syncMedicineReminders().catch(() => {})

    res.status(201).json({
      medicine: serializeMedicine(med),
    })
  } catch (err) {
    next(err)
  }
})

router.put('/:id', async (req, res, next) => {
  try {
    const body = medicineSchema.partial().parse(req.body)
    if (body.name !== undefined && !/\p{L}/u.test(body.name)) {
      throw new HttpError(400, 'Medicine name must contain letters.')
    }
    const existing = await Medicine.findOne({ _id: req.params.id, userId: req.user!.id, active: true })
    if (!existing) throw new HttpError(404, 'Medicine not found.')

    const nextStart = body.startDate ?? existing.startDate
    const nextEnd = body.endDate === '' ? '' : body.endDate ?? existing.endDate ?? ''
    const startDt = parseCalendarDate(nextStart)
    if (!startDt) throw new HttpError(400, 'Enter a valid start date.')
    if (nextEnd) {
      const endDt = parseCalendarDate(nextEnd)
      if (!endDt) throw new HttpError(400, 'Enter a valid end date.')
      if (endDt.getTime() < startDt.getTime()) {
        throw new HttpError(400, 'End date cannot be earlier than start date.')
      }
    }

    const update: Record<string, unknown> = { ...body }
    if (body.times) update.times = Array.from(new Set(body.times)).sort()
    if (body.endDate === '') update.endDate = undefined
    if (body.refillDate === '') update.refillDate = undefined
    if (body.remainingDoses === null) update.remainingDoses = undefined

    const med = await Medicine.findOneAndUpdate(
      { _id: req.params.id, userId: req.user!.id, active: true },
      { $set: update },
      { new: true },
    )
    if (!med) throw new HttpError(404, 'Medicine not found.')

    await syncMedicineReminders().catch(() => {})

    res.json({
      medicine: serializeMedicine(med),
    })
  } catch (err) {
    next(err)
  }
})

router.delete('/:id', async (req, res, next) => {
  try {
    const med = await Medicine.findOneAndUpdate(
      { _id: req.params.id, userId: req.user!.id },
      { $set: { active: false } },
      { new: true },
    )
    if (!med) throw new HttpError(404, 'Medicine not found.')
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

router.post('/doses', async (req, res, next) => {
  try {
    const body = z
      .object({
        medicineId: z.string(),
        time: z.string().regex(/^\d{2}:\d{2}$/),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        status: z.enum(['taken', 'missed', 'snoozed']).nullable(),
        snoozeMinutes: z.number().int().min(5).max(180).optional().default(30),
      })
      .parse(req.body)

    const userId = req.user!.id
    const date = body.date || dateKey()
    const med = await Medicine.findOne({ _id: body.medicineId, userId })
    if (!med) throw new HttpError(404, 'Medicine not found.')

    const prevReminder = await MedicineReminder.findOne({
      userId,
      medicineId: med._id,
      scheduledDate: date,
      scheduledTime: body.time,
    }).lean()

    const pKey = `dose-${body.medicineId}|${date}|${body.time}`
    const prog = await ensureProgress(userId)
    prog.points = prog.points.filter((p: { key: string }) => p.key !== pKey)
    await prog.save()

    if (body.status === null) {
      await MedicineReminder.findOneAndUpdate(
        { userId, medicineId: med._id, scheduledDate: date, scheduledTime: body.time },
        { $set: { status: 'pending', takenAt: undefined, snoozedUntil: undefined } },
        { upsert: true },
      )
    } else if (body.status === 'snoozed') {
      const snoozedUntil = new Date(Date.now() + body.snoozeMinutes * 60 * 1000)
      await MedicineReminder.findOneAndUpdate(
        { userId, medicineId: med._id, scheduledDate: date, scheduledTime: body.time },
        { $set: { medicineName: med.name, dosage: med.dosage, status: 'snoozed', snoozedUntil } },
        { upsert: true },
      )
    } else {
      await MedicineReminder.findOneAndUpdate(
        { userId, medicineId: med._id, scheduledDate: date, scheduledTime: body.time },
        {
          $set: {
            medicineName: med.name,
            dosage: med.dosage,
            status: body.status,
            snoozedUntil: undefined,
            ...(body.status === 'taken' ? { takenAt: new Date() } : {}),
          },
        },
        { upsert: true },
      )
      if (body.status === 'taken') {
        await awardPointsOnce(userId, pKey, 'Medicine dose logged', 5, date)
        if (prevReminder?.status !== 'taken' && typeof med.remainingDoses === 'number' && med.remainingDoses > 0) {
          med.remainingDoses = Math.max(0, med.remainingDoses - 1)
          await med.save()
          if (med.remainingDoses <= 5) {
            await syncMedicineReminders().catch(() => {})
          }
        }
      }
    }

    res.json({ ok: true, status: body.status })
  } catch (err) {
    next(err)
  }
})

router.post('/scan', aiRateLimiter, uploadMedicalDocument.single('file'), async (req, res, next) => {
  try {
    if (!req.file) throw new HttpError(400, 'Please upload a prescription or medicine strip photo/PDF.')
    const binCheck = validateUploadedBinary(req.file.path, req.file.mimetype)
    if (!binCheck.ok) throw new HttpError(400, binCheck.error || 'Unreadable upload.')
    const extractedText = await extractDocumentText(req.file.path, req.file.mimetype)
    const lang = typeof req.body?.lang === 'string' ? req.body.lang : 'en'

    const doc = await PrescriptionDocument.create({
      userId: req.user!.id,
      originalName: req.file.originalname,
      storedFilename: req.file.filename,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      category: 'prescription',
      extractedText,
      scanStatus: 'uploaded',
    })

    const scan = await scanPrescriptionOrMedicine({
      filePath: req.file.path,
      mimeType: req.file.mimetype,
      extractedText,
      lang,
    })

    doc.doctorName = scan.doctorName
    doc.prescriptionDate = scan.prescriptionDate
    doc.specialInstructions = scan.specialInstructions
    doc.warnings = scan.warnings
    doc.scanStatus = 'pending_review'
    doc.extractedMedicines = scan.candidates
    await doc.save()

    res.status(201).json({
      document: serializePrescription(doc),
      doctorName: scan.doctorName,
      prescriptionDate: scan.prescriptionDate,
      specialInstructions: scan.specialInstructions,
      candidates: scan.candidates,
      warnings: scan.warnings,
      requiresVerification: true,
    })
  } catch (err) {
    next(err)
  }
})

const confirmPrescriptionSchema = z.object({
  confirmed: z.boolean(),
  doctorName: z.string().trim().max(140).optional().default(''),
  prescriptionDate: z.string().trim().max(40).optional().default(''),
  specialInstructions: z.string().trim().max(500).optional().default(''),
  medicines: z
    .array(
      z.object({
        include: z.boolean().default(true),
        name: z.string().trim().min(2, 'Enter the medicine name.').max(140),
        strength: z.string().trim().max(80).optional().default(''),
        dosage: z.string().trim().max(140).optional().default(''),
        frequency: z.string().trim().max(80).optional().default('Daily'),
        timingSlots: z.array(z.enum(['morning', 'afternoon', 'evening', 'bedtime'])).optional().default([]),
        times: z.array(z.string().regex(/^\d{2}:\d{2}$/, 'Invalid time format (HH:MM).')).max(8).optional().default([]),
        durationDays: z.number().int().min(1).max(365).nullable().optional().default(null),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal('')).optional(),
        instructions: z.string().trim().max(300).optional().default(''),
        remindersEnabled: z.boolean().optional().default(true),
        confidence: z.enum(['high', 'uncertain']).optional().default('uncertain'),
        uncertainFields: z.array(z.string()).optional().default([]),
        verifiedByUser: z.boolean().optional().default(false),
      }),
    )
    .max(15),
})

router.post('/prescriptions/:id/confirm', async (req, res, next) => {
  try {
    const body = confirmPrescriptionSchema.parse(req.body)
    if (!body.confirmed) {
      throw new HttpError(400, 'Please review and confirm the prescription details before saving reminders.')
    }

    const userId = req.user!.id
    const doc = await PrescriptionDocument.findOne({ _id: req.params.id, userId })
    if (!doc) throw new HttpError(404, 'Prescription document not found.')

    let cleanDoctorName = ''
    if (body.doctorName) {
      const drCheck = validatePersonName(body.doctorName, { label: 'Doctor name', required: false, allowTitlePrefix: true })
      if (!drCheck.ok) throw new HttpError(400, drCheck.error || 'Invalid doctor name.')
      cleanDoctorName = drCheck.normalized || ''
    }

    let cleanPrescDate = sanitizeText(body.prescriptionDate).slice(0, 40)
    if (cleanPrescDate && /^\d{4}-\d{2}-\d{2}$/.test(cleanPrescDate)) {
      const parsed = parseCalendarDate(cleanPrescDate)
      if (!parsed) throw new HttpError(400, 'Enter a valid prescription date.')
      if (parsed.getTime() > Date.now() + 86400000) {
        throw new HttpError(400, 'Prescription date cannot be in the future.')
      }
      cleanPrescDate = body.prescriptionDate
    }

    const savedMedicines = []
    const nextExtracted = []

    for (const item of body.medicines) {
      if (!/\p{L}/u.test(item.name)) {
        throw new HttpError(400, `Medicine name "${item.name}" must contain letters.`)
      }

      const startStr = item.startDate || dateKey()
      const startDt = parseCalendarDate(startStr)
      if (!startDt) throw new HttpError(400, `Invalid start date for ${item.name}.`)

      let computedEnd = item.endDate || ''
      if (!computedEnd && item.durationDays) {
        const endDt = new Date(startDt.getTime() + (item.durationDays - 1) * 86400000)
        computedEnd = endDt.toISOString().slice(0, 10)
      }
      if (computedEnd) {
        const endDt = parseCalendarDate(computedEnd)
        if (!endDt) throw new HttpError(400, `Invalid end date for ${item.name}.`)
        if (endDt.getTime() < startDt.getTime()) {
          throw new HttpError(400, `End date cannot be earlier than start date for ${item.name}.`)
        }
      }

      let savedMedicineId = undefined
      if (item.include) {
        if (item.remindersEnabled && !item.verifiedByUser && item.confidence === 'uncertain') {
          throw new HttpError(400, `Confirm uncertain OCR details for "${item.name}" before enabling reminders.`)
        }
        const doseCombined = [item.strength.trim(), item.dosage.trim()].filter(Boolean).join(' · ')
        if (!doseCombined) {
          throw new HttpError(400, `Enter the dosage/strength for "${item.name}".`)
        }
        const times = Array.from(new Set(item.times)).sort()
        if (times.length === 0) {
          throw new HttpError(400, `Select at least one reminder timing for "${item.name}".`)
        }

        const med = await Medicine.create({
          userId,
          name: item.name,
          dosage: doseCombined,
          frequency: item.frequency || 'Daily',
          times,
          instructions: sanitizeText(item.instructions).slice(0, 300),
          startDate: startStr,
          endDate: computedEnd || undefined,
          remindersEnabled: item.remindersEnabled,
          prescriptionId: doc._id,
        })
        savedMedicineId = med._id
        savedMedicines.push(serializeMedicine(med))
      }

      nextExtracted.push({
        name: item.name,
        strength: item.strength,
        dosage: item.dosage,
        frequency: item.frequency || 'Daily',
        timingSlots: item.timingSlots,
        times: Array.from(new Set(item.times)).sort(),
        durationDays: item.durationDays ?? null,
        instructions: sanitizeText(item.instructions).slice(0, 300),
        confidence: item.verifiedByUser ? ('high' as const) : item.confidence,
        uncertainFields: item.verifiedByUser ? [] : item.uncertainFields,
        savedMedicineId,
      })
    }

    doc.doctorName = cleanDoctorName
    doc.prescriptionDate = cleanPrescDate
    doc.specialInstructions = sanitizeText(body.specialInstructions).slice(0, 500)
    doc.scanStatus = 'verified'
    doc.confirmedAt = new Date()
    doc.extractedMedicines = nextExtracted
    await doc.save()

    await syncMedicineReminders().catch(() => {})

    res.json({
      prescription: serializePrescription(doc),
      savedMedicines,
    })
  } catch (err) {
    next(err)
  }
})

router.post('/prescriptions', uploadMedicalDocument.single('file'), async (req, res, next) => {
  try {
    if (!req.file) throw new HttpError(400, 'Please attach a PDF, PNG, or JPG file.')
    const binCheck = validateUploadedBinary(req.file.path, req.file.mimetype)
    if (!binCheck.ok) throw new HttpError(400, binCheck.error || 'Unreadable upload.')
    const extractedText = await extractDocumentText(req.file.path, req.file.mimetype)

    const doc = await PrescriptionDocument.create({
      userId: req.user!.id,
      originalName: req.file.originalname,
      storedFilename: req.file.filename,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      category: 'prescription',
      extractedText,
      scanStatus: 'uploaded',
    })

    res.status(201).json({
      prescription: serializePrescription(doc),
    })
  } catch (err) {
    next(err)
  }
})

router.get('/prescriptions/:id/file', async (req, res, next) => {
  try {
    const doc = await PrescriptionDocument.findOne({ _id: req.params.id, userId: req.user!.id }).lean()
    if (!doc) throw new HttpError(404, 'Document not found.')

    const fullPath = path.resolve(env.UPLOAD_DIR, doc.storedFilename)
    if (!fullPath.startsWith(env.UPLOAD_DIR) || !fs.existsSync(fullPath)) {
      throw new HttpError(404, 'File binary is unavailable on disk.')
    }

    res.setHeader('Content-Type', doc.mimeType)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Disposition', `inline; filename="${doc.originalName.replace(/"/g, '')}"`)
    fs.createReadStream(fullPath).pipe(res)
  } catch (err) {
    next(err)
  }
})

router.get('/prescriptions/:id/download', async (req, res, next) => {
  try {
    const doc = await PrescriptionDocument.findOne({ _id: req.params.id, userId: req.user!.id }).lean()
    if (!doc) throw new HttpError(404, 'Document not found.')

    const fullPath = path.resolve(env.UPLOAD_DIR, doc.storedFilename)
    if (!fullPath.startsWith(env.UPLOAD_DIR) || !fs.existsSync(fullPath)) {
      throw new HttpError(404, 'File binary is unavailable on disk.')
    }

    res.setHeader('Content-Type', doc.mimeType)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Disposition', `attachment; filename="${doc.originalName.replace(/"/g, '')}"`)
    fs.createReadStream(fullPath).pipe(res)
  } catch (err) {
    next(err)
  }
})

router.delete('/prescriptions/:id', async (req, res, next) => {
  try {
    const doc = await PrescriptionDocument.findOneAndDelete({ _id: req.params.id, userId: req.user!.id }).lean()
    if (!doc) throw new HttpError(404, 'Document not found.')

    const fullPath = path.resolve(env.UPLOAD_DIR, doc.storedFilename)
    if (fullPath.startsWith(env.UPLOAD_DIR) && fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath)
    }
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

router.post('/interactions', aiRateLimiter, async (req, res, next) => {
  try {
    const body = z
      .object({
        candidateName: z.string().trim().max(140).optional(),
        lang: z.string().trim().max(12).optional().default('en'),
      })
      .parse(req.body || {})

    const userId = req.user!.id
    const [medicines, profile] = await Promise.all([
      Medicine.find({ userId, active: true }).lean(),
      UserProfile.findOne({ userId }).lean(),
    ])

    if (medicines.length === 0 && !body.candidateName) {
      return res.json({
        summary: 'Add at least one medicine to run an interaction and duplicate ingredient check.',
        warnings: [],
      })
    }

    const result = await checkMedicineInteractions({
      medicines,
      candidateName: body.candidateName,
      allergies: profile?.allergies,
      conditions: profile?.conditions,
      lang: body.lang,
    })

    res.json(result)
  } catch (err) {
    next(err)
  }
})

router.post('/side-effect', async (req, res, next) => {
  try {
    const body = z
      .object({
        medicineName: z.string().trim().min(1).max(140),
        symptom: z.string().trim().min(2).max(80),
        severity: z.enum(['Mild', 'Moderate', 'Severe']).optional().default('Mild'),
        notes: z.string().trim().max(240).optional().default(''),
      })
      .parse(req.body)

    const reading = await HealthReading.create({
      userId: req.user!.id,
      type: 'other',
      label: `Side Effect · ${body.medicineName}`,
      value: `${body.symptom} (${body.severity})`.slice(0, 80),
      unit: '',
      measuredAt: new Date(),
      source: 'self-reported',
      notes: body.notes,
    })

    res.status(201).json({
      entry: {
        id: reading._id.toString(),
        label: reading.label,
        value: reading.value,
        measuredAt: reading.measuredAt,
        notes: reading.notes,
      },
    })
  } catch (err) {
    next(err)
  }
})

export default router
