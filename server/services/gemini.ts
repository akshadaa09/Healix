import { GoogleGenAI } from '@google/genai'
import fs from 'fs'
import { env } from '../config/env'
import { HttpError } from '../middleware/errorHandler'
import type { IUserProfile } from '../models/UserProfile'

export const EMERGENCY_RE =
  /chest pain|can'?t breathe|cannot breathe|breathless|shortness of breath|unconscious|fainting|stroke|seizure|suicid|self-?harm|bleeding heavily|severe bleeding|heart attack|poison|overdose|सांस नहीं|सीने में दर्द|बेहोश|ज़हर|आत्महत्या/i

function getClient(): GoogleGenAI {
  if (!env.GEMINI_API_KEY) {
    throw new HttpError(
      503,
      'Google Gemini API key is not configured on the server. Set GEMINI_API_KEY in .env to enable AI features.',
      'AI_NOT_CONFIGURED',
    )
  }
  return new GoogleGenAI({ apiKey: env.GEMINI_API_KEY, httpOptions: { timeout: 9500 } })
}

const modelCooldownUntil = new Map<string, number>()
let lastHealthyModel: string | null = null

function isRetryableModelError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return /429|resource_exhausted|quota|503|504|404|UNAVAILABLE|NOT_FOUND|DEADLINE_EXCEEDED|overloaded|high demand|no longer available|timeout|aborted|ECONNRESET/i.test(msg)
}

async function generateWithFallback(
  ai: GoogleGenAI,
  buildRequest: (model: string) => Parameters<GoogleGenAI['models']['generateContent']>[0],
  validateText?: (text: string) => boolean,
) {
  const startedAt = Date.now()
  const now = startedAt
  const candidates = Array.from(
    new Set([
      ...(lastHealthyModel ? [lastHealthyModel] : []),
      'gemini-2.5-flash',
      env.GEMINI_MODEL,
      'gemini-3.1-flash-lite',
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
    ]),
  ).filter(Boolean)
  // Try healthy (non-cooled-down) models first so overloaded models don't slow down every request
  const healthy = candidates.filter((m) => (modelCooldownUntil.get(m) || 0) <= now)
  const cooled = candidates.filter((m) => (modelCooldownUntil.get(m) || 0) > now)
  const models = healthy.length > 0 ? [...healthy, ...cooled] : candidates

  let lastErr: unknown
  for (const model of models) {
    if (Date.now() - startedAt > 22000 && lastErr) break
    try {
      const res = await ai.models.generateContent(buildRequest(model))
      const txt = res.text?.trim() || ''
      if (validateText && !validateText(txt)) {
        console.warn('[gemini fallback] invalid structured response from', model, txt.slice(0, 140))
        lastErr = new HttpError(502, 'AI returned an incomplete response. Please try again.')
        continue
      }
      lastHealthyModel = model
      return res
    } catch (err) {
      lastErr = err
      const msg = err instanceof Error ? err.message : String(err)
      console.warn('[gemini fallback]', model, msg)
      if (!isRetryableModelError(err)) {
        handleGeminiError(err)
      }
      if (lastHealthyModel === model) lastHealthyModel = null
      // Put transiently overloaded/quota-limited models in cooldown
      const cooldownMs = /404|NOT_FOUND|no longer available/i.test(msg) ? 30 * 60 * 1000 : 2 * 60 * 1000
      modelCooldownUntil.set(model, Date.now() + cooldownMs)
    }
  }
  handleGeminiError(lastErr)
}

function extractJsonObject(raw: string): string {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim()
  if (cleaned.startsWith('[')) {
    const arrEnd = cleaned.lastIndexOf(']')
    if (arrEnd > 0) return cleaned.slice(0, arrEnd + 1)
  }
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start !== -1 && end !== -1 && end > start) {
    return cleaned.slice(start, end + 1)
  }
  return cleaned
}

function handleGeminiError(err: unknown): never {
  if (err instanceof HttpError) throw err
  const msg = err instanceof Error ? err.message : String(err)
  if (/429|quota|rate.?limit|resource_exhausted/i.test(msg)) {
    throw new HttpError(429, 'AI service is temporarily busy (rate limit reached). Please wait a moment and try again.')
  }
  if (/api.?key|permission|403|401|unauthenticated/i.test(msg)) {
    throw new HttpError(502, 'Gemini API key was rejected or lacks permission. Check GEMINI_API_KEY in .env.')
  }
  if (/503|504|DEADLINE_EXCEEDED|UNAVAILABLE|high demand|overloaded|timeout|aborted/i.test(msg)) {
    throw new HttpError(503, 'AI model is temporarily busy or slow to respond. Please try sending your message again.')
  }
  throw new HttpError(502, 'AI service is currently unavailable. Please try again shortly.')
}

export const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  hi: 'Hindi (Devanagari script)',
  as: 'Assamese',
  bn: 'Bengali',
  brx: 'Bodo (Devanagari script)',
  doi: 'Dogri (Devanagari script)',
  gu: 'Gujarati',
  kn: 'Kannada',
  ks: 'Kashmiri',
  kok: 'Konkani',
  mai: 'Maithili (Devanagari script)',
  ml: 'Malayalam',
  mni: 'Manipuri / Meitei',
  mr: 'Marathi',
  ne: 'Nepali',
  or: 'Odia',
  pa: 'Punjabi (Gurmukhi script)',
  sa: 'Sanskrit',
  sat: 'Santali (Ol Chiki script)',
  sd: 'Sindhi',
  ta: 'Tamil',
  te: 'Telugu',
  ur: 'Urdu (Perso-Arabic Nastaliq script)',
}

function detectExplicitOrScriptLang(text: string, fallbackLang: string): string {
  const raw = (text || '').trim()
  if (!raw) return fallbackLang

  const explicitMatches: Array<[RegExp, string]> = [
    [/\b(?:in|speak|reply\s+in|answer\s+in)\s+assamese\b|অসমীয়া/i, 'as'],
    [/\b(?:in|speak|reply\s+in|answer\s+in)\s+marathi\b|मराठीत|मराठी मध्ये/i, 'mr'],
    [/\b(?:in|speak|reply\s+in|answer\s+in)\s+hindi\b|हिंदी में|हिन्दी में/i, 'hi'],
    [/\b(?:in|speak|reply\s+in|answer\s+in)\s+bengali\b|বাংলায়/i, 'bn'],
    [/\b(?:in|speak|reply\s+in|answer\s+in)\s+tamil\b|தமிழில்/i, 'ta'],
    [/\b(?:in|speak|reply\s+in|answer\s+in)\s+telugu\b|తెలుగులో/i, 'te'],
    [/\b(?:in|speak|reply\s+in|answer\s+in)\s+gujarati\b|ગુજરાતીમાં/i, 'gu'],
    [/\b(?:in|speak|reply\s+in|answer\s+in)\s+kannada\b|ಕನ್ನಡದಲ್ಲಿ/i, 'kn'],
    [/\b(?:in|speak|reply\s+in|answer\s+in)\s+malayalam\b|മലയാളത്തിൽ/i, 'ml'],
    [/\b(?:in|speak|reply\s+in|answer\s+in)\s+punjabi\b|ਪੰਜਾਬੀ/i, 'pa'],
    [/\b(?:in|speak|reply\s+in|answer\s+in)\s+odia\b|ଓଡ଼ିଆ/i, 'or'],
    [/\b(?:in|speak|reply\s+in|answer\s+in)\s+urdu\b|اردو/i, 'ur'],
    [/\b(?:in|speak|reply\s+in|answer\s+in)\s+english\b/i, 'en'],
  ]
  for (const [rx, code] of explicitMatches) {
    if (rx.test(raw)) return code
  }

  // Distinct Assamese characters (ৰ, ৱ) identify Assamese even if UI is on another language
  if (/[ৰৱ]/.test(raw)) return 'as'
  if (/[\u0980-\u09FF]/.test(raw)) return ['as', 'bn', 'mni'].includes(fallbackLang) ? fallbackLang : 'bn'
  if (/[\u0900-\u097F]/.test(raw)) {
    if (['mr', 'hi', 'ne', 'sa', 'mai', 'doi', 'kok', 'brx'].includes(fallbackLang)) return fallbackLang
    if (/\b(आहे|नाही|माझं|मला|तुम्ही|करू|काय|कसं)\b/.test(raw)) return 'mr'
    return 'hi'
  }
  if (/[\u0B80-\u0BFF]/.test(raw)) return 'ta'
  if (/[\u0C00-\u0C7F]/.test(raw)) return 'te'
  if (/[\u0A80-\u0AFF]/.test(raw)) return 'gu'
  if (/[\u0C80-\u0CFF]/.test(raw)) return 'kn'
  if (/[\u0D00-\u0D7F]/.test(raw)) return 'ml'
  if (/[\u0A00-\u0A7F]/.test(raw)) return 'pa'
  if (/[\u0B00-\u0B7F]/.test(raw)) return 'or'
  if (/[\u0600-\u06FF]/.test(raw)) return ['ur', 'ks', 'sd'].includes(fallbackLang) ? fallbackLang : 'ur'
  if (/[\uABC0-\uABFF]/.test(raw)) return 'mni'
  if (/[\u1C50-\u1C7F]/.test(raw)) return 'sat'

  return fallbackLang
}

function languageInstruction(lang: string, userMessageHint?: string): string {
  const effectiveLang = userMessageHint ? detectExplicitOrScriptLang(userMessageHint, lang) : lang
  const name = LANGUAGE_NAMES[effectiveLang] || 'English'
  if (effectiveLang === 'en') {
    return 'Respond in clear, warm, accessible English. If the user writes in another Indian language script (or asks for a specific language), reply in that same language and script.'
  }
  return `STRICT LANGUAGE REQUIREMENT: You MUST respond naturally and completely in ${name} using its standard script and simple everyday words. Do NOT switch back to English even if the prompt, attachment, or user query is written in English — write your entire response in ${name} (only switch if the user explicitly asks to reply in another language). Explain any medical terms clearly in ${name}.`
}

function buildProfileSummary(profile: Partial<IUserProfile> | null): string {
  if (!profile || !profile.consent?.aiContextGranted) {
    return 'User has not enabled health profile sharing with the AI assistant. Answer without assuming any personal medical values.'
  }
  const clean = (v?: string) => (v && v !== 'unknown' && v !== 'later' ? v : 'Not recorded (do not assume normal)')
  return [
    `Name: ${profile.fullName || 'Not provided'}`,
    `Age: ${clean(profile.age)}`,
    `Gender: ${profile.gender || 'Not specified'}`,
    `Location: ${clean(profile.location)}`,
    `Height: ${clean(profile.height)} cm, Weight: ${clean(profile.weight)} kg`,
    `Blood group: ${clean(profile.bloodGroup)}`,
    `Blood pressure: ${clean(profile.bloodPressure)}`,
    `Blood glucose: ${clean(profile.bloodSugar)}`,
    `Heart rate: ${clean(profile.heartRate)} bpm`,
    `Pulse rate: ${clean(profile.pulseRate)} bpm`,
    `Body temperature: ${clean(profile.bodyTemperature)}`,
    `Oxygen saturation (SpO2): ${clean(profile.oxygenSaturation)} %`,
    `Existing conditions: ${clean(profile.conditions)}`,
    `Allergies: ${clean(profile.allergies)}`,
    `Current medications: ${clean(profile.medications)}`,
    `Previous surgeries: ${clean(profile.previousSurgeries)}`,
    `Food preference: ${clean(profile.food)}`,
    `Dietary restrictions: ${clean(profile.dietaryRestrictions)}`,
    `Health goals: ${profile.goals?.length ? profile.goals.join(', ') : 'None listed'}`,
  ].join('\n')
}

