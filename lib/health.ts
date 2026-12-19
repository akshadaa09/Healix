export type FieldValue = string // a real value, '' (empty), 'unknown' or 'later'

export type ProfileConsent = {
  healthDataGranted: boolean
  aiContextGranted: boolean
  consentedAt?: string
  version: string
}

export type ReminderSoundId = 'soft-chime' | 'water-drop' | 'medical-beep' | 'morning-bell'

export type RecurringVisitReminder = {
  id: string
  title: string
  category: 'Vaccination' | 'Dialysis / Kidney' | 'Diagnostic Lab' | 'Doctor Visit'
  frequency: 'One-time' | 'Weekly' | 'Every 2 weeks' | 'Monthly'
  startDate: string
  endDate?: string
  time: string
  clinic?: string
  notes?: string
  enabled: boolean
}

export type ReminderSettings = {
  hydrationEnabled?: boolean
  hydrationIntervalMin?: number
  hydrationStartTime?: string
  hydrationEndTime?: string
  hydrationSound?: ReminderSoundId
  sleepBedtimeEnabled?: boolean
  sleepWakeEnabled?: boolean
  sleepSound?: ReminderSoundId
  sleepWakeSound?: ReminderSoundId
  medicineAlarmEnabled?: boolean
  medicineSound?: ReminderSoundId
  speakAlerts?: boolean
  caregiverName?: string
  caregiverPhone?: string
  recurringVisits?: RecurringVisitReminder[]
}

export type Profile = {
  fullName: string
  dob: string
  age: string
  gender: string
  phone?: string
  email?: string
  address?: string
  pinCode?: string
  location: string
  language: string
  preferredLanguage?: string
  height: FieldValue
  weight: FieldValue
  bloodGroup: FieldValue
  bloodPressure: FieldValue
  bloodSugar: FieldValue
  heartRate?: FieldValue
  pulseRate?: FieldValue
  bodyTemperature?: FieldValue
  oxygenSaturation?: FieldValue
  allergies: FieldValue
  conditions: FieldValue
  medications: FieldValue
  previousSurgeries: FieldValue
  food: string
  dietaryRestrictions: string
  sleepRoutine: string
  activityLevel: string
  waterIntake: string
  waterGoalGlasses?: number
  waterGlassMl?: number
  fluidRestrictionEnabled?: boolean
  fluidRestrictionNote?: string
  sleepScheduleBedtime?: string
  sleepScheduleWakeTime?: string
  quietHoursStart?: string
  quietHoursEnd?: string
  timezone?: string
  emergencyContactName?: string
  emergencyContactPhone?: string
  emergencyContactRelation?: string
  goals: string[]
  dietProfile?: {
    nutritionOnboarded: boolean
    preferredCuisine: string
    budget: string
    dislikedFoods: string
    interactionCount: number
    favoriteMeals: FavoriteDietMeal[]
  }
  reminderSettings?: ReminderSettings
  consent?: ProfileConsent
  whatsapp?: {
    optIn: boolean
    phone: string
    notifyAppointments: boolean
    notifyMedicines: boolean
  }
}

export const EMPTY_PROFILE: Profile = {
  fullName: '',
  dob: '',
  age: '',
  gender: '',
  address: '',
  pinCode: '',
  location: '',
  language: 'English',
  preferredLanguage: 'en',
  height: '',
  weight: '',
  bloodGroup: '',
  bloodPressure: '',
  bloodSugar: '',
  allergies: '',
  conditions: '',
  medications: '',
  previousSurgeries: '',
  food: '',
  dietaryRestrictions: '',
  sleepRoutine: '',
  activityLevel: '',
  waterIntake: '',
  waterGoalGlasses: 8,
  goals: [],
  consent: { healthDataGranted: false, aiContextGranted: true, version: '1.0' },
}

export type HealthReading = {
  id: string
  type: 'blood_pressure' | 'blood_glucose' | 'weight' | 'height' | 'other'
  label: string
  value: string
  unit: string
  measuredAt: string
  source: 'self-reported' | 'lab-report' | 'clinic' | 'device'
  notes: string
}

export type Medicine = {
  id: string
  name: string
  dosage: string
  frequency?: string
  times: string[]
  instructions: string
  startDate: string
  endDate?: string
  refillDate?: string
  remainingDoses?: number | null
  remindersEnabled?: boolean
  prescriptionId?: string
}

export type DoseStatus = 'taken' | 'missed' | 'snoozed'

export type MealDigestiveFeedback =
  | 'light_energetic'
  | 'satisfied'
  | 'heavy_full'
  | 'acidity_bloating'
  | 'still_hungry'

export type NutrientMicronutrient = { name: string; amount: string }

export type MealMacros = { proteinG: number; carbsG: number; fatG: number; fiberG: number }

