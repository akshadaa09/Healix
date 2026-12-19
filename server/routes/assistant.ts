import fs from 'fs'
import path from 'path'
import { Router } from 'express'
import { z } from 'zod'
import { env } from '../config/env'
import { requireAuth } from '../middleware/auth'
import { HttpError } from '../middleware/errorHandler'
import { aiRateLimiter } from '../middleware/rateLimit'
import { extractDocumentText, uploadMedicalDocument, validateUploadedBinary } from '../middleware/upload'
import { Conversation, type IChatMessage } from '../models/Conversation'
import { Doctor } from '../models/Doctor'
import { Medicine, PrescriptionDocument } from '../models/Medicine'
import { SymptomAssessment } from '../models/SymptomAssessment'
import { UserProfile } from '../models/UserProfile'
import {
  detectHealthPatterns,
  EMERGENCY_RE,
  generateAiWellnessInsights,
  generateConsultationSummary,
  generateDoctorVisitPrep,
  generateHealthChatReply,
  resolveVoiceHelperIntent,
  verifyHealthMyth,
  type VoiceDoctorMatch,
  type VoiceIntentResult,
} from '../services/gemini'
import { translateDynamicStrings } from '../services/i18n'
import { geocodeLocation, searchNearbyHealthcare } from '../services/places'
import { getUserSnapshot } from '../services/wellness'
import { resolveIssueSearch } from './doctors'

const router = Router()
router.use(requireAuth)