export async function generateHealthChatReply(params: {
  messages: { role: 'user' | 'assistant'; content: string }[]
  profile: Partial<IUserProfile> | null
  lang: string
  symptomContext?: string
  attachment?: { filePath?: string; mimeType?: string; extractedText?: string; originalName?: string }
}): Promise<{ content: string; emergencyDetected: boolean }> {
  const latest = params.messages[params.messages.length - 1]?.content || ''
  const emergencyDetected = EMERGENCY_RE.test(latest)

  const ai = getClient()

  const systemInstruction = `You are Healix, a calm, empathetic, educational AI healthcare companion.
STRICT SAFETY & CLINICAL RULES:
1. You are NOT a doctor and NEVER claim to be a doctor or licensed clinician.
2. NEVER provide a definitive medical diagnosis. Use phrases like "possible explanations include" or "worth discussing with a doctor".
3. NEVER prescribe medications or tell a user to start, stop, or change prescription medication dosages.
4. NEVER invent medical facts, lab reference ranges, or report values. If a value is missing or unreadable, say so honestly.
5. NEVER assume an unknown or unrecorded health metric is normal.
6. Understand all Indian languages naturally. ${languageInstruction(params.lang, latest)}
7. Explain any medical jargon in simple everyday words.
8. If the user describes emergency warning signs (chest pain, difficulty breathing, sudden weakness/numbness, severe bleeding, seizures, poisoning, suicidal thoughts), IMMEDIATELY advise calling emergency services (112 or 108 in India) or going to the nearest emergency room right away.

USER HEALTH PROFILE CONTEXT:
${buildProfileSummary(params.profile)}
${params.symptomContext ? `\nCONSENTED RECENT SYMPTOM ASSESSMENTS:\n${params.symptomContext}` : ''}
${
  params.attachment?.extractedText
    ? `\nUPLOADED REPORT (${params.attachment.originalName}) EXTRACTED TEXT:\n${params.attachment.extractedText.slice(0, 8000)}`
    : ''
}`

  const effectiveLang = detectExplicitOrScriptLang(latest, params.lang)
  const effectiveLangName = LANGUAGE_NAMES[effectiveLang] || 'English'

  const contents = params.messages.slice(-14).map((m, idx, arr) => {
    const isLast = idx === arr.length - 1
    const parts: Array<{ text?: string; inlineData?: { data: string; mimeType: string } }> = [{ text: m.content }]
    if (
      isLast &&
      m.role === 'user' &&
      params.attachment?.filePath &&
      params.attachment.mimeType?.startsWith('image/') &&
      fs.existsSync(params.attachment.filePath)
    ) {
      const b64 = fs.readFileSync(params.attachment.filePath).toString('base64')
      parts.push({
        inlineData: { data: b64, mimeType: params.attachment.mimeType },
      })
    }
    if (isLast && m.role === 'user' && effectiveLang !== 'en') {
      parts.push({
        text: `\n[System Reminder: Reply strictly and completely in ${effectiveLangName} using its native script.]`,
      })
    }
    return {
      role: m.role === 'assistant' ? 'model' : 'user',
      parts,
    }
  })

  try {
    const response = await generateWithFallback(ai, (model) => ({
      model,
      contents,
      config: {
        systemInstruction,
        temperature: 0.4,
        maxOutputTokens: 1200,
      },
    }))

    const text = response.text?.trim()
    if (!text) {
      throw new HttpError(502, 'AI service returned an empty response. Please try again.')
    }

    return { content: text, emergencyDetected }
  } catch (err) {
    handleGeminiError(err)
  }
}

export type DailyDietContext = {
  wantToEat?: string
  currentConcerns?: string
  energyAndSleepToday?: string
  cravings?: string
  portionStyle?: 'light' | 'balanced' | 'filling'
  availableIngredients?: string
  varietyMode?: boolean
  topicNote?: string
}

export type HolisticBehaviorSnapshot = {
  avgWaterGlasses: number
  waterGoal: number
  avgSleepHours: number | null
  avgSteps: number | null
  avgActiveMin: number | null
  recentLoggedMeals: string[]
  activeMedicines: Array<{ name: string; dosage: string; instructions: string }>
  recentSymptoms: Array<{ regions: string[]; symptoms: string[]; severity: string; duration: string; notes: string }>
  healthReadings: Array<{ label: string; value: string; unit: string }>
  assistantTopics: string[]
}

export type GeneratedDietAnalysis = {
  healthSummary: string
  behaviorInsights: string[]
  hydrationAndTimingTip: string
  focusAreas: string[]
}

export type GeneratedDietMeal = {
  slot: 'Breakfast' | 'Lunch' | 'Snack' | 'Dinner'
  name: string
  portionSize: string
  cuisine: string
  kcal: number
  macros: { proteinG: number; carbsG: number; fatG: number; fiberG: number }
  vitaminsMinerals: { name: string; amount: string }[]
  ingredients: string[]
  instructions: string
  details: string
  alternatives: string[]
  tags: string[]
  image: string
}

function normalizeVitaminsMinerals(raw: unknown): { name: string; amount: string }[] {
  if (!Array.isArray(raw)) return []
  return raw
    .slice(0, 6)
    .map((item) => {
      if (item && typeof item === 'object') {
        const obj = item as { name?: unknown; amount?: unknown }
        return { name: String(obj.name || '').trim(), amount: String(obj.amount || '').trim() }
      }
      if (typeof item === 'string') {
        const [name, ...rest] = item.split(':')
        return { name: (name || '').trim(), amount: rest.join(':').trim() }
      }
      return { name: '', amount: '' }
    })
    .filter((x) => x.name.length > 0)
}

export async function generatePersonalizedMealPlan(params: {
  profile: Partial<IUserProfile> | null
  lang: string
  dietPreference: string
  dietaryRestrictions: string
  goals: string[]
  preferredCuisine?: string
  budget?: string
  dislikedFoods?: string
  dailyContext?: DailyDietContext
  behaviorSnapshot?: HolisticBehaviorSnapshot
  recentMealNames?: string[]
  favoriteMealNames?: string[]
}): Promise<{
  notes: string
  analysis: GeneratedDietAnalysis
  meals: GeneratedDietMeal[]
}> {
  const ai = getClient()
  const dp = params.profile?.dietProfile
  const cuisine = params.preferredCuisine || dp?.preferredCuisine || 'Pan-Indian'
  const budget = params.budget || dp?.budget || 'Balanced'
  const dislikes = params.dislikedFoods || dp?.dislikedFoods || 'None specified'
  const dc = params.dailyContext || {}
  const bs = params.behaviorSnapshot
  const ageVal = params.profile?.age || 'Not provided'
  const heightVal = params.profile?.height && !['unknown', 'later'].includes(params.profile.height) ? `${params.profile.height} cm` : 'Not provided (do not assume)'
  const weightVal = params.profile?.weight && !['unknown', 'later'].includes(params.profile.weight) ? `${params.profile.weight} kg` : 'Not provided (do not assume)'
  const routineVal =
    params.profile?.sleepRoutine ||
    (params.profile?.sleepScheduleBedtime && params.profile?.sleepScheduleWakeTime
      ? `Wake ${params.profile.sleepScheduleWakeTime}, Bedtime ${params.profile.sleepScheduleBedtime}`
      : 'Standard daytime schedule')

  const behaviorLines = bs
    ? `
USER RECORDED BEHAVIORS, SYMPTOMS, MEDICINES & VITALS (FROM HEALIX DATABASE):
- 7-day average hydration: ${bs.avgWaterGlasses} / ${bs.waterGoal} glasses/day
- 7-day average sleep: ${bs.avgSleepHours !== null ? `${bs.avgSleepHours} hrs/night` : 'Not logged recently'}
- 7-day average activity: ${bs.avgSteps !== null ? `${bs.avgSteps} steps/day` : 'No step logs'}${bs.avgActiveMin !== null ? ` · ${bs.avgActiveMin} active min/day` : ''}
- Recently logged meals: ${bs.recentLoggedMeals.length ? bs.recentLoggedMeals.join('; ') : 'None logged recently'}
- Active medications & food instructions: ${bs.activeMedicines.length ? bs.activeMedicines.map((m) => `${m.name} (${m.dosage || 'standard'}${m.instructions ? ` — ${m.instructions}` : ''})`).join('; ') : params.profile?.medications || 'None recorded'}
- Recent symptom check-ins / problems reported: ${bs.recentSymptoms.length ? bs.recentSymptoms.map((s) => `[${s.severity}] ${s.regions.join(', ')}: ${s.symptoms.join(', ')} (${s.duration})${s.notes ? ` — ${s.notes}` : ''}`).join(' | ') : 'None recorded'}
- Recent health readings: ${bs.healthReadings.length ? bs.healthReadings.map((r) => `${r.label}: ${r.value} ${r.unit}`).join('; ') : 'None recorded'}
- Recent AI Assistant health questions: ${bs.assistantTopics.length ? bs.assistantTopics.join(' | ') : 'None'}`
    : ''

  const prompt = `Create a genuinely personalised, realistic 1-day Indian meal plan for today (${new Date().toISOString().slice(0, 10)}) by holistically analyzing ALL of the user's recorded Healix health data, wellness behaviors, active problems/symptoms, medicines, and today's questionnaire answers.
USER FULL PROFILE INPUTS:
- Age: ${ageVal}
- Height: ${heightVal} | Weight: ${weightVal}
- Blood Pressure / Blood Sugar (if provided): BP=${params.profile?.bloodPressure || 'Not provided'}, Sugar=${params.profile?.bloodSugar || 'Not provided'}
- Activity level: ${params.profile?.activityLevel || 'Moderately active'}
- Daily routine / wake & sleep schedule: ${routineVal}
- Diet preference: ${params.dietPreference || 'Vegetarian'}
- Preferred regional cuisine: ${cuisine}
- Household budget tier: ${budget}
- Allergies & dietary restrictions: ${params.dietaryRestrictions || params.profile?.allergies || 'None specified'}
- Disliked foods to STRICTLY exclude: ${dislikes}
- Health conditions (nutritional mindfulness only — NEVER diagnose or claim medical cures): ${params.profile?.conditions || 'None specified'}
- Fitness & nutrition goals: ${params.goals.length ? params.goals.join(', ') : 'Balanced everyday energy'}
- Previously liked meals: ${params.favoriteMealNames?.length ? params.favoriteMealNames.join(', ') : 'None yet'}
- Recent meals to AVOID repeating today: ${params.recentMealNames?.length ? params.recentMealNames.join(', ') : 'None'}
${behaviorLines}

TODAY'S INTERACTIVE QUESTIONNAIRE ANSWERS:
- What they want to eat today: ${dc.wantToEat || 'Fresh balanced home meals'}
- Current physical problems / discomfort / symptoms bothering them today: ${dc.currentConcerns || 'None specifically mentioned'}
- Sleep & energy status today: ${dc.energyAndSleepToday || 'Balanced'}
- Cravings / taste mood: ${dc.cravings || 'None specified'}
- Preferred meal feel: ${dc.portionStyle || 'balanced'}
- Ingredients available at home: ${dc.availableIngredients || 'Standard Indian kitchen staples'}
- Wants variety today: ${dc.varietyMode ? 'YES — avoid repeating recent dishes' : 'Balanced'}
${dc.topicNote ? `- Context from AI Assistant conversation: ${dc.topicNote}` : ''}

${languageInstruction(params.lang)}

CRITICAL RULES:
- Analyze how their sleep, hydration, steps, logged symptoms/problems, medicines (e.g. taking tablets with/after food), conditions, and today's answers interact — and explain this clearly in "analysis"!
- Include Breakfast, Lunch, Snack (evening snack), and Dinner.
- Calibrate calories and portion sizes sensibly to the user's age, height, weight, activity level, and goals (never crash diets or starvation <1200 kcal/day).
- EVERY meal MUST include:
  1. "name": real dish name in target language
  2. "portionSize": clear household + gram/cup/piece portion in target language
  3. "kcal": realistic calorie estimate (number)
  4. "macros": realistic nutrients {"proteinG": number, "carbsG": number, "fatG": number, "fiberG": number}
  5. "vitaminsMinerals": 4-5 key vitamins & minerals with % daily value or mg/mcg (e.g. [{"name": "Vitamin C", "amount": "35% DV"}, {"name": "Iron", "amount": "22% DV"}, {"name": "Calcium", "amount": "18% DV"}, {"name": "Vitamin B12", "amount": "20% DV"}]) in target language
  6. "alternatives": 2 distinct realistic alternative dishes in target language
  7. "ingredients": ingredient list with quantities in target language
  8. "instructions": concise home preparation steps in target language
  9. "details": concise 1-sentence personalized reason linking THIS dish to the user's symptoms, behaviors, or goals in target language
- Return STRICT JSON matching this exact shape (no markdown fences):
{
  "notes": "warm 1-sentence personalized plan headline in target language",
  "analysis": {
    "healthSummary": "2 concise sentences analyzing their recorded wellness behaviors, symptoms/problems, medicines, and today's answers in target language",
    "behaviorInsights": [
      "Insight 1 linking hydration/sleep/activity to today's meals",
      "Insight 2 addressing their symptoms/conditions/discomforts or medicine-food timing",
      "Insight 3 matching calories/protein/cuisine/budget/ingredients"
    ],
    "hydrationAndTimingTip": "1 practical hydration & meal timing recommendation based on their recorded water intake & daily routine",
    "focusAreas": ["2-4 short focus tags in target language"]
  },
  "meals": [
    {
      "slot": "Breakfast",
      "name": "...",
      "portionSize": "...",
      "cuisine": "...",
      "kcal": 360,
      "macros": { "proteinG": 14, "carbsG": 48, "fatG": 10, "fiberG": 7 },
      "vitaminsMinerals": [
        { "name": "Iron", "amount": "22% DV" },
        { "name": "Vitamin C", "amount": "30% DV" },
        { "name": "Calcium", "amount": "18% DV" },
        { "name": "Folate (B9)", "amount": "24% DV" }
      ],
      "ingredients": ["..."],
      "instructions": "...",
      "details": "...",
      "alternatives": ["alt 1", "alt 2"],
      "tags": ["High fibre", "Balanced"]
    }
  ]
}`

  let response
  try {
    response = await generateWithFallback(
      ai,
      (model) => ({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          temperature: 0.7,
          maxOutputTokens: 3800,
        },
      }),
      (txt) => {
        try {
          const obj = JSON.parse(extractJsonObject(txt))
          const arr = Array.isArray(obj) ? obj : obj?.meals || obj?.plan?.meals
          return Array.isArray(arr) && arr.length > 0
        } catch {
          return false
        }
      },
    )
  } catch (err) {
    handleGeminiError(err)
  }

  const raw = response.text?.trim() || ''
  type RawMeal = {
    slot?: string
    name: string
    portionSize?: string
    cuisine?: string
    kcal?: number
    macros?: { proteinG?: number; carbsG?: number; fatG?: number; fiberG?: number }
    vitaminsMinerals?: unknown
    ingredients?: string[]
    instructions?: string
    details?: string
    alternatives?: string[]
    tags?: string[]
  }
  let parsed: {
    notes?: string
    plan?: { meals?: RawMeal[] }
    analysis?: {
      healthSummary?: string
      behaviorInsights?: string[]
      hydrationAndTimingTip?: string
      focusAreas?: string[]
    }
    meals?: RawMeal[]
  } | RawMeal[]

  try {
    parsed = JSON.parse(extractJsonObject(raw))
  } catch {
    throw new HttpError(502, 'Could not parse AI meal plan response. Please try again.')
  }

  const parsedObj = Array.isArray(parsed) ? {} : parsed
  const rawList = Array.isArray(parsed) ? parsed : parsedObj.meals || parsedObj.plan?.meals || []
  const rawMeals = rawList.slice(0, 4)
  if (rawMeals.length === 0) {
    throw new HttpError(502, 'AI did not return valid meal items.')
  }

  const SLOTS: Array<'Breakfast' | 'Lunch' | 'Snack' | 'Dinner'> = ['Breakfast', 'Lunch', 'Snack', 'Dinner']
  const meals: GeneratedDietMeal[] = rawMeals.map((m, idx) => {
    const matchedSlot = SLOTS.find((s) => s.toLowerCase() === String(m.slot || '').trim().toLowerCase()) || SLOTS[idx] || 'Meal'
    return {
      slot: matchedSlot as 'Breakfast' | 'Lunch' | 'Snack' | 'Dinner',
      name: String(m.name || 'Balanced meal'),
      portionSize: String(m.portionSize || '1 standard serving'),
      cuisine: String(m.cuisine || cuisine),
      kcal: Math.max(120, Math.min(1500, Number(m.kcal) || 380)),
      macros: {
        proteinG: Math.max(0, Math.round(Number(m.macros?.proteinG) || 12)),
        carbsG: Math.max(0, Math.round(Number(m.macros?.carbsG) || 45)),
        fatG: Math.max(0, Math.round(Number(m.macros?.fatG) || 10)),
        fiberG: Math.max(0, Math.round(Number(m.macros?.fiberG) || 6)),
      },
      vitaminsMinerals: normalizeVitaminsMinerals(m.vitaminsMinerals),
      ingredients: Array.isArray(m.ingredients) ? m.ingredients.slice(0, 10).map(String) : [],
      instructions: String(m.instructions || m.details || ''),
      details: String(m.details || ''),
      alternatives: Array.isArray(m.alternatives) ? m.alternatives.slice(0, 3).map(String) : [],
      tags: Array.isArray(m.tags) ? m.tags.slice(0, 3).map(String) : ['Balanced'],
      image: '',
    }
  })

  const analysis: GeneratedDietAnalysis = {
    healthSummary: String(parsedObj.analysis?.healthSummary || parsedObj.notes || ''),
    behaviorInsights: Array.isArray(parsedObj.analysis?.behaviorInsights)
      ? parsedObj.analysis!.behaviorInsights.slice(0, 4).map(String)
      : [],
    hydrationAndTimingTip: String(parsedObj.analysis?.hydrationAndTimingTip || ''),
    focusAreas: Array.isArray(parsedObj.analysis?.focusAreas) ? parsedObj.analysis!.focusAreas.slice(0, 4).map(String) : [],
  }

  return { notes: String(parsedObj.notes || ''), analysis, meals }
}