export type Meal = {
  id: string
  slot: string
  name: string
  kcal: number
  portionSize?: string
  hungerBefore?: 'mild' | 'moderate' | 'very_hungry'
  digestiveFeedback?: MealDigestiveFeedback
  qualityTags?: string[]
  notes?: string
  macros?: MealMacros
  vitaminsMinerals?: NutrientMicronutrient[]
  balanceSummary?: string
}

export type FavoriteDietMeal = {
  id: string
  slot: string
  name: string
  cuisine?: string
  kcal: number
  ingredients?: string[]
  instructions?: string
  tags: string[]
  image: string
}

export type DietPlanMeal = {
  slot: 'Breakfast' | 'Lunch' | 'Snack' | 'Dinner'
  name: string
  portionSize?: string
  cuisine?: string
  kcal: number
  macros?: MealMacros
  vitaminsMinerals?: NutrientMicronutrient[]
  ingredients?: string[]
  instructions?: string
  details: string
  alternatives: string[]
  tags: string[]
  image: string
}

export type DietPlanAnalysis = {
  healthSummary: string
  behaviorInsights: string[]
  hydrationAndTimingTip: string
  focusAreas: string[]
  recordedSignals?: {
    avgWaterGlasses?: number
    waterGoal?: number
    avgSleepHours?: number
    avgSteps?: number
    activeMedicinesCount?: number
    recentSymptomsCount?: number
  }
}

export type DietPlan = {
  id: string
  date: string
  dietPreference: string
  dietaryRestrictions: string
  goals: string[]
  aiGenerated: boolean
  notes: string
  analysis?: DietPlanAnalysis
  meals: DietPlanMeal[]
}

export type DayLog = {
  water: number
  sleep?: number
  steps?: number
  activeMin?: number
  meals: Meal[]
}

export type PointsEntry = { key: string; label: string; points: number; date: string }

export type ChatMessage = {
  role: 'user' | 'assistant'
  content: string
  ts: number
  attachment?: string
  emergencyDetected?: boolean
}

export type Conversation = {
  id: string
  title: string
  language?: string
  createdAt: number
  messages: ChatMessage[]
}

export type Appointment = {
  id: string
  doctorId: string
  doctorName?: string
  doctorSpecialty?: string
  hospital?: string
  city?: string
  phone?: string
  date: string
  time: string
  mode: 'In-clinic' | 'Video'
  reason: string
  status?: 'requested' | 'confirmed' | 'in_consultation' | 'completed' | 'rescheduled' | 'cancelled'
  doctorNote?: string
  referenceCode?: string
}

export type AppNotification = {
  id: string
  type: 'medicine_reminder' | 'missed_dose' | 'appointment' | 'badge' | 'wellness'
  title: string
  body: string
  href?: string
  read: boolean
  createdAt: string
}

export type PrescriptionTimingSlot = 'morning' | 'afternoon' | 'evening' | 'bedtime'

export type ExtractedPrescriptionMedicine = {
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
  savedMedicineId?: string
}

export type PrescriptionItem = {
  id: string
  name: string
  date: string
  category?: 'prescription' | 'report'
  mimeType?: string
  sizeBytes?: number
  doctorName?: string
  prescriptionDate?: string
  specialInstructions?: string
  warnings?: string[]
  scanStatus?: 'uploaded' | 'pending_review' | 'verified'
  confirmedAt?: string
  extractedMedicines?: ExtractedPrescriptionMedicine[]
}

export type SymptomAssessmentItem = {
  id: string
  view: 'front' | 'back' | 'both'
  regions: string[]
  symptoms: string[]
  customDescription: string
  duration: string
  severity: 'mild' | 'moderate' | 'severe'
  painType: string
  associatedSymptoms: string[]
  followUpAnswers?: Record<string, string>
  language: string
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
  createdAt: string
}

export type UserData = {
  profile: Profile
  onboarded: boolean
  medicines: Medicine[]
  doseLogs: Record<string, DoseStatus>
  points: PointsEntry[]
  days: Record<string, DayLog>
  manualChallenges: Record<string, string[]>
  recoveries: string[]
  chats: Conversation[]
  appointments: Appointment[]
  visited: string[]
  seenBadges: string[]
  prescriptions: PrescriptionItem[]
  savedSchemeSlugs: string[]
  healthReadings: HealthReading[]
  dietPlans: DietPlan[]
  notifications: AppNotification[]
  symptomAssessments: SymptomAssessmentItem[]
}

export const WATER_GOAL = 8
export const STEP_GOAL = 7000
export const SLEEP_GOAL = 7

