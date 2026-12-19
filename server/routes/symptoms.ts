import { Router } from 'express'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth'
import { HttpError } from '../middleware/errorHandler'
import { aiRateLimiter } from '../middleware/rateLimit'
import { SymptomAssessment } from '../models/SymptomAssessment'
import { UserProfile } from '../models/UserProfile'
import { analyzeFaceAndWellnessImage, generateSymptomAwarenessReport } from '../services/gemini'

const router = Router()
router.use(requireAuth)

const assessSchema = z.object({
  view: z.enum(['front', 'back', 'both']).optional().default('front'),
  regions: z.array(z.string().trim().min(1).max(60)).min(1, 'Select at least one body region.').max(15),
  symptoms: z.array(z.string().trim().max(120)).max(25).optional().default([]),
  customDescription: z.string().trim().max(2000).optional().default(''),
  duration: z.string().trim().max(80).optional().default('1–3 days'),
  severity: z.enum(['mild', 'moderate', 'severe']).optional().default('mild'),
  painType: z.string().trim().max(60).optional().default('none'),
  associatedSymptoms: z.array(z.string().trim().max(120)).max(20).optional().default([]),
  followUpAnswers: z.record(z.string(), z.string().max(300)).optional().default({}),
  lang: z.string().trim().max(20).optional().default('en'),
})

function serialize(doc: {
  _id: { toString(): string }
  view: string
  regions: string[]
  symptoms: string[]
  customDescription: string
  duration: string
  severity: string
  painType: string
  associatedSymptoms: string[]
  followUpAnswers?: Map<string, string> | Record<string, string>
  language: string
  emergencyDetected: boolean
  report: unknown
  createdAt: Date
}) {
  const answersObj =
    doc.followUpAnswers instanceof Map
      ? Object.fromEntries(doc.followUpAnswers.entries())
      : doc.followUpAnswers || {}
  return {
    id: doc._id.toString(),
    view: doc.view,
    regions: doc.regions,
    symptoms: doc.symptoms,
    customDescription: doc.customDescription,
    duration: doc.duration,
    severity: doc.severity,
    painType: doc.painType,
    associatedSymptoms: doc.associatedSymptoms,
    followUpAnswers: answersObj,
    language: doc.language,
    emergencyDetected: doc.emergencyDetected,
    report: doc.report,
    createdAt: doc.createdAt.toISOString(),
  }
}

router.get('/', async (req, res, next) => {
  try {
    const items = await SymptomAssessment.find({ userId: req.user!.id })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean()
    res.json({ assessments: items.map((a) => serialize(a as unknown as Parameters<typeof serialize>[0])) })
  } catch (err) {
    next(err)
  }
})

router.get('/:id', async (req, res, next) => {
  try {
    const item = await SymptomAssessment.findOne({ _id: req.params.id, userId: req.user!.id }).lean()
    if (!item) throw new HttpError(404, 'Symptom assessment not found.')
    res.json({ assessment: serialize(item as unknown as Parameters<typeof serialize>[0]) })
  } catch (err) {
    next(err)
  }
})

router.post('/assess', aiRateLimiter, async (req, res, next) => {
  try {
    const body = assessSchema.parse(req.body)
    if (body.symptoms.length === 0 && (!body.customDescription || body.customDescription.length < 3 || !/\p{L}/u.test(body.customDescription))) {
      throw new HttpError(400, 'Please select at least one symptom or describe what you are experiencing with letters.')
    }

    const profile = await UserProfile.findOne({ userId: req.user!.id }).lean()
    const generated = await generateSymptomAwarenessReport({
      regions: body.regions,
      symptoms: body.symptoms,
      customDescription: body.customDescription,
      duration: body.duration,
      severity: body.severity,
      painType: body.painType,
      associatedSymptoms: body.associatedSymptoms,
      followUpAnswers: body.followUpAnswers,
      profile,
      lang: body.lang,
    })

    const saved = await SymptomAssessment.create({
      userId: req.user!.id,
      view: body.view,
      regions: body.regions,
      symptoms: body.symptoms,
      customDescription: body.customDescription,
      duration: body.duration,
      severity: body.severity,
      painType: body.painType,
      associatedSymptoms: body.associatedSymptoms,
      followUpAnswers: body.followUpAnswers,
      language: body.lang,
      emergencyDetected: generated.emergencyDetected,
      report: generated.report,
    })

    res.status(201).json({ assessment: serialize(saved as unknown as Parameters<typeof serialize>[0]) })
  } catch (err) {
    next(err)
  }
})

router.delete('/:id', async (req, res, next) => {
  try {
    const deleted = await SymptomAssessment.findOneAndDelete({ _id: req.params.id, userId: req.user!.id })
    if (!deleted) throw new HttpError(404, 'Symptom assessment not found.')
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

router.post('/face-scan', aiRateLimiter, async (req, res, next) => {
  try {
    const body = z
      .object({
        imageDataUrl: z.string().min(40, 'Please capture or upload an image first.').max(6_000_000),
        focusArea: z
          .enum([
            'full_face_posture',
            'eyes_undereye',
            'oral_teeth',
            'nose_sinus',
            'facial_skin',
            'body_posture',
            'face',
            'hair_scalp',
            'eyes_oral',
            'skin_nails',
            'posture',
          ])
          .optional()
          .default('full_face_posture'),
        notes: z.string().trim().max(400).optional().default(''),
        previousScanSummary: z.string().trim().max(1500).optional().default(''),
        lang: z.string().trim().max(20).optional().default('en'),
      })
      .parse(req.body)

    const m = body.imageDataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/)
    if (!m) {
      throw new HttpError(400, 'Please provide a valid PNG, JPG, or WEBP image.')
    }

    const mimeType = m[1] === 'image/jpg' ? 'image/jpeg' : m[1]
    const imageBase64 = m[2]
    const profile = await UserProfile.findOne({ userId: req.user!.id }).lean()

    const analysis = await analyzeFaceAndWellnessImage({
      imageBase64,
      mimeType,
      focusArea: body.focusArea,
      notes: body.notes,
      previousScanSummary: body.previousScanSummary,
      profile,
      lang: body.lang,
    })

    res.json({ analysis })
  } catch (err) {
    next(err)
  }
})

export default router