export async function replaceSingleDietMeal(params: {
  profile: Partial<IUserProfile> | null
  lang: string
  slot: 'Breakfast' | 'Lunch' | 'Snack' | 'Dinner'
  currentMealName: string
  otherMeals: string[]
  dietPreference: string
  dietaryRestrictions: string
  dislikedFoods?: string
  preferredCuisine?: string
  note?: string
}): Promise<GeneratedDietMeal> {
  const ai = getClient()
  const prompt = `Suggest ONE fresh Indian replacement meal for the "${params.slot}" slot.
Must be COMPLETELY DIFFERENT from: "${params.currentMealName}" and other meals today (${params.otherMeals.join(', ')}).
Diet preference: ${params.dietPreference} | Cuisine: ${params.preferredCuisine || 'Pan-Indian'}
Restrictions/allergies: ${params.dietaryRestrictions || params.profile?.allergies || 'None'}
Disliked foods to strictly avoid: ${params.dislikedFoods || params.profile?.dietProfile?.dislikedFoods || 'None'}
${params.note ? `User note for swap: ${params.note}` : ''}
${languageInstruction(params.lang)}

Return STRICT JSON matching:
{
  "slot": "${params.slot}",
  "name": "Dish name",
  "portionSize": "1 standard bowl / 2 rotis (exact household & gram estimate)",
  "cuisine": "Cuisine label",
  "imageQuery": "2-3 English words for culinary image search",
  "kcal": 350,
  "macros": { "proteinG": 14, "carbsG": 42, "fatG": 9, "fiberG": 6 },
  "vitaminsMinerals": [
    { "name": "Vitamin A", "amount": "25% DV" },
    { "name": "Iron", "amount": "20% DV" },
    { "name": "Calcium", "amount": "15% DV" }
  ],
  "ingredients": ["ingredient 1", "ingredient 2"],
  "instructions": "Simple preparation instructions",
  "details": "Short nutrition highlight",
  "alternatives": ["alt 1", "alt 2"],
  "tags": ["tag 1", "tag 2"]
}`

  let response
  try {
    response = await generateWithFallback(ai, (model) => ({
      model,
      contents: prompt,
      config: { responseMimeType: 'application/json', temperature: 0.75, maxOutputTokens: 1000 },
    }))
  } catch (err) {
    handleGeminiError(err)
  }

  let parsed: {
    name?: string
    portionSize?: string
    cuisine?: string
    imageQuery?: string
    kcal?: number
    macros?: { proteinG?: number; carbsG?: number; fatG?: number; fiberG?: number }
    vitaminsMinerals?: unknown
    ingredients?: string[]
    instructions?: string
    details?: string
    alternatives?: string[]
    tags?: string[]
  }
  try {
    parsed = JSON.parse(extractJsonObject(response.text?.trim() || '{}'))
  } catch {
    throw new HttpError(502, 'Could not parse meal replacement response.')
  }
  if (!parsed.name) throw new HttpError(502, 'AI could not generate an alternative meal.')

  return {
    slot: params.slot,
    name: String(parsed.name),
    portionSize: String(parsed.portionSize || '1 standard serving'),
    cuisine: String(parsed.cuisine || params.preferredCuisine || 'Indian'),
    kcal: Math.max(120, Math.min(1500, Number(parsed.kcal) || 360)),
    macros: {
      proteinG: Math.max(0, Math.round(Number(parsed.macros?.proteinG) || 12)),
      carbsG: Math.max(0, Math.round(Number(parsed.macros?.carbsG) || 40)),
      fatG: Math.max(0, Math.round(Number(parsed.macros?.fatG) || 9)),
      fiberG: Math.max(0, Math.round(Number(parsed.macros?.fiberG) || 6)),
    },
    vitaminsMinerals: normalizeVitaminsMinerals(parsed.vitaminsMinerals),
    ingredients: Array.isArray(parsed.ingredients) ? parsed.ingredients.slice(0, 10).map(String) : [],
    instructions: String(parsed.instructions || parsed.details || ''),
    details: String(parsed.details || ''),
    alternatives: Array.isArray(parsed.alternatives) ? parsed.alternatives.slice(0, 3).map(String) : [],
    tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 3).map(String) : ['Balanced'],
    image: '',
  }
}

export async function analyzeSingleMealNutrition(params: {
  name: string
  portionSize?: string
  slot?: string
  lang: string
}): Promise<{
  kcal: number
  macros: { proteinG: number; carbsG: number; fatG: number; fiberG: number }
  vitaminsMinerals: { name: string; amount: string }[]
  qualityTags: string[]
  balanceSummary: string
}> {
  const ai = getClient()
  const prompt = `Estimate realistic nutrition facts for this single meal:
Meal: "${params.name}"
Portion size: "${params.portionSize || '1 standard home serving'}"
Meal slot: "${params.slot || 'Meal'}"
${languageInstruction(params.lang)}

Return STRICT JSON matching:
{
  "kcal": 380,
  "macros": { "proteinG": 14, "carbsG": 48, "fatG": 11, "fiberG": 6 },
  "vitaminsMinerals": [
    { "name": "Iron", "amount": "22% DV" },
    { "name": "Vitamin C", "amount": "28% DV" },
    { "name": "Calcium", "amount": "16% DV" },
    { "name": "Vitamin B6", "amount": "18% DV" }
  ],
  "qualityTags": ["Home-cooked", "Fibre-rich"],
  "balanceSummary": "1 concise sentence evaluating protein, carb, fat, and vitamin balance of this meal in target language."
}`

  let response
  try {
    response = await generateWithFallback(
      ai,
      (model) => ({
        model,
        contents: prompt,
        config: { responseMimeType: 'application/json', temperature: 0.3, maxOutputTokens: 900 },
      }),
      (txt) => {
        try {
          const obj = JSON.parse(extractJsonObject(txt))
          return typeof obj === 'object' && obj !== null && (obj.kcal !== undefined || obj.macros !== undefined)
        } catch {
          return false
        }
      },
    )
  } catch (err) {
    handleGeminiError(err)
  }

  let parsed: {
    kcal?: number
    macros?: { proteinG?: number; carbsG?: number; fatG?: number; fiberG?: number }
    vitaminsMinerals?: unknown
    qualityTags?: unknown
    balanceSummary?: string
  }
  try {
    parsed = JSON.parse(extractJsonObject(response.text?.trim() || '{}'))
  } catch {
    throw new HttpError(502, 'Could not analyze meal nutrition right now.')
  }

  return {
    kcal: Math.max(40, Math.min(2500, Math.round(Number(parsed.kcal) || 320))),
    macros: {
      proteinG: Math.max(0, Math.round(Number(parsed.macros?.proteinG) || 10)),
      carbsG: Math.max(0, Math.round(Number(parsed.macros?.carbsG) || 40)),
      fatG: Math.max(0, Math.round(Number(parsed.macros?.fatG) || 9)),
      fiberG: Math.max(0, Math.round(Number(parsed.macros?.fiberG) || 5)),
    },
    vitaminsMinerals: normalizeVitaminsMinerals(parsed.vitaminsMinerals),
    qualityTags: Array.isArray(parsed.qualityTags) ? parsed.qualityTags.slice(0, 4).map(String) : ['Home-cooked'],
    balanceSummary: String(parsed.balanceSummary || ''),
  }
}