export function dateKey(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function shiftDate(key: string, delta: number): string {
  const [y, m, d] = key.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  date.setDate(date.getDate() + delta)
  return dateKey(date)
}

export function emptyDay(): DayLog {
  return { water: 0, meals: [] }
}

export const CHALLENGES = [
  { id: 'hydration', title: 'Hydration challenge', detail: `Drink ${WATER_GOAL} glasses of water`, points: 20, auto: true },
  { id: 'eating', title: 'Healthy eating challenge', detail: 'Log 3 balanced meals', points: 20, auto: true },
  { id: 'movement', title: 'Daily movement challenge', detail: 'Move for 30 active minutes', points: 20, auto: true },
  { id: 'sleep', title: 'Sleep routine challenge', detail: 'Wind down screen-free by 10:30 PM', points: 15, auto: false },
] as const

export type ChallengeId = (typeof CHALLENGES)[number]['id']

export function completedChallenges(data: UserData, date: string, waterGoal = data.profile.waterGoalGlasses || WATER_GOAL): ChallengeId[] {
  const day = data.days[date] ?? emptyDay()
  const done: ChallengeId[] = []
  if (day.water >= waterGoal) done.push('hydration')
  if (day.meals.length >= 3) done.push('eating')
  if ((day.activeMin ?? 0) >= 30) done.push('movement')
  if ((data.manualChallenges[date] ?? []).includes('sleep')) done.push('sleep')
  return done
}

export function reconcileChallenges(data: UserData, date: string): UserData {
  const done = completedChallenges(data, date)
  let points = data.points
  for (const c of CHALLENGES) {
    const key = `challenge-${c.id}-${date}`
    const has = points.some((p) => p.key === key)
    if (done.includes(c.id) && !has) {
      points = [...points, { key, label: `${c.title} completed`, points: c.points, date }]
    } else if (!done.includes(c.id) && has) {
      points = points.filter((p) => p.key !== key)
    }
  }
  return points === data.points ? data : { ...data, points }
}

export function isActiveDay(data: UserData, date: string) {
  return completedChallenges(data, date).length > 0 || data.recoveries.includes(date)
}

export function currentStreak(data: UserData, today = dateKey()): number {
  let cursor = isActiveDay(data, today) ? today : shiftDate(today, -1)
  let streak = 0
  while (isActiveDay(data, cursor)) {
    streak++
    cursor = shiftDate(cursor, -1)
  }
  return streak
}

export function longestStreak(data: UserData): number {
  const dates = new Set([...Object.keys(data.days), ...data.recoveries])
  let best = 0
  for (const d of dates) {
    if (!isActiveDay(data, d) || isActiveDay(data, shiftDate(d, -1))) continue
    let len = 0
    let c = d
    while (isActiveDay(data, c)) {
      len++
      c = shiftDate(c, 1)
    }
    best = Math.max(best, len)
  }
  return best
}

export function canRecoverStreak(data: UserData, today = dateKey()) {
  const yesterday = shiftDate(today, -1)
  const before = shiftDate(today, -2)
  const recentRecovery = data.recoveries.some((r) => r >= shiftDate(today, -7))
  return !isActiveDay(data, yesterday) && isActiveDay(data, before) && !recentRecovery
}

export function totalPoints(data: UserData) {
  return data.points.reduce((s, p) => s + p.points, 0)
}

export const BADGES = [
  { id: 'hydration-hero', title: 'Hydration Hero', detail: `Reach ${WATER_GOAL} glasses on 3 days`, icon: 'hydration' },
  { id: 'sleep-champion', title: 'Sleep Champion', detail: `Log ${SLEEP_GOAL}+ hours of sleep on 3 nights`, icon: 'brain' },
  { id: 'consistency-star', title: 'Consistency Star', detail: 'Keep a 5-day wellness streak', icon: 'activity' },
  { id: 'wellness-explorer', title: 'Wellness Explorer', detail: 'Visit all six Healix modules', icon: 'assistant' },
  { id: 'mindful-medicine', title: 'Mindful Medicine', detail: 'Log 10 medicine doses', icon: 'medicine' },
] as const

export function badgeProgress(data: UserData): Record<string, { value: number; target: number }> {
  const days = Object.values(data.days)
  const goal = data.profile.waterGoalGlasses || WATER_GOAL
  return {
    'hydration-hero': { value: days.filter((d) => d.water >= goal).length, target: 3 },
    'sleep-champion': { value: days.filter((d) => (d.sleep ?? 0) >= SLEEP_GOAL).length, target: 3 },
    'consistency-star': { value: Math.max(currentStreak(data), longestStreak(data)), target: 5 },
    'wellness-explorer': { value: data.visited.length, target: 6 },
    'mindful-medicine': { value: Object.values(data.doseLogs).filter((s) => s === 'taken').length, target: 10 },
  }
}

export function unlockedBadges(data: UserData): string[] {
  const p = badgeProgress(data)
  return BADGES.filter((b) => p[b.id].value >= p[b.id].target).map((b) => b.id)
}

export function isMissingValue(v: string | undefined) {
  return !v || v === 'unknown' || v === 'later'
}

export function displayValue(v: string | undefined, labels: { unknown: string; later: string; empty: string }) {
  if (!v) return labels.empty
  if (v === 'unknown') return labels.unknown
  if (v === 'later') return labels.later
  return v
}

export function uid() {
  return Math.random().toString(36).slice(2, 10)
}