const chatSchema = z.object({
  conversationId: z.string().optional(),
  message: z.string().trim().min(1, 'Please enter a message.').max(6000),
  lang: z
    .enum([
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
    .optional()
    .default('en'),
  attachmentId: z.string().optional(),
  includeSymptoms: z.boolean().optional().default(false),
  assessmentId: z.string().optional(),
})

router.get('/conversations', async (req, res, next) => {
  try {
    const chats = await Conversation.find({ userId: req.user!.id }).sort({ updatedAt: -1 }).limit(40).lean()
    res.json({
      conversations: chats.map((c) => ({
        id: c._id.toString(),
        title: c.title,
        language: c.language,
        createdAt: c.createdAt.getTime(),
        messages: c.messages,
      })),
    })
  } catch (err) {
    next(err)
  }
})

router.post('/upload', uploadMedicalDocument.single('file'), async (req, res, next) => {
  try {
    if (!req.file) throw new HttpError(400, 'Please attach a PDF, PNG, or JPG file.')
    const binCheck = validateUploadedBinary(req.file.path, req.file.mimetype)
    if (!binCheck.ok) throw new HttpError(400, binCheck.error || 'Unreadable upload.')
    const extractedText = await extractDocumentText(req.file.path, req.file.mimetype)
    const category = req.body?.category === 'prescription' ? 'prescription' : 'report'

    const doc = await PrescriptionDocument.create({
      userId: req.user!.id,
      originalName: req.file.originalname,
      storedFilename: req.file.filename,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      category,
      extractedText,
    })

    res.status(201).json({
      document: {
        id: doc._id.toString(),
        name: doc.originalName,
        date: doc.uploadedAt.toISOString().slice(0, 10),
        category: doc.category,
        hasExtractedText: Boolean(extractedText),
      },
    })
  } catch (err) {
    next(err)
  }
})

router.post('/chat', aiRateLimiter, async (req, res, next) => {
  try {
    const body = chatSchema.parse(req.body)
    const userId = req.user!.id

    const [profile, attachmentDoc, linkedAssessment, recentAssessments] = await Promise.all([
      UserProfile.findOne({ userId }).lean(),
      body.attachmentId ? PrescriptionDocument.findOne({ _id: body.attachmentId, userId }).lean() : null,
      body.assessmentId ? SymptomAssessment.findOne({ _id: body.assessmentId, userId }).lean() : null,
      body.includeSymptoms && !body.assessmentId
        ? SymptomAssessment.find({ userId }).sort({ createdAt: -1 }).limit(3).lean()
        : Promise.resolve([]),
    ])

    const assessmentsForContext = linkedAssessment ? [linkedAssessment] : recentAssessments
    const symptomContext =
      assessmentsForContext.length > 0
        ? assessmentsForContext
            .map(
              (a) =>
                `[${a.createdAt.toISOString().slice(0, 10)}] Regions: ${a.regions.join(', ')} | Symptoms: ${a.symptoms.join(', ')} | Duration: ${a.duration} | Severity: ${a.severity} | Summary: ${a.report?.summary || ''}`,
            )
            .join('\n')
        : undefined

    let convo = body.conversationId
      ? await Conversation.findOne({ _id: body.conversationId, userId })
      : null

    if (!convo) {
      convo = new Conversation({
        userId,
        title: (body.message || attachmentDoc?.originalName || 'Health conversation').slice(0, 56),
        language: body.lang,
        messages: [],
      })
    }

    const userMsg = {
      role: 'user' as const,
      content: body.message,
      ts: Date.now(),
      attachment: attachmentDoc?.originalName,
      attachmentDocId: attachmentDoc?._id,
    }

    const historyForModel = [
      ...convo.messages.map((m: IChatMessage) => ({ role: m.role, content: m.content })),
      { role: 'user' as const, content: body.message },
    ]

    const reply = await generateHealthChatReply({
      messages: historyForModel,
      profile,
      lang: body.lang,
      symptomContext,
      attachment: attachmentDoc
        ? {
            filePath: path.join(env.UPLOAD_DIR, attachmentDoc.storedFilename),
            mimeType: attachmentDoc.mimeType,
            extractedText: attachmentDoc.extractedText,
            originalName: attachmentDoc.originalName,
          }
        : undefined,
    })

    const combinedTurn = `${body.message}\n${reply.content}`.toLowerCase()
    const moduleSuggestions: Array<{ type: 'symptoms' | 'diet' | 'medicines' | 'nearby'; href: string; labelKey: string }> = []

    if (/pain|ache|fever|cough|headache|stiff|dizzy|nausea|rash|swelling|throat|chest|back|knee|symptom|दर्द|बुखार|खांसी|चक्कर/.test(combinedTurn)) {
      moduleSuggestions.push({
        type: 'symptoms',
        href: `/symptoms?fromAssistant=1&concern=${encodeURIComponent(body.message.slice(0, 80))}`,
        labelKey: 'ai.connectSymptom',
      })
    }
    if (/diet|meal|food|eat|gas|bloating|acidity|digestion|protein|sugar|nutrition|breakfast|lunch|dinner|आहार|भोजन|खाना|गैस|पाचन/.test(combinedTurn)) {
      moduleSuggestions.push({
        type: 'diet',
        href: `/diet?fromAssistant=1&topic=${encodeURIComponent(body.message.slice(0, 80))}`,
        labelKey: 'ai.connectDiet',
      })
    }
    if (/medicine|tablet|pill|dose|dosage|capsule|syrup|reminder|prescription|timing|दवा|गोली|खुराक|रिमाइंडर/.test(combinedTurn)) {
      moduleSuggestions.push({
        type: 'medicines',
        href: `/medicines?fromAssistant=1&instructions=${encodeURIComponent(`From AI chat: ${body.message.slice(0, 80)}`)}`,
        labelKey: 'ai.connectMedicine',
      })
    }
    if (reply.emergencyDetected || /doctor|hospital|clinic|specialist|emergency|checkup|डॉक्टर|अस्पताल|क्लिनिक/.test(combinedTurn)) {
      const loc = profile?.location ? `&q=${encodeURIComponent(profile.location)}` : ''
      moduleSuggestions.push({
        type: 'nearby',
        href: `/nearby?fromAssistant=1${loc}${reply.emergencyDetected ? '&type=Emergency' : ''}`,
        labelKey: 'ai.connectCare',
      })
    }

    const assistantMsg = {
      role: 'assistant' as const,
      content: reply.content,
      ts: Date.now(),
      emergencyDetected: reply.emergencyDetected,
    }

    convo.messages.push(userMsg, assistantMsg)
    convo.language = body.lang
    await convo.save()

    res.json({
      conversation: {
        id: convo._id.toString(),
        title: convo.title,
        language: convo.language,
        createdAt: convo.createdAt.getTime(),
        messages: convo.messages.map((m: IChatMessage) => ({
          role: m.role,
          content: m.content,
          ts: m.ts,
          attachment: m.attachment,
          emergencyDetected: m.emergencyDetected,
        })),
      },
      emergencyDetected: reply.emergencyDetected,
      moduleSuggestions,
    })
  } catch (err) {
    next(err)
  }
})

router.delete('/conversations/:id', async (req, res, next) => {
  try {
    const deleted = await Conversation.findOneAndDelete({ _id: req.params.id, userId: req.user!.id })
    if (!deleted) throw new HttpError(404, 'Conversation not found.')
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

router.get('/insights', async (req, res, next) => {
  try {
    const userId = req.user!.id
    const lang = typeof req.query.lang === 'string' ? req.query.lang : 'en'
    const [profile, medsCount, snapshot] = await Promise.all([
      UserProfile.findOne({ userId }).lean(),
      Medicine.countDocuments({ userId, active: true }),
      getUserSnapshot(userId),
    ])

    const recentDays = Object.entries(snapshot.days)
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, 7)
      .map(([date, d]) => ({
        date,
        water: d.water,
        sleep: d.sleep,
        steps: d.steps,
        activeMin: d.activeMin,
        mealsCount: d.meals.length,
      }))

    if (!env.GEMINI_API_KEY) {
      res.json({ source: 'missing-key', insights: [] })
      return
    }

    const result = await generateAiWellnessInsights({
      profile,
      recentDays,
      medicinesCount: medsCount,
      lang,
    })
    res.json({ source: 'gemini', insights: result.insights })
  } catch (err) {
    next(err)
  }
})

router.post('/consultation-summary', aiRateLimiter, async (req, res, next) => {
  try {
    const body = z
      .object({
        conversationId: z.string().optional(),
        lang: z.string().trim().max(12).optional().default('en'),
      })
      .parse(req.body || {})

    const userId = req.user!.id
    const [convo, symptoms, profile] = await Promise.all([
      body.conversationId
        ? Conversation.findOne({ _id: body.conversationId, userId }).lean()
        : Conversation.findOne({ userId }).sort({ updatedAt: -1 }).lean(),
      SymptomAssessment.find({ userId }).sort({ createdAt: -1 }).limit(8).lean(),
      UserProfile.findOne({ userId }).lean(),
    ])

    const result = await generateConsultationSummary({
      messages: (convo?.messages || []).map((m: IChatMessage) => ({ role: m.role, text: m.content })),
      symptoms: symptoms.map((s) => ({
        bodyPart: s.regions?.join(', '),
        symptoms: s.symptoms,
        severity: s.severity,
        createdAt: s.createdAt,
      })),
      profile,
      lang: body.lang,
    })

    res.json(result)
  } catch (err) {
    next(err)
  }
})

router.post('/patterns', aiRateLimiter, async (req, res, next) => {
  try {
    const body = z.object({ lang: z.string().trim().max(12).optional().default('en') }).parse(req.body || {})
    const userId = req.user!.id
    const [profile, snapshot, symptoms, medicines] = await Promise.all([
      UserProfile.findOne({ userId }).lean(),
      getUserSnapshot(userId),
      SymptomAssessment.find({ userId }).sort({ createdAt: -1 }).limit(12).lean(),
      Medicine.find({ userId, active: true }).lean(),
    ])

    const days = Object.entries(snapshot.days)
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, 14)
      .map(([date, d]) => ({
        date,
        water: d.water,
        sleep: d.sleep,
        steps: d.steps,
        activeMin: d.activeMin,
        mealsCount: d.meals.length,
      }))

    const result = await detectHealthPatterns({
      profile,
      days,
      symptoms: symptoms.map((s) => ({
        regions: s.regions || [],
        symptoms: s.symptoms || [],
        severity: s.severity || 'mild',
        createdAt: s.createdAt,
      })),
      medicines: medicines.map((m) => ({ name: m.name, dosage: m.dosage, frequency: m.frequency })),
      lang: body.lang,
    })

    res.json(result)
  } catch (err) {
    next(err)
  }
})

router.post('/myth-buster', aiRateLimiter, async (req, res, next) => {
  try {
    const body = z
      .object({
        claim: z.string().trim().min(4, 'Enter a health claim or myth to verify.').max(400),
        lang: z.string().trim().max(12).optional().default('en'),
      })
      .parse(req.body)

    const profile = await UserProfile.findOne({ userId: req.user!.id }).lean()
    const result = await verifyHealthMyth({
      claim: body.claim,
      profile,
      lang: body.lang,
    })

    res.json(result)
  } catch (err) {
    next(err)
  }
})

router.post('/doctor-prep', aiRateLimiter, async (req, res, next) => {
  try {
    const body = z
      .object({
        visitGoal: z.string().trim().max(300).optional().default('General health check-up & symptom review'),
        conversationId: z.string().optional(),
        lang: z.string().trim().max(12).optional().default('en'),
      })
      .parse(req.body || {})

    const userId = req.user!.id
    const [profile, symptoms, medicines, convo] = await Promise.all([
      UserProfile.findOne({ userId }).lean(),
      SymptomAssessment.find({ userId }).sort({ createdAt: -1 }).limit(8).lean(),
      Medicine.find({ userId, active: true }).lean(),
      body.conversationId
        ? Conversation.findOne({ _id: body.conversationId, userId }).lean()
        : Conversation.findOne({ userId }).sort({ updatedAt: -1 }).lean(),
    ])

    const result = await generateDoctorVisitPrep({
      visitGoal: body.visitGoal,
      profile,
      symptoms: symptoms.map((s) => ({
        regions: s.regions || [],
        symptoms: s.symptoms || [],
        severity: s.severity || 'mild',
      })),
      medicines: medicines.map((m) => ({ name: m.name, dosage: m.dosage, frequency: m.frequency })),
      recentChat: (convo?.messages || []).map((m: IChatMessage) => ({ role: m.role, text: m.content })),
      lang: body.lang,
    })

    res.json(result)
  } catch (err) {
    next(err)
  }
})

function extractDoctorIssueAndCity(rawQuery: string): {
  wantsDoctorSearch: boolean
  wantsDoctorBooking: boolean
  issue: string
  cityQuery?: string
} {
  const q = rawQuery.trim()
  const lower = q.toLowerCase()
  const mentionsDoctor =
    /doctor|dr\.?|specialist|physician|cardiologist|dermatologist|dentist|orthopedic|ophthalmologist|eye doctor|pediatrician|gynecologist|neurologist|ent|clinic|डॉक्टर|चिकित्सक/.test(
      lower,
    )
  const wantsBook = /book|appointment|schedule|reschedule|अपॉइंटमेंट/.test(lower)
  const wantsFind =
    mentionsDoctor &&
    (!wantsBook || /\b(find|search|good|best|top|suggest|recommend|nearby|near me|around me|for fever|for cold|for skin|for heart|for stomach|for teeth|for eye)\b/.test(lower))

  let issue = 'General Physician'
  const issuePatterns: Array<[RegExp, string]> = [
    [/fever|viral|cold|flu|temperature|बुखार/i, 'Fever & General Physician'],
    [/heart|chest|cardio|bp|blood pressure|palpitation/i, 'Heart & Cardiology'],
    [/skin|rash|acne|itch|eczema|derma|hair/i, 'Skin & Dermatology'],
    [/bone|joint|knee|back|spine|ortho|fracture|arthritis/i, 'Bone & Orthopedics'],
    [/stomach|digest|acidity|gastr|bloat|liver|abdomen|ulcer/i, 'Digestive & Gastroenterology'],
    [/ear|nose|throat|sinus|tonsil|hearing|ent/i, 'ENT (Ear, Nose & Throat)'],
    [/child|baby|infant|pediatric|kid/i, 'Pediatrics & Child Care'],
    [/women|pregnan|period|pcos|gynec|obstetric|maternity/i, 'Gynecology & Women Health'],
    [/eye|vision|ophthalm|cataract|blur/i, 'Eye & Ophthalmology'],
    [/tooth|teeth|gum|dental|dentist|cavity/i, 'Dental Care'],
    [/nerve|migraine|headache|seizure|neuro|vertigo|numb/i, 'Neurology & Headache'],
    [/stress|anxiety|sleep|depress|mental|psych/i, 'Mental Wellness'],
    [/diabet|sugar|thyroid|hormone|endocrin/i, 'Diabetes & Thyroid'],
    [/breath|lung|asthma|cough|pulmon/i, 'Respiratory & Lungs'],
  ]
  for (const [rx, label] of issuePatterns) {
    if (rx.test(q)) {
      issue = label
      break
    }
  }

  let cityQuery: string | undefined
  const cityMatch = q.match(/\b(?:in|at|around|near)\s+([a-zA-Z][a-zA-Z\s]{1,35}?)(?=\s*(?:for|to|with|doctor|specialist|$|[,.?!]))/i)
  if (cityMatch?.[1]) {
    const candidate = cityMatch[1].trim()
    if (!/^(me|my|this|area|here|city|town|location|home|india)$/i.test(candidate)) {
      cityQuery = candidate
    }
  }

  return {
    wantsDoctorSearch: wantsFind,
    wantsDoctorBooking: wantsBook && !wantsFind,
    issue,
    cityQuery,
  }
}

function buildDeepNavigateUrl(baseRoute: string, intent: VoiceIntentResult, rawQuery: string): string {
  const q = rawQuery.trim()
  const lower = q.toLowerCase()
  if (baseRoute === '/doctors') {
    const qs = new URLSearchParams()
    if (intent.matchedIssue) qs.set('issue', intent.matchedIssue)
    if (intent.cityQuery) qs.set('city', intent.cityQuery)
    const str = qs.toString()
    return str ? `/doctors?${str}` : '/doctors'
  }
  if (baseRoute === '/diet') {
    const qs = new URLSearchParams()
    if (intent.intentType === 'water_hydration' || /water|hydration|पानी/.test(lower)) {
      qs.set('tab', 'hydration')
    } else if (intent.intentType === 'sleep_alarm' || /sleep|bedtime|wake|नींद/.test(lower)) {
      qs.set('tab', 'sleep')
    } else if (intent.intentType === 'activity_routine' || /routine|walk|steps|workout/.test(lower)) {
      qs.set('tab', 'activity')
    } else {
      qs.set('tab', 'meals')
      if (intent.intentType === 'make_diet' || /\b(make|create|generate|build|prepare|suggest|give)\b.*(diet|meal|plan)/i.test(lower)) {
        qs.set('autoPlan', '1')
      }
      if (intent.dietTopic) {
        qs.set('topic', intent.dietTopic)
      }
    }
    const str = qs.toString()
    return str ? `/diet?${str}` : '/diet'
  }
  if (baseRoute === '/medicines') {
    if (intent.intentType === 'scan_prescription' || /scan|photo|camera|upload|नुस्खा/.test(lower)) {
      return '/medicines?action=scan'
    }
    if (intent.intentType === 'add_medicine' || /\badd\b.*medicine/i.test(lower)) {
      return '/medicines?action=add'
    }
    return '/medicines'
  }
  if (baseRoute === '/symptoms') {
    if (intent.intentType === 'face_scanner' || /face|posture|eye|oral|teeth|nose|skin/.test(lower)) {
      return '/symptoms?tab=scanner'
    }
    return '/symptoms'
  }
  if (baseRoute === '/nearby') {
    const qs = new URLSearchParams()
    if (/lab|diagnostic|blood test|pathology/i.test(lower)) qs.set('type', 'Lab')
    else if (/pharmacy|chemist|medical store/i.test(lower)) qs.set('type', 'Pharmacy')
    else if (EMERGENCY_RE.test(lower) || /sos|ambulance|emergency/i.test(lower)) qs.set('type', 'Emergency')
    else if (/hospital/i.test(lower)) qs.set('type', 'Hospital')
    const str = qs.toString()
    return str ? `/nearby?${str}` : '/nearby'
  }
  return baseRoute
}

function matchFallbackVoiceIntent(query: string): VoiceIntentResult {
  const q = query.trim().toLowerCase()
  if (/read (this )?page|listen|पढ़ें|सुनो|वाचा/.test(q)) {
    return {
      action: 'read_page',
      intentType: 'read_page',
      title: 'Reading Current Page',
      spokenMessage: 'Reading this page aloud for you now.',
      steps: ['Listen to the page summary', 'Tap Stop Reading anytime to pause'],
    }
  }
  if (EMERGENCY_RE.test(q) || /emergency|ambulance|sos|nearby hospital|hospital near|diagnostic lab|pharmacy|आपातकाल|एम्बुलेंस|अस्पताल/.test(q)) {
    const route = '/nearby'
    const base: VoiceIntentResult = {
      action: 'navigate',
      intentType: 'nearby_care',
      route,
      title: 'Emergency & Nearby Care',
      spokenMessage:
        'Opening Find Care and Emergency Support. Tap the Emergency SOS button or call 112/108, or allow location to find the nearest facility.',
      steps: [
        'Tap Emergency SOS or call 112 / 108 if urgent.',
        'Allow location access to load nearby hospitals, labs, or pharmacies.',
        'Tap Directions or Call directly on the facility card.',
      ],
      emergencyDetected: EMERGENCY_RE.test(q),
    }
    base.navigateUrl = buildDeepNavigateUrl(route, base, query)
    return base
  }
  const docInfo = extractDoctorIssueAndCity(query)
  if (docInfo.wantsDoctorSearch || docInfo.wantsDoctorBooking) {
    const route = '/doctors'
    const base: VoiceIntentResult = {
      action: 'navigate',
      intentType: docInfo.wantsDoctorSearch ? 'find_doctor' : 'book_appointment',
      route,
      matchedIssue: docInfo.issue,
      cityQuery: docInfo.cityQuery,
      title: docInfo.wantsDoctorSearch ? `Find ${docInfo.issue} Doctors` : 'Book Doctor Appointment',
      spokenMessage: docInfo.wantsDoctorSearch
        ? `Searching for top-rated ${docInfo.issue} doctors${docInfo.cityQuery ? ` in ${docInfo.cityQuery}` : ' near you'}.`
        : 'Opening the Doctors page so you can book your appointment. Choose a doctor near you, tap Book Appointment, select your date and time, and send your booking.',
      steps: [
        'Review top-rated doctors matched for your concern.',
        'Tap Book Appointment on your preferred doctor card.',
        'Select date, time, In-clinic or Video, and confirm or send via WhatsApp.',
      ],
    }
    base.navigateUrl = buildDeepNavigateUrl(route, base, query)
    return base
  }
  if (/scan.*prescription|prescription.*scan|medicine|tablet|pill|reminder|refill|dosage|दवा|गोली|नुस्खा|रिमाइंडर/.test(q)) {
    const route = '/medicines'
    const base: VoiceIntentResult = {
      action: 'navigate',
      intentType: /scan|नुस्खा/.test(q) ? 'scan_prescription' : 'add_medicine',
      route,
      title: 'Medicines & Prescription Scanner',
      spokenMessage:
        'Opening your Medicines and Prescription Scanner. You can scan your prescription or review and mark your daily doses.',
      steps: [
        'Tap Scan Prescription at the top to upload or photograph a prescription.',
        'Check each extracted medicine and tick the verification box to activate reminders.',
        'Or check off today’s scheduled doses right on the schedule list.',
      ],
    }
    base.navigateUrl = buildDeepNavigateUrl(route, base, query)
    return base
  }
  if (/face scan|posture scan|dark circle|under.?eye/i.test(q)) {
    return {
      action: 'navigate',
      intentType: 'face_scanner',
      route: '/symptoms',
      navigateUrl: '/symptoms?tab=scanner',
      title: 'AI Face & Posture Wellness Scanner',
      spokenMessage: 'Opening the AI Face and Posture Scanner so you can capture or upload a photo.',
      steps: ['Choose a focus area and tap Start live camera or Upload photo.', 'Run the AI wellness observation scan.'],
    }
  }
  if (/symptom|pain|ache|headache|body map|लक्षण|दर्द/.test(q)) {
    return {
      action: 'navigate',
      intentType: 'symptom_check',
      route: '/symptoms',
      navigateUrl: '/symptoms',
      title: 'Symptom Awareness & Body Map',
      spokenMessage:
        'Opening Symptom Awareness. Tap the painful body area on the 3D model, choose how severe it feels, and review specialist guidance.',
      steps: [
        'Tap the area where you feel discomfort on the 3D body view.',
        'Select your symptoms, duration, and severity level.',
        'Submit to receive clear guidance and specialist recommendations.',
      ],
    }
  }
  if (/diet|meal|food|nutrition|water|hydration|sleep|bedtime|wake|alarm|आहार|खाना|पानी|नींद/.test(q)) {
    const route = '/diet'
    const isMakeDiet = /\b(make|create|generate|build|prepare|suggest|give|plan)\b/i.test(q)
    const base: VoiceIntentResult = {
      action: 'navigate',
      intentType: /water|hydration|पानी/.test(q)
        ? 'water_hydration'
        : /sleep|bedtime|wake|नींद/.test(q)
          ? 'sleep_alarm'
          : isMakeDiet
            ? 'make_diet'
            : 'make_diet',
      route,
      dietTopic: isMakeDiet ? query.trim().slice(0, 100) : undefined,
      title: 'Diet, Water & Sleep Routine',
      spokenMessage: isMakeDiet
        ? 'Opening Diet Planner to build your personalised meal plan. Confirm your preferences and tap Generate AI plan.'
        : 'Opening Diet and Lifestyle. Here you can view your meal plan, log water glasses, and turn on water and sleep reminders.',
      steps: [
        'Confirm your dietary preference and current health goal.',
        'Tap Generate AI plan for a fresh balanced meal plan with macros.',
        'Or switch to Hydration or Sleep tabs to enable alarms.',
      ],
    }
    base.navigateUrl = buildDeepNavigateUrl(route, base, query)
    return base
  }
  if (/wellness|yoga|breath|meditation|स्वस्थ|योग|सांस/.test(q)) {
    return {
      action: 'navigate',
      route: '/wellness',
      navigateUrl: '/wellness',
      title: 'Wellness, Breathing & Yoga',
      spokenMessage: 'Opening Wellness. You can start guided breathing exercises or follow personalised yoga and relaxation routines.',
      steps: ['Choose Guided Breathing or Personalised Yoga & Meditation flow.'],
    }
  }
  if (/scheme|ayushman|government|insurance|योजना|आयुष्मान/.test(q)) {
    return {
      action: 'navigate',
      intentType: 'schemes',
      route: '/schemes',
      navigateUrl: '/schemes',
      title: 'Government Health Schemes',
      spokenMessage: 'Opening Government Health Schemes to check eligibility and official links.',
      steps: ['Check your eligibility matches at the top.', 'Tap any scheme card to read benefits and official links.'],
    }
  }
  if (/profile|report|vitals|blood pressure|sugar|emergency contact|प्रोफ़ाइल|रिपोर्ट/.test(q)) {
    return {
      action: 'navigate',
      intentType: 'profile_reports',
      route: '/profile',
      navigateUrl: '/profile',
      title: 'Profile, Vitals & Medical Reports',
      spokenMessage: 'Opening your Profile and Health History to update vitals, emergency contact, or upload reports.',
      steps: ['Tap Edit to update vitals or emergency family contact.', 'Scroll to Medical Reports to upload or view lab reports.'],
    }
  }
  if (/home|dashboard|overview|डैशबोर्ड|होम/.test(q)) {
    return {
      action: 'navigate',
      intentType: 'dashboard',
      route: '/dashboard',
      navigateUrl: '/dashboard',
      title: 'Health Dashboard',
      spokenMessage: 'Taking you back to your HEALIX home dashboard.',
      steps: ['Review today’s medicines, water, sleep, and quick module shortcuts.'],
    }
  }
  return {
    action: 'navigate',
    intentType: 'assistant_chat',
    route: '/assistant',
    navigateUrl: '/assistant',
    title: 'AI Health Assistant',
    spokenMessage: 'Opening the full AI Health Assistant for your question.',
    steps: ['Ask your question or run Health Pattern Detection and Myth Buster.'],
  }
}

async function lookupLiveDoctorsForVoice(params: {
  issue: string
  cityQuery?: string
  lat?: number
  lng?: number
  locationLabel?: string
  profileLocation?: string
}): Promise<{ doctors: VoiceDoctorMatch[]; locationUsed?: string }> {
  const { keyword, matchedCategory } = resolveIssueSearch(params.issue)
  const collected: VoiceDoctorMatch[] = []
  let resolvedLat = params.lat
  let resolvedLng = params.lng
  let locationUsed = params.locationLabel

  if (params.cityQuery && params.cityQuery.length >= 2) {
    try {
      const geo = await geocodeLocation(params.cityQuery)
      resolvedLat = geo.lat
      resolvedLng = geo.lng
      locationUsed = geo.formattedAddress
    } catch {
      // fall back to device GPS or directory lookup
    }
  } else if ((resolvedLat === undefined || resolvedLng === undefined) && params.profileLocation) {
    try {
      const geo = await geocodeLocation(params.profileLocation)
      resolvedLat = geo.lat
      resolvedLng = geo.lng
      locationUsed = geo.formattedAddress
    } catch {
      // ignore geocode failure
    }
  }

  if (resolvedLat !== undefined && resolvedLng !== undefined) {
    try {
      const places = await searchNearbyHealthcare({
        lat: resolvedLat,
        lng: resolvedLng,
        type: 'Doctor',
        radiusMeters: 12000,
        locationLabel: locationUsed,
        keyword,
      })
      const sortedPlaces = [...places].sort((a, b) => {
        const rDiff = (b.rating ?? 0) - (a.rating ?? 0)
        if (Math.abs(rDiff) > 0.05) return rDiff
        const cDiff = (b.userRatingCount ?? 0) - (a.userRatingCount ?? 0)
        if (cDiff !== 0) return cDiff
        return (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0)
      })
      for (const p of sortedPlaces.slice(0, 5)) {
        collected.push({
          id: p.id,
          name: p.name,
          specialty: matchedCategory || p.primaryType || 'Doctor',
          address: p.address,
          rating: p.rating,
          userRatingCount: p.userRatingCount,
          distanceMeters: p.distanceMeters,
          phone: p.phone,
          googleMapsUri: p.googleMapsUri,
          source: 'places',
        })
      }
    } catch {
      // continue to MongoDB Doctor directory fallback below
    }
  }

  if (collected.length < 3) {
    const issueTerms = `${params.issue} ${keyword}`
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !['and', 'doctor', 'specialist', 'care'].includes(w))
    const filter: Record<string, unknown> = { isActive: true, verificationStatus: 'verified' }
    if (params.cityQuery) {
      filter.city = new RegExp(params.cityQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
    }
    const dbDocs = await Doctor.find(filter).sort({ rating: -1, experience: -1 }).limit(20).lean()
    const scoredDocs = dbDocs
      .map((d) => {
        const hay = `${d.specialty} ${d.bio || ''} ${d.hospital || ''} ${d.city}`.toLowerCase()
        const matches = issueTerms.reduce((acc, term) => (hay.includes(term) ? acc + 1 : acc), 0)
        return { doc: d, matches }
      })
      .sort((a, b) => b.matches - a.matches || (b.doc.rating ?? 0) - (a.doc.rating ?? 0))
      .slice(0, 5 - collected.length)

    for (const { doc } of scoredDocs) {
      if (collected.some((c) => c.name.toLowerCase() === doc.name.toLowerCase())) continue
      collected.push({
        id: doc.slug,
        name: doc.name,
        specialty: doc.specialty,
        hospital: doc.hospital,
        address: doc.clinicAddress || `${doc.hospital}, ${doc.city}`,
        rating: doc.rating,
        phone: doc.phone,
        source: 'directory',
      })
    }
  }

  return { doctors: collected, locationUsed }
}

router.post('/voice-intent', aiRateLimiter, async (req, res, next) => {
  try {
    const body = z
      .object({
        query: z.string().trim().min(1, 'Say or type a command or question.').max(600),
        currentPath: z.string().trim().max(100).optional().default('/dashboard'),
        lang: z.string().trim().max(12).optional().default('en'),
        lat: z.coerce.number().min(-90).max(90).optional(),
        lng: z.coerce.number().min(-180).max(180).optional(),
        locationLabel: z.string().trim().max(160).optional(),
      })
      .parse(req.body)

    const trimmedLower = body.query.trim().toLowerCase()
    const translateResult = async (payload: VoiceIntentResult): Promise<VoiceIntentResult> => {
      if (!body.lang || body.lang === 'en') return payload
      try {
        const allStrings = [payload.title, payload.spokenMessage, ...payload.steps]
        const map = await translateDynamicStrings(body.lang, allStrings)
        return {
          ...payload,
          title: map[payload.title] || payload.title,
          spokenMessage: map[payload.spokenMessage] || payload.spokenMessage,
          steps: payload.steps.map((s) => map[s] || s),
        }
      } catch {
        return payload
      }
    }

    // Fast path for explicit page-reading & clear emergency triggers
    if (/^(please\s+)?(read|listen).*(page|screen|aloud)|पढ़ें|सुनो|वाचा/i.test(trimmedLower)) {
      res.json(
        await translateResult({
          action: 'read_page',
          intentType: 'read_page',
          title: 'Reading Current Page',
          spokenMessage: 'Reading this page aloud for you now.',
          steps: ['Listen to the page summary', 'Tap Stop Reading anytime to pause'],
        }),
      )
      return
    }

    const profile = await UserProfile.findOne({ userId: req.user!.id }).lean()
    const docHints = extractDoctorIssueAndCity(body.query)

    let result: VoiceIntentResult
    try {
      result = await resolveVoiceHelperIntent({
        query: body.query,
        currentPath: body.currentPath,
        lang: body.lang,
        profile,
      })
    } catch {
      result = await translateResult(matchFallbackVoiceIntent(body.query))
    }

    const resolvedRoute = result.route || '/dashboard'
    const mergedIssue = result.matchedIssue || (docHints.wantsDoctorSearch || docHints.wantsDoctorBooking ? docHints.issue : undefined)
    const mergedCity = result.cityQuery || docHints.cityQuery
    result.matchedIssue = mergedIssue
    result.cityQuery = mergedCity

    if (result.action === 'navigate' && resolvedRoute) {
      result.navigateUrl = buildDeepNavigateUrl(resolvedRoute, result, body.query)
    }

    // Live doctor lookup whenever the user asks to find/suggest a doctor (e.g. "find me a fever doctor")
    const isDoctorLookup =
      result.intentType === 'find_doctor' ||
      (docHints.wantsDoctorSearch && resolvedRoute === '/doctors')

    if (isDoctorLookup && !result.emergencyDetected) {
      const targetIssue = mergedIssue || 'General Physician'
      const lookup = await lookupLiveDoctorsForVoice({
        issue: targetIssue,
        cityQuery: mergedCity,
        lat: body.lat,
        lng: body.lng,
        locationLabel: body.locationLabel,
        profileLocation: profile?.location,
      })

      if (lookup.doctors.length > 0) {
        const topSummary = lookup.doctors
          .slice(0, 2)
          .map((d) => `${d.name}${d.rating ? ` (${d.rating.toFixed(1)}★)` : ''}`)
          .join(' and ')
        const rawMsg = `I found ${lookup.doctors.length} ${targetIssue} doctors${lookup.locationUsed ? ` near ${lookup.locationUsed}` : ''}, including ${topSummary}. Tap any doctor to call or book an appointment.`
        let spoken = rawMsg
        let title = `Top ${targetIssue} Doctors`
        let steps = [
          'Tap Call or Open in Doctors & Book on a doctor card below.',
          'You can change your city or check availability slots inside Doctors.',
        ]
        if (body.lang && body.lang !== 'en') {
          try {
            const map = await translateDynamicStrings(body.lang, [title, spoken, ...steps])
            title = map[title] || title
            spoken = map[spoken] || spoken
            steps = steps.map((s) => map[s] || s)
          } catch {
            // keep English summary
          }
        }
        res.json({
          ...result,
          action: 'doctors_found',
          route: '/doctors',
          navigateUrl: buildDeepNavigateUrl('/doctors', { ...result, matchedIssue: targetIssue, cityQuery: mergedCity }, body.query),
          matchedIssue: targetIssue,
          locationUsed: lookup.locationUsed,
          doctors: lookup.doctors,
          title,
          spokenMessage: spoken,
          steps,
        })
        return
      }
    }

    res.json(result)
  } catch (err) {
    next(err)
  }
})

export default router