export async function generateAiWellnessInsights(params: {
  profile: Partial<IUserProfile> | null
  recentDays: Array<{ date: string; water: number; sleep?: number; steps?: number; activeMin?: number; mealsCount: number }>
  medicinesCount: number
  lang: string
}): Promise<{ insights: { title: string; body: string; href: string; icon: 'heart' | 'hydration' | 'brain' | 'medicine' | 'activity' | 'nutrition' }[] }> {
  const ai = getClient()

  const prompt = `Generate 3 gentle, practical, non-diagnostic wellness insights grounded ONLY in the user's actual logged records below.
Do NOT invent numbers or claim medical outcomes.
${languageInstruction(params.lang)}

User profile: ${buildProfileSummary(params.profile)}
Active medicines count: ${params.medicinesCount}
Recent 7 days logs: ${JSON.stringify(params.recentDays)}

Return STRICT JSON array under "insights" with fields:
{
  "insights": [
    { "title": "...", "body": "1-2 concise sentences", "href": "/diet|/medicines|/assistant|/profile", "icon": "hydration|brain|activity|medicine|nutrition|heart" }
  ]
}`

  let response
  try {
    response = await generateWithFallback(ai, (model) => ({
      model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.4,
        maxOutputTokens: 1500,
      },
    }))
  } catch (err) {
    handleGeminiError(err)
  }

  try {
    const parsed = JSON.parse(extractJsonObject(response.text?.trim() || '{}'))
    if (Array.isArray(parsed.insights)) {
      return { insights: parsed.insights.slice(0, 3) }
    }
  } catch {
    // ignore parse failure
  }
  throw new HttpError(502, 'Failed to generate AI insights.')
}

export async function explainSchemeWithAi(params: {
  schemeName: string
  eligibility: string[]
  benefit: string
  answers: Record<string, unknown>
  lang: string
}): Promise<string> {
  const ai = getClient()

  const prompt = `Explain in simple, encouraging words how the Indian government healthcare scheme "${params.schemeName}" might apply to this user based on their answers.
Scheme benefit: ${params.benefit}
Official eligibility rules: ${params.eligibility.join('; ')}
User questionnaire answers: ${JSON.stringify(params.answers)}
${languageInstruction(params.lang)}

IMPORTANT:
- NEVER guarantee approval or eligibility. State clearly that final verification happens on the official government portal or centre.
- Do NOT invent benefits or rules beyond the official rules above.
- Keep it under 150 words.`

  try {
    const response = await generateWithFallback(ai, (model) => ({
      model,
      contents: prompt,
      config: { temperature: 0.3, maxOutputTokens: 400 },
    }))
    return response.text?.trim() || ''
  } catch (err) {
    handleGeminiError(err)
  }
}

export async function generateSymptomAwarenessReport(params: {
  regions: string[]
  symptoms: string[]
  customDescription: string
  duration: string
  severity: 'mild' | 'moderate' | 'severe'
  painType: string
  associatedSymptoms: string[]
  followUpAnswers: Record<string, string>
  profile: Partial<IUserProfile> | null
  lang: string
}): Promise<{
  emergencyDetected: boolean
  report: {
    summary: string
    possibleGeneralExplanations: string[]
    warningSigns: string[]
    selfCareGuidance: string[]
    questionsForDoctor: string[]
    urgencyLevel: 'routine' | 'prompt_medical_review' | 'urgent_emergency'
    disclaimer: string
  }
}> {
  const combinedText = `${params.symptoms.join(' ')} ${params.customDescription} ${params.associatedSymptoms.join(' ')} ${Object.values(params.followUpAnswers).join(' ')}`
  const emergencyDetected = EMERGENCY_RE.test(combinedText) || (params.severity === 'severe' && params.regions.includes('chest'))

  const ai = getClient()

  const prompt = `You are Healix, an educational healthcare awareness companion.
A user completed an interactive body-map symptom awareness questionnaire:
- Body regions: ${params.regions.join(', ')}
- Selected symptoms: ${params.symptoms.join(', ') || 'None specified'}
- Custom description: ${params.customDescription || 'None'}
- Duration: ${params.duration}
- Severity: ${params.severity}
- Pain/discomfort character: ${params.painType}
- Associated symptoms: ${params.associatedSymptoms.join(', ') || 'None'}
- Follow-up answers: ${JSON.stringify(params.followUpAnswers)}
- Profile context: ${buildProfileSummary(params.profile)}

${languageInstruction(params.lang)}

STRICT SAFETY RULES:
1. NEVER provide a definitive medical diagnosis or tell the user "you have X condition".
2. NEVER prescribe medicines or specific drug dosages.
3. Highlight red-flag warning signs clearly; if severe/emergency features are present, set urgencyLevel to "urgent_emergency" and advise calling 112 / 108 or visiting an emergency room immediately.
4. Return STRICT JSON matching this exact shape (no markdown fences):
{
  "summary": "2-3 calm sentences summarizing what was reported and general educational context",
  "possibleGeneralExplanations": ["non-diagnostic general possibility 1", "possibility 2", "possibility 3"],
  "warningSigns": ["red flag 1 requiring urgent care", "red flag 2"],
  "selfCareGuidance": ["safe general comfort tip 1 (rest, hydration, monitoring)", "tip 2"],
  "questionsForDoctor": ["question 1 to ask a clinician", "question 2"],
  "urgencyLevel": "routine" | "prompt_medical_review" | "urgent_emergency",
  "disclaimer": "Clear reminder that this is educational awareness only and not a medical diagnosis."
}`

  let response
  try {
    response = await generateWithFallback(ai, (model) => ({
      model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.35,
        maxOutputTokens: 2200,
      },
    }))
  } catch (err) {
    handleGeminiError(err)
  }

  let parsed: {
    summary?: string
    possibleGeneralExplanations?: string[]
    warningSigns?: string[]
    selfCareGuidance?: string[]
    questionsForDoctor?: string[]
    urgencyLevel?: 'routine' | 'prompt_medical_review' | 'urgent_emergency'
    disclaimer?: string
  }

  try {
    parsed = JSON.parse(extractJsonObject(response.text?.trim() || '{}'))
  } catch {
    throw new HttpError(502, 'Could not parse AI symptom awareness report. Please try again.')
  }

  const urgency = emergencyDetected
    ? 'urgent_emergency'
    : parsed.urgencyLevel === 'urgent_emergency' || parsed.urgencyLevel === 'prompt_medical_review'
      ? parsed.urgencyLevel
      : 'routine'

  return {
    emergencyDetected: emergencyDetected || urgency === 'urgent_emergency',
    report: {
      summary: String(parsed.summary || 'Thank you for sharing your symptoms. Discuss persistent or worsening symptoms with a qualified doctor.'),
      possibleGeneralExplanations: Array.isArray(parsed.possibleGeneralExplanations)
        ? parsed.possibleGeneralExplanations.slice(0, 5).map(String)
        : [],
      warningSigns: Array.isArray(parsed.warningSigns) ? parsed.warningSigns.slice(0, 5).map(String) : [],
      selfCareGuidance: Array.isArray(parsed.selfCareGuidance) ? parsed.selfCareGuidance.slice(0, 5).map(String) : [],
      questionsForDoctor: Array.isArray(parsed.questionsForDoctor)
        ? parsed.questionsForDoctor.slice(0, 5).map(String)
        : [],
      urgencyLevel: urgency,
      disclaimer: String(
        parsed.disclaimer || 'Educational awareness only — not a medical diagnosis. Always consult a qualified doctor.',
      ),
    },
  }
}

export type PrescriptionTimingSlot = 'morning' | 'afternoon' | 'evening' | 'bedtime'

const TIMING_SLOT_DEFAULT_TIME: Record<PrescriptionTimingSlot, string> = {
  morning: '08:00',
  afternoon: '13:00',
  evening: '18:00',
  bedtime: '22:00',
}

export interface ScannedMedicineCandidate {
  name: string
  strength: string
  dosage: string
  frequency: string
  timingSlots: PrescriptionTimingSlot[]
  times: string[]
  durationDays: number | null
  instructions: string
  confidence: 'high' | 'uncertain'
  uncertainFields: string[]
}

export async function scanPrescriptionOrMedicine(params: {
  filePath: string
  mimeType: string
  extractedText?: string
  lang: string
}): Promise<{
  doctorName: string
  prescriptionDate: string
  specialInstructions: string
  candidates: ScannedMedicineCandidate[]
  warnings: string[]
}> {
  const ai = getClient()

  const prompt = `Inspect the attached prescription or medicine strip/box carefully.
Extract ONLY the medicines and prescription details that are clearly readable.
STRICT SAFETY RULES:
1. NEVER guess illegible handwriting, blurry text, faded ink, or cut-off labels.
2. NEVER invent a medicine name, strength, dosage, duration, doctor name, or date that is not clearly visible. Leave unreadable or missing fields as empty string "" or null.
3. For any medicine where ANY field is uncertain or missing on the prescription, set "confidence": "uncertain" and include those exact field keys in "uncertainFields" from ["name", "strength", "dosage", "frequency", "timing", "duration", "instructions"].
4. Map clearly printed intake timings into "timingSlots" using ["morning", "afternoon", "evening", "bedtime"] (for example: OD/morning -> ["morning"], BD -> ["morning", "evening"], TDS -> ["morning", "afternoon", "evening"], HS/bedtime -> ["bedtime"]). Leave "timingSlots" as [] if timing is not printed.
5. Extract "durationDays" ONLY if a clear duration (e.g., "5 days", "x 7d", "10 days", "2 weeks" -> 14) is printed; otherwise null.
6. Extract "doctorName", "prescriptionDate" (YYYY-MM-DD if possible, else exact readable date or ""), and "specialInstructions" (dietary/follow-up notes on prescription) ONLY if readable.
7. Do NOT recommend or modify prescribed dosages.
${languageInstruction(params.lang)}

${params.extractedText ? `Extracted PDF text:\n${params.extractedText.slice(0, 8000)}` : ''}

Return STRICT JSON (no markdown fences):
{
  "doctorName": "",
  "prescriptionDate": "",
  "specialInstructions": "",
  "candidates": [
    {
      "name": "Medicine name",
      "strength": "e.g. 500 mg (or empty if unreadable)",
      "dosage": "e.g. 1 tablet (or empty if unreadable)",
      "frequency": "Daily | Twice daily | Three times daily | Bedtime | Weekly | As needed | ",
      "timingSlots": ["morning"],
      "durationDays": 5,
      "instructions": "e.g. After food",
      "confidence": "high" | "uncertain",
      "uncertainFields": []
    }
  ],
  "warnings": ["Any readability warning or note for the user to verify with their pharmacist/doctor"]
}`

  const parts: Array<{ text?: string; inlineData?: { data: string; mimeType: string } }> = [{ text: prompt }]
  const isImage = params.mimeType.startsWith('image/')
  const isPdf = params.mimeType === 'application/pdf'
  if ((isImage || isPdf) && fs.existsSync(params.filePath)) {
    const stat = fs.statSync(params.filePath)
    if (stat.size <= 9 * 1024 * 1024) {
      parts.push({
        inlineData: {
          data: fs.readFileSync(params.filePath).toString('base64'),
          mimeType: params.mimeType,
        },
      })
    }
  }

  let response
  try {
    response = await generateWithFallback(ai, (model) => ({
      model,
      contents: [{ role: 'user', parts }],
      config: {
        responseMimeType: 'application/json',
        temperature: 0.1,
        maxOutputTokens: 2600,
      },
    }))
  } catch (err) {
    handleGeminiError(err)
  }

  try {
    const parsed = JSON.parse(extractJsonObject(response.text?.trim() || '{}')) as {
      doctorName?: string
      prescriptionDate?: string
      specialInstructions?: string
      candidates?: Array<Partial<ScannedMedicineCandidate>>
      warnings?: string[]
    }

    const allowedSlots = new Set<PrescriptionTimingSlot>(['morning', 'afternoon', 'evening', 'bedtime'])
    const cleanUnclear = (val: unknown) => {
      const s = String(val ?? '').trim()
      return /^\[?(unclear|illegible|unknown|n\/a|none)\]?$/i.test(s) ? '' : s
    }

    const candidates: ScannedMedicineCandidate[] = (parsed.candidates || [])
      .filter((c) => cleanUnclear(c.name).length > 0)
      .slice(0, 12)
      .map((c) => {
        const name = cleanUnclear(c.name)
        const strength = cleanUnclear(c.strength)
        const dosage = cleanUnclear(c.dosage)
        const frequency = cleanUnclear(c.frequency)
        const instructions = cleanUnclear(c.instructions)
        const timingSlots = Array.isArray(c.timingSlots)
          ? Array.from(
              new Set(
                c.timingSlots
                  .map((s) => String(s).toLowerCase().trim() as PrescriptionTimingSlot)
                  .filter((s) => allowedSlots.has(s)),
              ),
            )
          : []
        const times = Array.from(
          new Set(
            timingSlots
              .map((s) => TIMING_SLOT_DEFAULT_TIME[s])
              .concat(
                Array.isArray(c.times)
                  ? c.times.map((t) => String(t).trim()).filter((t) => /^\d{2}:\d{2}$/.test(t))
                  : [],
              ),
          ),
        ).sort()

        const rawDur = typeof c.durationDays === 'number' ? c.durationDays : Number(c.durationDays)
        const durationDays =
          Number.isFinite(rawDur) && rawDur >= 1 && rawDur <= 365 ? Math.round(rawDur) : null

        const uncertainSet = new Set<string>(
          Array.isArray(c.uncertainFields) ? c.uncertainFields.map((f) => String(f).trim().toLowerCase()) : [],
        )
        if (!strength) uncertainSet.add('strength')
        if (!dosage) uncertainSet.add('dosage')
        if (timingSlots.length === 0 && times.length === 0) uncertainSet.add('timing')

        const confidence: 'high' | 'uncertain' =
          c.confidence === 'high' && uncertainSet.size === 0 ? 'high' : 'uncertain'

        return {
          name,
          strength,
          dosage,
          frequency: frequency || (timingSlots.length === 2 ? 'Twice daily' : timingSlots.length >= 3 ? 'Three times daily' : 'Daily'),
          timingSlots,
          times,
          durationDays,
          instructions,
          confidence,
          uncertainFields: Array.from(uncertainSet),
        }
      })

    const warnings = Array.isArray(parsed.warnings) ? parsed.warnings.map(String).slice(0, 6) : []
    return {
      doctorName: cleanUnclear(parsed.doctorName),
      prescriptionDate: cleanUnclear(parsed.prescriptionDate),
      specialInstructions: cleanUnclear(parsed.specialInstructions),
      candidates,
      warnings,
    }
  } catch {
    throw new HttpError(502, 'Could not parse medicine scan results. Please enter details manually.')
  }
}

export async function generatePersonalizedLifestyleRoutine(params: {
  profile: Partial<IUserProfile> | null
  durationWeeks: 1 | 2
  goalFocus: string
  dailyMinutes: number
  latestDietSummary?: string
  recentSymptoms?: string[]
  medicinesSummary?: string
  lang: string
}): Promise<{
  goalFocus: string
  summary: string
  dailyStepGuidance: string
  dailySchedule: Array<{ timeWindow: string; activity: string; purpose: string }>
  days: Array<{
    day: number
    label: string
    focus: string
    mealHabit: string
    movementAndSteps: string
    mindfulnessAndRest: string
  }>
}> {
  const ai = getClient()
  const totalDays = params.durationWeeks === 2 ? 14 : 7
  const prompt = `Create a genuine, practical ${totalDays}-day (${params.durationWeeks}-week) personalized diet & daily lifestyle routine tailored to this user's Healix profile.
USER CONTEXT:
- Profile: ${buildProfileSummary(params.profile)}
- Daily time available for routine & movement: ~${params.dailyMinutes} minutes/day
- Primary focus: ${params.goalFocus}
- Latest AI Diet Plan summary: ${params.latestDietSummary || 'Balanced homemade Indian meals'}
- Recent symptom notes: ${params.recentSymptoms?.length ? params.recentSymptoms.join('; ') : 'None'}
- Active medicines/schedule: ${params.medicinesSummary || 'None'}
${languageInstruction(params.lang)}

IMPORTANT RULES:
- Include ALL ${totalDays} days (Day 1 to Day ${totalDays}).
- Include a tailored "dailyStepGuidance" mentioning recommended daily steps/walking pace naturally (e.g., 6,500–8,000 gentle steps split across short post-meal walks) WITHOUT asking them to use a manual step counter.
- Adapt intensity safely if recent symptoms or medical conditions are listed.
- Return STRICT JSON (no markdown fences):
{
  "goalFocus": "${params.goalFocus}",
  "summary": "2 concise sentences connecting their diet, sleep/hydration routine, and realistic movement plan in target language",
  "dailyStepGuidance": "1-2 sentences mentioning daily step guidance and post-meal walking timing tailored to their health & age",
  "dailySchedule": [
    { "timeWindow": "Morning (7:00 AM)", "activity": "...", "purpose": "..." },
    { "timeWindow": "Midday (1:00 PM)", "activity": "...", "purpose": "..." },
    { "timeWindow": "Evening (5:30 PM)", "activity": "...", "purpose": "..." },
    { "timeWindow": "Night (10:00 PM)", "activity": "...", "purpose": "..." }
  ],
  "days": [
    {
      "day": 1,
      "label": "Day 1",
      "focus": "...",
      "mealHabit": "...",
      "movementAndSteps": "...",
      "mindfulnessAndRest": "..."
    }
  ]
}`

  let response
  try {
    response = await generateWithFallback(
      ai,
      (model) => ({
        model,
        contents: prompt,
        config: { responseMimeType: 'application/json', temperature: 0.65, maxOutputTokens: 4200 },
      }),
      (txt) => {
        try {
          const o = JSON.parse(extractJsonObject(txt))
          return Array.isArray(o?.days) && o.days.length >= 5
        } catch {
          return false
        }
      },
    )
  } catch (err) {
    handleGeminiError(err)
  }

  let parsed: {
    goalFocus?: string
    summary?: string
    dailyStepGuidance?: string
    dailySchedule?: Array<{ timeWindow?: string; activity?: string; purpose?: string }>
    days?: Array<{
      day?: number
      label?: string
      focus?: string
      mealHabit?: string
      movementAndSteps?: string
      mindfulnessAndRest?: string
    }>
  }
  try {
    parsed = JSON.parse(extractJsonObject(response.text?.trim() || '{}'))
  } catch {
    throw new HttpError(502, 'Could not parse AI routine plan. Please try again.')
  }

  const days = (parsed.days || []).slice(0, totalDays).map((d, i) => ({
    day: Number(d.day) || i + 1,
    label: String(d.label || `Day ${i + 1}`),
    focus: String(d.focus || params.goalFocus),
    mealHabit: String(d.mealHabit || ''),
    movementAndSteps: String(d.movementAndSteps || ''),
    mindfulnessAndRest: String(d.mindfulnessAndRest || ''),
  }))
  if (days.length === 0) throw new HttpError(502, 'AI returned an empty routine.')

  return {
    goalFocus: String(parsed.goalFocus || params.goalFocus),
    summary: String(parsed.summary || ''),
    dailyStepGuidance: String(parsed.dailyStepGuidance || ''),
    dailySchedule: Array.isArray(parsed.dailySchedule)
      ? parsed.dailySchedule.slice(0, 6).map((s) => ({
          timeWindow: String(s.timeWindow || ''),
          activity: String(s.activity || ''),
          purpose: String(s.purpose || ''),
        }))
      : [],
    days,
  }
}

export async function generatePersonalizedWellnessFlow(params: {
  profile: Partial<IUserProfile> | null
  goalFocus: string
  totalMinutes: number
  dietPlanSummary?: string
  recentSymptoms?: Array<{ regions: string[]; symptoms: string[]; severity: string }>
  sleepHours?: number | null
  lang: string
}): Promise<{
  title: string
  goalFocus: string
  totalMinutes: number
  dietAlignmentNote: string
  safetyNote: string
  stepMention: string
  steps: Array<{
    order: number
    kind: 'exercise' | 'meditation' | 'follow_up_exercise' | 'recovery'
    title: string
    durationMin: number
    instructions: string
    transitionNote: string
    searchQuery: string
    videoCategory: 'Yoga' | 'Stretching' | 'Walking' | 'Workouts' | 'Meditation' | 'Relaxation'
  }>
}> {
  const ai = getClient()
  const hasSevere = params.recentSymptoms?.some((s) => s.severity === 'severe')
  const symptomStr = params.recentSymptoms?.length
    ? params.recentSymptoms.map((s) => `[${s.severity}] ${s.regions.join(', ')}: ${s.symptoms.join(', ')}`).join(' | ')
    : 'None reported'

  const prompt = `Design a personalized, AI-guided Yoga, Exercise & Meditation Sequence (~${params.totalMinutes} minutes total) tailored directly to the user's current diet plan, health profile, sleep, and symptoms.
USER CONTEXT:
- Profile: ${buildProfileSummary(params.profile)}
- Goal / Focus today: ${params.goalFocus}
- Current AI Diet Plan & meals: ${params.dietPlanSummary || 'Balanced everyday diet'}
- Recent sleep: ${params.sleepHours !== null && params.sleepHours !== undefined ? `${params.sleepHours} hrs` : 'Not logged'}
- Recent symptom check-ins: ${symptomStr}
${hasSevere ? 'IMPORTANT SAFETY RULE: User recently logged SEVERE symptoms — keep the sequence ultra-gentle restorative breathing/relaxation ONLY and emphasize consulting a clinician first.' : ''}
${languageInstruction(params.lang)}

REQUIRED FLOW STRUCTURE (STRICTLY FOLLOW THIS SEQUENCE):
1. Step 1 ("kind": "exercise"): Opening physical exercise / warm-up or yoga poses suited to their body & diet timing.
2. Step 2 ("kind": "meditation"): ~5-minute focused meditation / pranayama to calm the nervous system & focus energy.
3. Step 3 ("kind": "follow_up_exercise"): Targeted follow-up exercise or yoga sequence AFTER meditation (explaining why this comes right after meditation to match their diet & goals).
4. Step 4 ("kind": "recovery"): Closing restorative meditation, breathing cool-down, or digestion/sleep relaxation.

Return STRICT JSON (no markdown fences):
{
  "title": "Personalized sequence title in target language",
  "goalFocus": "${params.goalFocus}",
  "totalMinutes": ${params.totalMinutes},
  "dietAlignmentNote": "2 sentences explaining how this sequence pairs with their diet/nutrition and energy needs",
  "safetyNote": "1 concise safety & listening-to-body note",
  "stepMention": "Recommended gentle daily walking/step note paired with this flow",
  "steps": [
    {
      "order": 1,
      "kind": "exercise",
      "title": "...",
      "durationMin": 8,
      "instructions": "Clear, specific posture/movement instructions in target language",
      "transitionNote": "Why to move into 5-minute meditation next",
      "searchQuery": "concise English YouTube query (4-6 words)",
      "videoCategory": "Yoga"
    }
  ]
}`

  let response
  try {
    response = await generateWithFallback(
      ai,
      (model) => ({
        model,
        contents: prompt,
        config: { responseMimeType: 'application/json', temperature: 0.6, maxOutputTokens: 2500 },
      }),
      (txt) => {
        try {
          const o = JSON.parse(extractJsonObject(txt))
          return Array.isArray(o?.steps) && o.steps.length >= 3
        } catch {
          return false
        }
      },
    )
  } catch (err) {
    handleGeminiError(err)
  }

  let parsed: {
    title?: string
    goalFocus?: string
    totalMinutes?: number
    dietAlignmentNote?: string
    safetyNote?: string
    stepMention?: string
    steps?: Array<{
      order?: number
      kind?: string
      title?: string
      durationMin?: number
      instructions?: string
      transitionNote?: string
      searchQuery?: string
      videoCategory?: string
    }>
  }
  try {
    parsed = JSON.parse(extractJsonObject(response.text?.trim() || '{}'))
  } catch {
    throw new HttpError(502, 'Could not parse wellness sequence. Please try again.')
  }

  const VALID_KINDS = ['exercise', 'meditation', 'follow_up_exercise', 'recovery'] as const
  const VALID_CATS = ['Yoga', 'Stretching', 'Walking', 'Workouts', 'Meditation', 'Relaxation'] as const

  const steps = (parsed.steps || []).slice(0, 6).map((st, idx) => {
    const kind = VALID_KINDS.includes(st.kind as (typeof VALID_KINDS)[number])
      ? (st.kind as (typeof VALID_KINDS)[number])
      : VALID_KINDS[Math.min(idx, 3)]
    const videoCategory = VALID_CATS.includes(st.videoCategory as (typeof VALID_CATS)[number])
      ? (st.videoCategory as (typeof VALID_CATS)[number])
      : kind === 'meditation' || kind === 'recovery'
        ? 'Meditation'
        : 'Yoga'
    return {
      order: Number(st.order) || idx + 1,
      kind,
      title: String(st.title || `Step ${idx + 1}`),
      durationMin: Math.max(2, Math.min(45, Math.round(Number(st.durationMin) || 5))),
      instructions: String(st.instructions || ''),
      transitionNote: String(st.transitionNote || ''),
      searchQuery: String(st.searchQuery || `${videoCategory} guided routine beginner`),
      videoCategory,
    }
  })

  if (steps.length === 0) throw new HttpError(502, 'AI could not generate a wellness flow.')

  return {
    title: String(parsed.title || 'Personalized Yoga, Exercise & Meditation Flow'),
    goalFocus: String(parsed.goalFocus || params.goalFocus),
    totalMinutes: Math.max(10, Math.min(90, Number(parsed.totalMinutes) || params.totalMinutes)),
    dietAlignmentNote: String(parsed.dietAlignmentNote || ''),
    safetyNote: String(parsed.safetyNote || 'Move comfortably and stop if you feel dizziness, sharp pain, or shortness of breath.'),
    stepMention: String(parsed.stepMention || ''),
    steps,
  }
}

export async function answerWellnessQuestionWithAi(params: {
  question: string
  profile: Partial<IUserProfile> | null
  dietPlanSummary?: string
  recentSymptoms?: string[]
  lang: string
}): Promise<{ answer: string }> {
  const ai = getClient()
  const prompt = `You are Healix's supportive yoga, exercise, meditation & holistic nutrition coach.
Analyze the user's question alongside their recorded profile, diet, and symptoms, and give a clear, practical, structured answer.
NEVER diagnose diseases or tell someone to exercise through severe pain or chest/breathing warning signs.
User Profile: ${buildProfileSummary(params.profile)}
Latest Diet Plan: ${params.dietPlanSummary || 'Not generated yet'}
Recent Symptoms: ${params.recentSymptoms?.length ? params.recentSymptoms.join('; ') : 'None'}
${languageInstruction(params.lang)}

User's Question: "${params.question}"`

  const response = await generateWithFallback(ai, (model) => ({
    model,
    contents: prompt,
    config: { temperature: 0.45, maxOutputTokens: 900 },
  }))
  const answer = response.text?.trim()
  if (!answer) throw new HttpError(502, 'AI coach returned an empty response.')
  return { answer }
}

export async function generateDoctorReadySummary(params: {
  userName: string
  profile: Partial<IUserProfile> | null
  readings: Array<{ type: string; value: string; unit: string; measuredAt: Date | string; notes?: string }>
  medicines: Array<{ name: string; dosage: string; frequency: string; instructions?: string }>
  symptoms: Array<{ bodyPart?: string; symptoms?: string[]; severity?: string; createdAt?: Date | string }>
  reportNames: string[]
  lang: string
}): Promise<{ summary: string }> {
  const ai = getClient()
  const readingsTxt = params.readings.length
    ? params.readings
        .slice(0, 10)
        .map((r) => `${r.type}: ${r.value} ${r.unit} (${new Date(r.measuredAt).toLocaleDateString('en-IN')})`)
        .join('; ')
    : 'No readings logged'
  const medsTxt = params.medicines.length
    ? params.medicines.map((m) => `${m.name} ${m.dosage} (${m.frequency}${m.instructions ? `, ${m.instructions}` : ''})`).join('; ')
    : 'None'
  const symTxt = params.symptoms.length
    ? params.symptoms
        .slice(0, 6)
        .map((s) => `${s.bodyPart || 'General'}: ${(s.symptoms || []).join(', ')} (${s.severity || 'unknown'})`)
        .join('; ')
    : 'None'

  const prompt = `Create a clear, concise, Doctor-Ready Health Summary for a patient preparing for an appointment.
Patient: ${params.userName}
Profile: ${buildProfileSummary(params.profile)}
Recent Vitals/Readings: ${readingsTxt}
Active Medicines: ${medsTxt}
Recent Symptoms: ${symTxt}
Uploaded Reports: ${params.reportNames.length ? params.reportNames.join(', ') : 'None'}

Format cleanly with short bullet sections:
1. Key Patient Snapshot & Allergies/Conditions
2. Flagged / Noteworthy Readings (highlight any elevated/low BP or blood sugar)
3. Current Medications & Recent Symptoms
4. Suggested Questions for the Doctor
Do NOT diagnose. ${languageInstruction(params.lang)}`

  const response = await generateWithFallback(ai, (model) => ({
    model,
    contents: prompt,
    config: { temperature: 0.35, maxOutputTokens: 900 },
  }))
  const summary = response.text?.trim()
  if (!summary) throw new HttpError(502, 'AI could not generate health summary.')
  return { summary }
}

export async function checkMedicineInteractions(params: {
  medicines: Array<{ name: string; dosage: string; frequency: string; instructions?: string }>
  candidateName?: string
  allergies?: string
  conditions?: string
  lang: string
}): Promise<{
  warnings: Array<{ severity: 'high' | 'moderate' | 'info'; title: string; detail: string }>
  summary: string
}> {
  const ai = getClient()
  const list = params.medicines.map((m) => `${m.name} (${m.dosage}, ${m.frequency}${m.instructions ? `, ${m.instructions}` : ''})`)
  if (params.candidateName?.trim()) list.push(`Proposed/New: ${params.candidateName.trim()}`)

  const prompt = `Review the following patient medication list for potential drug-drug interactions, duplicate active ingredients, allergy conflicts, or meal-timing cautions.
Medicines: ${list.join('; ')}
Known Allergies: ${params.allergies || 'None recorded'}
Medical Conditions: ${params.conditions || 'None recorded'}

Return STRICT JSON only (no markdown):
{
  "summary": "1-2 sentence overview",
  "warnings": [
    { "severity": "high" | "moderate" | "info", "title": "short title", "detail": "concise clinical caution" }
  ]
}
Be conservative and remind the patient to confirm with a pharmacist or doctor. ${languageInstruction(params.lang)}`

  const response = await generateWithFallback(
    ai,
    (model) => ({
      model,
      contents: prompt,
      config: { temperature: 0.25, maxOutputTokens: 900, responseMimeType: 'application/json' },
    }),
    (txt) => {
      try {
        JSON.parse(extractJsonObject(txt))
        return true
      } catch {
        return false
      }
    },
  )
  const parsed = JSON.parse(extractJsonObject(response.text || '{}')) as {
    summary?: string
    warnings?: Array<{ severity?: string; title?: string; detail?: string }>
  }
  if (!parsed) throw new HttpError(502, 'AI could not parse medication interaction check.')

  const warnings = (parsed.warnings || []).map((w) => ({
    severity: (['high', 'moderate', 'info'].includes(String(w.severity)) ? w.severity : 'info') as 'high' | 'moderate' | 'info',
    title: String(w.title || 'Medication note'),
    detail: String(w.detail || ''),
  }))
  return { summary: String(parsed.summary || ''), warnings }
}

export async function generateConsultationSummary(params: {
  messages: Array<{ role: string; text: string }>
  symptoms: Array<{ bodyPart?: string; symptoms?: string[]; severity?: string; createdAt?: Date | string }>
  profile: Partial<IUserProfile> | null
  lang: string
}): Promise<{ summary: string }> {
  const ai = getClient()
  const chatTxt = params.messages
    .slice(-12)
    .map((m) => `${m.role === 'user' ? 'Patient' : 'Assistant'}: ${m.text.slice(0, 300)}`)
    .join('\n')
  const symTxt = params.symptoms.length
    ? params.symptoms.slice(0, 6).map((s) => `${s.bodyPart}: ${(s.symptoms || []).join(', ')} (${s.severity})`).join('; ')
    : 'None'

  const prompt = `Summarize this patient's recent Healix conversation and logged symptoms into a concise **Doctor Consultation Note** they can show at their clinic visit.
Profile: ${buildProfileSummary(params.profile)}
Recent Symptom Logs: ${symTxt}
Conversation Excerpt:
${chatTxt || 'No chat messages yet'}

Include: Chief Concern, Duration/Pattern, Self-Care Tried, and 3 Questions to Ask the Doctor. Do NOT diagnose. ${languageInstruction(params.lang)}`

  const response = await generateWithFallback(ai, (model) => ({
    model,
    contents: prompt,
    config: { temperature: 0.35, maxOutputTokens: 800 },
  }))
  const summary = response.text?.trim()
  if (!summary) throw new HttpError(502, 'AI could not generate consultation summary.')
  return { summary }
}

export async function analyzeFaceAndWellnessImage(params: {
  imageBase64: string
  mimeType: string
  focusArea: string
  notes?: string
  previousScanSummary?: string
  profile: Partial<IUserProfile> | null
  lang: string
}): Promise<{
  identifiedSubject: string
  progressComparison?: string
  observations: Array<{ zone: string; finding: string; status: 'normal' | 'attention' }>
  homeRemedies: string[]
  exercisesAndRoutines: Array<{ title: string; duration: string; steps: string }>
  dietaryRecommendations: string[]
  dailyRoutinePlan: string
  careSuggestions: string[]
  hydrationSleepTip: string
  mappedRegions: string[]
  disclaimer: string
}> {
  const ai = getClient()
  const focusMap: Record<string, string> = {
    full_face_posture: 'Complete Facial (Eyes, Under-Eye, Oral/Teeth, Nose, Skin) & Body Posture Scan',
    eyes_undereye: 'Eyes & Under-Eye (fatigue, puffiness, dark circles, eye strain, redness cues)',
    oral_teeth: 'Oral, Teeth & Lips (lip hydration, visible teeth/gum hygiene cues, smile symmetry)',
    nose_sinus: 'Nose & Sinus Area (nasal bridge/skin redness, dryness, breathing comfort cues)',
    facial_skin: 'Facial Skin & Forehead (hydration, oiliness, dryness, blemishes, skin tone evenness)',
    body_posture: 'Neck, Shoulders & Body Posture (head tilt, slouching, shoulder alignment)',
    face: 'Complete Facial (Eyes, Under-Eye, Oral/Teeth, Nose, Skin) Wellness Scan',
    hair_scalp: 'Hair & Scalp wellness cues',
    eyes_oral: 'Eyes, Under-Eye & Oral/Teeth hydration cues',
    skin_nails: 'Facial Skin & Nail appearance cues',
    posture: 'Neck, Shoulders & Body Posture alignment',
  }
  const focusLabel = focusMap[params.focusArea] || focusMap.full_face_posture

  const prompt = `You are Healix's AI Face & Posture Wellness Scanner & Identifier.
Analyze this user-submitted photo for NON-DIAGNOSTIC general wellness observations only.
Focus area requested: ${focusLabel}.
User notes: ${params.notes || 'None'}
Previous Scan History Context (compare changes if available): ${params.previousScanSummary || 'No prior scan — this is the baseline scan.'}
User Profile: ${buildProfileSummary(params.profile)}

RULES:
- Carefully evaluate visible cues across the requested zones:
  * Eyes & Under-Eye (strain, puffiness, dark circles, redness, hydration, swelling)
  * Oral, Teeth & Lips (if visible: lip dryness/chapping, oral/dental hygiene observations, swelling)
  * Nose & Sinus area (dryness, redness around nostrils/bridge, puffiness)
  * Facial Skin (hydration, oiliness, dryness, irritation, blemishes, swelling/inflammation)
  * Neck, Shoulders & Body Posture (if upper body visible: forward-head tilt, shoulder level symmetry, slouching)
- If ANY swelling, puffiness, fluid retention, or tension is observed (under eyes, cheeks, jaw, neck), include SPECIAL targeted anti-swelling exercises in "exercisesAndRoutines" (such as Facial Lymphatic Drainage Massage, Under-Eye Acupressure & Gentle Sweeps, Chin Tucks & Neck Drainage Stretches, and Cold-to-Warm Contrast Compress guidance).
- If "Previous Scan History Context" is provided, compare the current scan against the previous scan in "progressComparison" (highlight what improved, stayed consistent, or newly needs care).
- Do NOT perform medical diagnosis or biometric identity recognition. Only describe observable wellness cues.
- If a specific zone (like teeth or shoulders) isn't clearly visible in the photo, briefly note that and evaluate what IS visible.
- Map relevant zones to Healix 3D body regions ONLY from this exact list:
  ["hair_scalp", "head", "neck_throat", "chest", "abdomen", "pelvis", "left_arm", "right_arm", "left_leg", "right_leg", "upper_back", "lower_back", "skin_general", "feet_toes"]
- Always include an explicit non-diagnostic disclaimer.

Return STRICT JSON only (no markdown):
{
  "identifiedSubject": "Concise 1-sentence visual wellness summary",
  "progressComparison": "1-2 sentence comparison vs previous scan (or baseline note if first scan)",
  "observations": [
    { "zone": "Eyes & Under-Eye", "finding": "Detailed observation of eyes/under-eye puffiness, dark circles, or strain", "status": "normal" | "attention" },
    { "zone": "Oral, Teeth & Lips", "finding": "Observation of lip hydration, chapping, or visible oral/dental cues", "status": "normal" | "attention" },
    { "zone": "Nose & Sinus", "finding": "Observation around nasal bridge/nostrils (redness, dryness, congestion cues)", "status": "normal" | "attention" },
    { "zone": "Facial Skin", "finding": "Observation of skin hydration, oiliness, dryness, blemishes, or tone", "status": "normal" | "attention" },
    { "zone": "Neck & Body Posture", "finding": "Observation of head tilt, slouching, or shoulder alignment if visible", "status": "normal" | "attention" }
  ],
  "homeRemedies": [
    "3-4 gentle Indian & natural home remedies tailored to what is seen (e.g. chilled cucumber or rose-water cotton compress for under-eyes, warm honey/aloe hydration for dry lips/skin, saline/tulsi steam for nasal comfort)"
  ],
  "exercisesAndRoutines": [
    { "title": "e.g. 20-20-20 Eye Palming / Chin Tucks / Facial Lymphatic Massage", "duration": "2-5 min", "steps": "Step-by-step gentle exercise instructions" }
  ],
  "dietaryRecommendations": [
    "3-4 specific foods, vitamins, or hydration nutrients to resolve the detected issues (e.g. iron & vitamin C rich amla/palak for under-eye fatigue, omega-3 walnuts/flaxseeds for skin hydration, calcium/protein for posture)"
  ],
  "dailyRoutinePlan": "1 short morning & evening self-care routine tying together diet, hydration, rest, and remedies",
  "careSuggestions": ["3 practical daily habit tips"],
  "hydrationSleepTip": "1 practical lifestyle tip linked to hydration or rest",
  "mappedRegions": ["head", "skin_general"],
  "disclaimer": "Experimental wellness observation only — not a medical diagnosis. Consult a qualified clinician for any persistent or severe concern."
}
${languageInstruction(params.lang)}`

  const response = await generateWithFallback(
    ai,
    (model) => ({
      model,
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            { inlineData: { data: params.imageBase64, mimeType: params.mimeType } },
          ],
        },
      ],
      config: { temperature: 0.3, maxOutputTokens: 1200, responseMimeType: 'application/json' },
    }),
    (txt) => {
      try {
        JSON.parse(extractJsonObject(txt))
        return true
      } catch {
        return false
      }
    },
  )

  const parsed = JSON.parse(extractJsonObject(response.text || '{}')) as {
    identifiedSubject?: string
    progressComparison?: string
    observations?: Array<{ zone?: string; finding?: string; status?: string }>
    homeRemedies?: string[]
    exercisesAndRoutines?: Array<{ title?: string; duration?: string; steps?: string }>
    dietaryRecommendations?: string[]
    dailyRoutinePlan?: string
    careSuggestions?: string[]
    hydrationSleepTip?: string
    mappedRegions?: string[]
    disclaimer?: string
  }

  const validRegions = new Set([
    'hair_scalp',
    'head',
    'neck_throat',
    'chest',
    'abdomen',
    'pelvis',
    'left_arm',
    'right_arm',
    'left_leg',
    'right_leg',
    'upper_back',
    'lower_back',
    'skin_general',
    'feet_toes',
  ])

  const mappedRegions = (parsed.mappedRegions || []).filter((r) => validRegions.has(r))
  if (mappedRegions.length === 0) mappedRegions.push('head')

  return {
    identifiedSubject: String(parsed.identifiedSubject || 'Facial & posture wellness scan completed.'),
    progressComparison: parsed.progressComparison ? String(parsed.progressComparison) : undefined,
    observations: (parsed.observations || []).slice(0, 6).map((o) => ({
      zone: String(o.zone || 'General'),
      finding: String(o.finding || ''),
      status: o.status === 'attention' ? 'attention' : 'normal',
    })),
    homeRemedies: (parsed.homeRemedies || []).slice(0, 5).map(String),
    exercisesAndRoutines: (parsed.exercisesAndRoutines || []).slice(0, 4).map((ex) => ({
      title: String(ex.title || 'Guided Micro-Exercise'),
      duration: String(ex.duration || '3 min'),
      steps: String(ex.steps || ''),
    })),
    dietaryRecommendations: (parsed.dietaryRecommendations || []).slice(0, 5).map(String),
    dailyRoutinePlan: String(parsed.dailyRoutinePlan || ''),
    careSuggestions: (parsed.careSuggestions || []).slice(0, 5).map(String),
    hydrationSleepTip: String(parsed.hydrationSleepTip || ''),
    mappedRegions,
    disclaimer: String(
      parsed.disclaimer ||
        'Experimental wellness observation only — not a medical diagnosis. Consult a clinician for persistent concerns.',
    ),
  }
}

export async function detectHealthPatterns(params: {
  profile: Partial<IUserProfile> | null
  days: Array<{ date: string; water: number; sleep?: number; steps?: number; activeMin?: number; mealsCount: number }>
  symptoms: Array<{ regions: string[]; symptoms: string[]; severity: string; createdAt: Date | string }>
  medicines: Array<{ name: string; dosage: string; frequency: string }>
  lang: string
}): Promise<{
  overview: string
  patterns: Array<{ category: string; pattern: string; impact: string; action: string; severity: 'positive' | 'watch' | 'attention' }>
}> {
  const ai = getClient()
  const daysTxt = params.days.length
    ? params.days
        .slice(0, 14)
        .map((d) => `${d.date}: water=${d.water}, sleep=${d.sleep ?? 'n/a'}h, steps=${d.steps ?? 0}, meals=${d.mealsCount}`)
        .join('; ')
    : 'No recent daily logs yet'
  const symTxt = params.symptoms.length
    ? params.symptoms.map((s) => `${s.regions.join('/')} (${s.symptoms.join(', ')}, ${s.severity})`).join('; ')
    : 'No recent symptom checks'
  const medsTxt = params.medicines.length
    ? params.medicines.map((m) => `${m.name} (${m.dosage}, ${m.frequency})`).join('; ')
    : 'None'

  const prompt = `You are Healix's Health Pattern Detection engine.
Analyze the user's real behavioral logs, sleep/water/activity trends, symptoms, and medicines to detect meaningful habits and health correlations.
Profile: ${buildProfileSummary(params.profile)}
Recent Days: ${daysTxt}
Symptom Checks: ${symTxt}
Medicines: ${medsTxt}

Return STRICT JSON only (no markdown):
{
  "overview": "2-sentence summary of the user's overall behavioral rhythm and health patterns",
  "patterns": [
    {
      "category": "Hydration | Sleep | Symptoms | Medication | Nutrition",
      "pattern": "what behavior or correlation was detected",
      "impact": "why it matters for their health",
      "action": "1 concrete, realistic next step",
      "severity": "positive" | "watch" | "attention"
    }
  ]
}
Include 3 to 5 clear patterns grounded strictly in the provided data (if logs are sparse, note what patterns are emerging and what to track next). Do NOT diagnose.
${languageInstruction(params.lang)}`

  const response = await generateWithFallback(
    ai,
    (model) => ({
      model,
      contents: prompt,
      config: { temperature: 0.35, maxOutputTokens: 1000, responseMimeType: 'application/json' },
    }),
    (txt) => {
      try {
        JSON.parse(extractJsonObject(txt))
        return true
      } catch {
        return false
      }
    },
  )

  const parsed = JSON.parse(extractJsonObject(response.text || '{}')) as {
    overview?: string
    patterns?: Array<{ category?: string; pattern?: string; impact?: string; action?: string; severity?: string }>
  }

  return {
    overview: String(parsed.overview || 'Behavioral and health trend analysis complete.'),
    patterns: (parsed.patterns || []).slice(0, 6).map((p) => ({
      category: String(p.category || 'Habit'),
      pattern: String(p.pattern || ''),
      impact: String(p.impact || ''),
      action: String(p.action || ''),
      severity: (['positive', 'watch', 'attention'].includes(String(p.severity)) ? p.severity : 'watch') as
        | 'positive'
        | 'watch'
        | 'attention',
    })),
  }
}

export async function verifyHealthMyth(params: {
  claim: string
  profile: Partial<IUserProfile> | null
  lang: string
}): Promise<{
  verdict: 'Myth' | 'Fact' | 'Nuanced'
  headline: string
  explanation: string
  safeTakeaway: string
}> {
  const ai = getClient()
  const prompt = `You are Healix's Evidence-Based Health Myth Buster.
Evaluate this health claim or common belief fairly and accurately in plain language:
Claim: "${params.claim}"
User Profile context (for safe relevance): ${buildProfileSummary(params.profile)}

Return STRICT JSON only (no markdown):
{
  "verdict": "Myth" | "Fact" | "Nuanced",
  "headline": "Clear 1-sentence verdict",
  "explanation": "2-4 sentences explaining the medical/physiological science simply",
  "safeTakeaway": "1 practical, safe guideline for everyday life"
}
Never diagnose or recommend stopping prescribed medicines.
${languageInstruction(params.lang, params.claim)}`

  const response = await generateWithFallback(
    ai,
    (model) => ({
      model,
      contents: prompt,
      config: { temperature: 0.3, maxOutputTokens: 700, responseMimeType: 'application/json' },
    }),
    (txt) => {
      try {
        JSON.parse(extractJsonObject(txt))
        return true
      } catch {
        return false
      }
    },
  )

  const parsed = JSON.parse(extractJsonObject(response.text || '{}')) as {
    verdict?: string
    headline?: string
    explanation?: string
    safeTakeaway?: string
  }
  const verdict = parsed.verdict === 'Myth' || parsed.verdict === 'Fact' ? parsed.verdict : 'Nuanced'
  return {
    verdict,
    headline: String(parsed.headline || ''),
    explanation: String(parsed.explanation || ''),
    safeTakeaway: String(parsed.safeTakeaway || ''),
  }
}

export async function generateDoctorVisitPrep(params: {
  visitGoal: string
  profile: Partial<IUserProfile> | null
  symptoms: Array<{ regions: string[]; symptoms: string[]; severity: string }>
  medicines: Array<{ name: string; dosage: string; frequency: string }>
  recentChat: Array<{ role: string; text: string }>
  lang: string
}): Promise<{
  clinicalSnapshot: string
  questionsToAsk: string[]
  recordsToBring: string[]
  redFlagsToMention: string[]
}> {
  const ai = getClient()
  const symTxt = params.symptoms.length
    ? params.symptoms.slice(0, 6).map((s) => `${s.regions.join(', ')}: ${s.symptoms.join(', ')} (${s.severity})`).join('; ')
    : 'None recorded'
  const medsTxt = params.medicines.length
    ? params.medicines.map((m) => `${m.name} ${m.dosage} (${m.frequency})`).join('; ')
    : 'None'
  const chatTxt = params.recentChat
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'Patient' : 'Assistant'}: ${m.text.slice(0, 220)}`)
    .join('\n')

  const prompt = `You are Healix's Doctor Visit Prep assistant.
Help the patient prepare for an upcoming consultation so they don't forget key symptoms or questions.
Visit Focus / Reason: ${params.visitGoal || 'General medical review'}
Profile: ${buildProfileSummary(params.profile)}
Recent Symptoms: ${symTxt}
Active Medicines: ${medsTxt}
Recent Assistant Discussion:
${chatTxt || 'None'}

Return STRICT JSON only (no markdown):
{
  "clinicalSnapshot": "2-3 sentence concise summary the patient can read or hand to the doctor",
  "questionsToAsk": ["5-6 specific, practical questions tailored to their symptoms, meds, and visit focus"],
  "recordsToBring": ["3-4 documents, readings, or medicine strips to carry"],
  "redFlagsToMention": ["2-3 warning signs or medication side effects to highlight if applicable"]
}
Do NOT diagnose. ${languageInstruction(params.lang, params.visitGoal)}`

  const response = await generateWithFallback(
    ai,
    (model) => ({
      model,
      contents: prompt,
      config: { temperature: 0.35, maxOutputTokens: 900, responseMimeType: 'application/json' },
    }),
    (txt) => {
      try {
        JSON.parse(extractJsonObject(txt))
        return true
      } catch {
        return false
      }
    },
  )

  const parsed = JSON.parse(extractJsonObject(response.text || '{}')) as {
    clinicalSnapshot?: string
    questionsToAsk?: string[]
    recordsToBring?: string[]
    redFlagsToMention?: string[]
  }

  return {
    clinicalSnapshot: String(parsed.clinicalSnapshot || ''),
    questionsToAsk: (parsed.questionsToAsk || []).slice(0, 8).map(String),
    recordsToBring: (parsed.recordsToBring || []).slice(0, 6).map(String),
    redFlagsToMention: (parsed.redFlagsToMention || []).slice(0, 5).map(String),
  }
}

export type VoiceHelperRoute =
  | '/doctors'
  | '/medicines'
  | '/nearby'
  | '/symptoms'
  | '/diet'
  | '/wellness'
  | '/profile'
  | '/schemes'
  | '/dashboard'
  | '/assistant'

export interface VoiceDoctorMatch {
  id: string
  name: string
  specialty: string
  hospital?: string
  address: string
  rating?: number
  userRatingCount?: number
  distanceMeters?: number
  phone?: string
  googleMapsUri?: string
  source: 'places' | 'directory'
}

export interface VoiceIntentResult {
  action: 'navigate' | 'read_page' | 'answer' | 'doctors_found'
  route?: VoiceHelperRoute
  navigateUrl?: string
  title: string
  spokenMessage: string
  steps: string[]
  emergencyDetected?: boolean
  matchedIssue?: string
  cityQuery?: string
  dietTopic?: string
  doctors?: VoiceDoctorMatch[]
  locationUsed?: string
  intentType?:
    | 'find_doctor'
    | 'book_appointment'
    | 'make_diet'
    | 'water_hydration'
    | 'sleep_alarm'
    | 'activity_routine'
    | 'scan_prescription'
    | 'add_medicine'
    | 'symptom_check'
    | 'face_scanner'
    | 'nearby_care'
    | 'schemes'
    | 'profile_reports'
    | 'dashboard'
    | 'assistant_chat'
    | 'read_page'
    | 'health_answer'
}

export async function resolveVoiceHelperIntent(params: {
  query: string
  currentPath?: string
  lang: string
  profile: Partial<IUserProfile> | null
}): Promise<VoiceIntentResult> {
  const ai = getClient()
  const prompt = `You are HEALIX Voice Helper assisting a patient (often an elderly patient) using voice commands in an Indian healthcare app.
Analyze what the user actually wants to DO, extract key parameters (health issue/doctor specialty, Indian city/area if mentioned, diet goal if mentioned), and pick the exact action.

USER UTTERANCE: "${params.query.replace(/"/g, "'")}"
CURRENT PAGE: ${params.currentPath || '/dashboard'}
PATIENT CONTEXT: ${buildProfileSummary(params.profile)}

INTENT TYPES:
1. "find_doctor" — User wants to FIND, SEARCH, or GET RECOMMENDATIONS for a doctor/specialist (e.g. "find me a fever doctor", "best skin specialist near me", "good cardiologist in Pune", "who is a good dentist nearby").
   -> Set action="navigate", route="/doctors", extract "issue" (e.g. "Fever & General Physician", "Heart & Cardiology", "Skin & Dermatology", "Dental Care", "Bone & Orthopedics", "Eye & Ophthalmology", "ENT", "Pediatrics", "Gynecology", "Neurology", "Diabetes & Thyroid", "General Physician") and optional "cityQuery" (only if explicitly spoken). The backend will run a live Places + verified doctor lookup and return top-rated doctors!
2. "book_appointment" — User explicitly wants to BOOK / SCHEDULE an appointment (e.g. "I want to book an appointment", "book fever doctor visit").
   -> Set action="navigate", route="/doctors", extract "issue" and "cityQuery" if mentioned.
3. "make_diet" — User wants a personalized meal/diet plan created or opened (e.g. "make a diet for me", "create a weight loss vegetarian diet plan", "diet for high sugar").
   -> Set action="navigate", route="/diet", extract "dietTopic" (concise goal/topic if stated).
4. "water_hydration" — Water reminder / hydration tracker -> action="navigate", route="/diet".
5. "sleep_alarm" — Sleep / bedtime alarm or sleep tracking -> action="navigate", route="/diet".
6. "activity_routine" — 1-2 week exercise / walking lifestyle routine -> action="navigate", route="/diet".
7. "scan_prescription" — Scan or upload a prescription OCR -> action="navigate", route="/medicines".
8. "add_medicine" — View/add medicine reminders or dosage stock -> action="navigate", route="/medicines".
9. "symptom_check" — Check body pain or symptoms on 3D map -> action="navigate", route="/symptoms".
10. "face_scanner" — AI face & posture wellness scan -> action="navigate", route="/symptoms".
11. "nearby_care" — Emergency SOS, ambulance, nearby hospital, diagnostic lab, pharmacy -> action="navigate", route="/nearby".
12. "schemes" — Government health schemes / Ayushman Bharat -> action="navigate", route="/schemes".
13. "profile_reports" — Profile, vitals, medical reports, emergency contact -> action="navigate", route="/profile".
14. "dashboard" — Go home / dashboard -> action="navigate", route="/dashboard".
15. "assistant_chat" — Open AI chat / myth buster / doctor visit prep -> action="navigate", route="/assistant".
16. "read_page" — Read/speak current screen aloud -> action="read_page".
17. "health_answer" — Purely a general educational health question (without wanting to find a doctor, build a diet, or open a tool) -> action="answer" (2-3 non-diagnostic sentences + 2-3 safe tips).

RULES:
- Emergency phrases (chest pain, difficulty breathing, unconscious, stroke, severe bleeding, ambulance) -> emergencyDetected: true, intentType: "nearby_care", action: "navigate", route: "/nearby".
- ${languageInstruction(params.lang, params.query)}

Return STRICT JSON only:
{
  "intentType": "find_doctor",
  "action": "navigate" | "read_page" | "answer",
  "route": "/doctors",
  "issue": "optional health issue or specialty",
  "cityQuery": "optional city or area if mentioned",
  "dietTopic": "optional diet goal if mentioned",
  "title": "Short heading",
  "spokenMessage": "Clear friendly spoken message in the requested language",
  "steps": ["Step 1 ...", "Step 2 ..."],
  "emergencyDetected": false
}`

  const response = await generateWithFallback(
    ai,
    (model) => ({
      model,
      contents: prompt,
      config: { temperature: 0.15, maxOutputTokens: 600, responseMimeType: 'application/json' },
    }),
    (txt) => {
      try {
        JSON.parse(extractJsonObject(txt))
        return true
      } catch {
        return false
      }
    },
  )

  const parsed = JSON.parse(extractJsonObject(response.text || '{}')) as Partial<VoiceIntentResult> & { issue?: string }
  const validRoutes = new Set<VoiceHelperRoute>([
    '/doctors',
    '/medicines',
    '/nearby',
    '/symptoms',
    '/diet',
    '/wellness',
    '/profile',
    '/schemes',
    '/dashboard',
    '/assistant',
  ])
  const action = parsed.action === 'read_page' || parsed.action === 'answer' ? parsed.action : 'navigate'
  const route = parsed.route && validRoutes.has(parsed.route) ? parsed.route : action === 'navigate' ? '/dashboard' : undefined
  return {
    action,
    route,
    intentType: parsed.intentType,
    matchedIssue: parsed.issue ? String(parsed.issue).trim().slice(0, 100) : undefined,
    cityQuery: parsed.cityQuery ? String(parsed.cityQuery).trim().slice(0, 80) : undefined,
    dietTopic: parsed.dietTopic ? String(parsed.dietTopic).trim().slice(0, 120) : undefined,
    title: String(parsed.title || 'Voice Helper').slice(0, 100),
    spokenMessage: String(parsed.spokenMessage || 'Opening that section for you now.').slice(0, 500),
    steps: Array.isArray(parsed.steps) ? parsed.steps.slice(0, 4).map(String) : [],
    emergencyDetected: Boolean(parsed.emergencyDetected || EMERGENCY_RE.test(params.query)),
  }
}
