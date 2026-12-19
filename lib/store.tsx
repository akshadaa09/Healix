'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ApiError, apiFetch, setStoredToken } from './api'
import { signOutFirebaseUnified } from './firebase'
import {
  dateKey,
  emptyDay,
  reconcileChallenges,
  type AppNotification,
  type Appointment,
  type ChatMessage,
  type Conversation,
  type DayLog,
  type DietPlan,
  type DietPlanMeal,
  type DoseStatus,
  type FavoriteDietMeal,
  type HealthReading,
  type Meal,
  type Medicine,
  type Profile,
  type SymptomAssessmentItem,
  type UserData,
} from './health'
import { EN_DICT, getLangMeta, isLang, translate, translateExact, type Lang, type TKey } from './i18n'

type Account = {
  id: string
  name: string
  email: string
  phoneNumber?: string
  role: 'user' | 'admin'
  authProviders?: string[]
  firebaseLinked?: boolean
  emailVerified?: boolean
  phoneVerified?: boolean
  hasPassword?: boolean
}
type Session = { email: string; userId: string }

export type SignupPayload = {
  name: string
  email: string
  phoneNumber: string
  dob: string
  age: string
  gender?: string
  password: string
  emailVerificationToken?: string
  firebasePhoneIdToken?: string
}

const LANG_STORAGE_KEY = 'healix:lang'

type AuthResult = { ok: true } | { ok: false; error: string }

type MeResponse = UserData & {
  user: Account
}

type Ctx = {
  hydrated: boolean
  lang: Lang
  setLang: (l: Lang) => void
  t: (k: TKey) => string
  tr: (englishText: string) => string
  session: Session | null
  account: Account | null
  data: UserData | null
  today: string
  refreshMe: () => Promise<void>
  login: (email: string, password: string, remember: boolean) => Promise<AuthResult>
  signup: (payload: SignupPayload) => Promise<AuthResult>
  loginWithFirebase: (idToken: string, opts?: { remember?: boolean; displayName?: string }) => Promise<AuthResult>
  linkWithFirebase: (idToken: string) => Promise<AuthResult>
  logout: () => Promise<void>
  updateProfile: (p: Partial<Profile>) => Promise<boolean>
  completeOnboarding: (p: Profile) => Promise<boolean>
  deleteHealthData: () => Promise<boolean>
  addHealthReading: (reading: Omit<HealthReading, 'id'>) => Promise<boolean>
  deleteHealthReading: (id: string) => Promise<boolean>
  addWater: (delta: number) => Promise<void>
  setWaterGoal: (goal: number) => Promise<void>
  logDay: (patch: Partial<Omit<DayLog, 'meals' | 'water'>>) => Promise<void>
  addMeal: (meal: Omit<Meal, 'id'>) => Promise<void>
  updateMeal: (id: string, patch: Partial<Omit<Meal, 'id'>>) => Promise<void>
  removeMeal: (id: string) => Promise<void>
  generateDietPlan: (opts: {
    dietPreference: string
    dietaryRestrictions: string
    preferredCuisine?: string
    budget?: string
    dislikedFoods?: string
    goals: string[]
    dailyContext?: {
      wantToEat?: string
      currentConcerns?: string
      energyAndSleepToday?: string
      cravings?: string
      portionStyle?: 'light' | 'balanced' | 'filling'
      availableIngredients?: string
      varietyMode?: boolean
      topicNote?: string
    }
  }) => Promise<DietPlan | null>
  replaceDietMeal: (planId: string, slot: 'Breakfast' | 'Lunch' | 'Snack' | 'Dinner', note?: string) => Promise<DietPlan | null>
  saveFavoriteMeal: (meal: DietPlanMeal) => Promise<boolean>
  removeFavoriteMeal: (id: string) => Promise<boolean>
  toggleManualChallenge: (id: string) => Promise<void>
  setDose: (medId: string, time: string, status: DoseStatus | null, date?: string) => Promise<void>
  addMedicine: (m: Omit<Medicine, 'id'>) => Promise<boolean>
  updateMedicine: (id: string, m: Partial<Medicine>) => Promise<boolean>
  removeMedicine: (id: string) => Promise<boolean>
  recoverStreak: () => Promise<void>
  visitModule: (id: string) => Promise<void>
  uploadDocument: (file: File, category: 'prescription' | 'report') => Promise<{ id: string; name: string } | null>
  deletePrescription: (id: string) => Promise<boolean>
  sendChat: (opts: {
    conversationId?: string
    message: string
    attachmentId?: string
    includeSymptoms?: boolean
    assessmentId?: string
  }) => Promise<Conversation | null>
  deleteConversation: (id: string) => Promise<void>
  submitSymptomAssessment: (payload: {
    view: 'front' | 'back' | 'both'
    regions: string[]
    symptoms: string[]
    customDescription: string
    duration: string
    severity: 'mild' | 'moderate' | 'severe'
    painType: string
    associatedSymptoms: string[]
    followUpAnswers: Record<string, string>
  }) => Promise<SymptomAssessmentItem | null>
  deleteSymptomAssessment: (id: string) => Promise<boolean>
  bookAppointment: (a: { doctorId: string; date: string; time: string; mode: 'In-clinic' | 'Video'; reason: string }) => Promise<Appointment | null>
  rescheduleAppointment: (id: string, patch: { date?: string; time?: string; mode?: 'In-clinic' | 'Video'; status?: 'requested' | 'rescheduled' | 'cancelled' }) => Promise<boolean>
  cancelAppointment: (id: string) => Promise<boolean>
  toggleSavedScheme: (slug: string, currentlySaved: boolean) => Promise<boolean>
  markBadgesSeen: (ids: string[]) => Promise<void>
  markNotificationRead: (id: string) => Promise<void>
  markAllNotificationsRead: () => Promise<void>
}

const AppContext = createContext<Ctx | null>(null)

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en')
  const [bundleDict, setBundleDict] = useState<Record<string, string>>({})
  const [dynTranslations, setDynTranslations] = useState<Record<string, string>>({})
  const dynQueueRef = useRef<Set<string>>(new Set())
  const dynInFlightRef = useRef<Set<string>>(new Set())
  const dynTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dynLangRef = useRef<Lang>('en')
  dynLangRef.current = lang
  const [session, setSession] = useState<Session | null>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const [data, setData] = useState<UserData | null>(null)
  const [hydrated, setHydrated] = useState(false)
  const today = dateKey()

  const applyMeResponse = useCallback((me: MeResponse) => {
    setAccount(me.user)
    setSession({ email: me.user.email, userId: me.user.id })
    setData({
      profile: me.profile,
      onboarded: me.onboarded,
      medicines: me.medicines || [],
      doseLogs: me.doseLogs || {},
      points: me.points || [],
      days: me.days || {},
      manualChallenges: me.manualChallenges || {},
      recoveries: me.recoveries || [],
      chats: me.chats || [],
      appointments: me.appointments || [],
      visited: me.visited || [],
      seenBadges: me.seenBadges || [],
      prescriptions: me.prescriptions || [],
      savedSchemeSlugs: me.savedSchemeSlugs || [],
      healthReadings: me.healthReadings || [],
      dietPlans: me.dietPlans || [],
      notifications: me.notifications || [],
      symptomAssessments: me.symptomAssessments || [],
    })
    const pref = me.profile?.preferredLanguage
    if (pref && isLang(pref)) {
      setLangState(pref)
      localStorage.setItem(LANG_STORAGE_KEY, pref)
    }
  }, [])

  const fetchAndApplyMe = useCallback(
    async (throwOnError = false) => {
      try {
        const me = await apiFetch<MeResponse>('/api/auth/me')
        applyMeResponse(me)
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setSession(null)
          setAccount(null)
          setData(null)
        }
        if (throwOnError) throw err
      }
    },
    [applyMeResponse],
  )

  const refreshMe = useCallback(() => fetchAndApplyMe(false), [fetchAndApplyMe])

  useEffect(() => {
    const savedLang = localStorage.getItem(LANG_STORAGE_KEY)
    if (savedLang && isLang(savedLang)) {
      setLangState(savedLang)
    }
    refreshMe().finally(() => setHydrated(true))
  }, [refreshMe])

  useEffect(() => {
    const meta = getLangMeta(lang)
    document.documentElement.lang = meta.code
    document.documentElement.dir = meta.dir
  }, [lang])

  // Hydrate complete UI translation bundle for all 22 Indian Scheduled Languages from local cache + MongoDB/Gemini backend
  useEffect(() => {
    if (dynTimerRef.current) {
      clearTimeout(dynTimerRef.current)
      dynTimerRef.current = null
    }
    dynQueueRef.current.clear()
    dynInFlightRef.current.clear()

    if (lang === 'en') {
      setBundleDict({})
      setDynTranslations({})
      return
    }
    const cacheKey = `healix:i18n:bundle:${lang}`
    const dynCacheKey = `healix:i18n:dyn:${lang}`
    try {
      const cached = localStorage.getItem(cacheKey)
      if (cached) setBundleDict(JSON.parse(cached))
      else setBundleDict({})
      const cachedDyn = localStorage.getItem(dynCacheKey)
      if (cachedDyn) setDynTranslations(JSON.parse(cachedDyn))
      else setDynTranslations({})
    } catch {
      setBundleDict({})
      setDynTranslations({})
    }

    if (lang === 'hi') return

    let active = true
    apiFetch<{ lang: string; bundle: Record<string, string> }>('/api/i18n/bundle', {
      method: 'POST',
      timeoutMs: 60000,
      json: { lang, entries: EN_DICT },
    })
      .then((res) => {
        if (!active || !res.bundle) return
        setBundleDict(res.bundle)
        try {
          localStorage.setItem(cacheKey, JSON.stringify(res.bundle))
        } catch {
          // ignore
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [lang])

  const flushDynQueue = useCallback(() => {
    const targetLang = dynLangRef.current
    if (targetLang === 'en') {
      dynQueueRef.current.clear()
      dynTimerRef.current = null
      return
    }
    const pending = Array.from(dynQueueRef.current).filter((s) => !dynInFlightRef.current.has(s))
    const batch = pending.slice(0, 25)
    for (const item of batch) {
      dynQueueRef.current.delete(item)
      dynInFlightRef.current.add(item)
    }
    dynTimerRef.current = null

    if (dynQueueRef.current.size > 0) {
      dynTimerRef.current = setTimeout(flushDynQueue, 120)
    }
    if (batch.length === 0) return

    apiFetch<{ lang: string; translations: Record<string, string> }>('/api/i18n/translate', {
      method: 'POST',
      timeoutMs: 45000,
      json: { lang: targetLang, texts: batch },
    })
      .then((res) => {
        if (dynLangRef.current !== targetLang) return
        for (const item of batch) dynInFlightRef.current.delete(item)
        if (!res.translations || Object.keys(res.translations).length === 0) return
        setDynTranslations((prev) => {
          const next = { ...prev, ...res.translations }
          try {
            localStorage.setItem(`healix:i18n:dyn:${targetLang}`, JSON.stringify(next))
          } catch {
            // ignore
          }
          return next
        })
      })
      .catch(() => {
        if (dynLangRef.current === targetLang) {
          for (const item of batch) dynInFlightRef.current.delete(item)
        }
      })
  }, [])

  const tr = useCallback(
    (text: string): string => {
      if (!text || lang === 'en') return text
      const trimmed = text.trim()
      if (!trimmed || /^[\d\s.,:%+\-–/()]+$/.test(trimmed)) return text
      const hit = dynTranslations[trimmed]
      if (hit) return hit

      if (!dynQueueRef.current.has(trimmed) && !dynInFlightRef.current.has(trimmed)) {
        dynQueueRef.current.add(trimmed)
        if (!dynTimerRef.current) {
          dynTimerRef.current = setTimeout(flushDynQueue, 80)
        }
      }
      return text
    },
    [lang, dynTranslations, flushDynQueue],
  )

  const t = useCallback(
    (k: TKey) => {
      if (lang === 'en' || lang === 'hi') return translate(lang, k)
      const bundled = bundleDict[k]
      if (bundled && bundled.trim()) return bundled
      const coreHit = translateExact(lang, k)
      if (coreHit) return coreHit
      return tr(EN_DICT[k])
    },
    [lang, bundleDict, tr],
  )

  const setLang = useCallback(
    (nextLang: Lang) => {
      setLangState(nextLang)
      localStorage.setItem(LANG_STORAGE_KEY, nextLang)
      const label = getLangMeta(nextLang).label
      if (session) {
        setData((d) => (d ? { ...d, profile: { ...d.profile, preferredLanguage: nextLang, language: label } } : d))
        apiFetch('/api/profile', {
          method: 'PUT',
          json: { preferredLanguage: nextLang, language: label },
        }).catch(() => {})
      }
    },
    [session],
  )

  const login = useCallback(
    async (email: string, password: string, remember: boolean): Promise<AuthResult> => {
      try {
        const cleanEmail = email.trim().toLowerCase()
        const res = await apiFetch<{ token: string; user: Account }>('/api/auth/login', {
          method: 'POST',
          json: { email: cleanEmail, password, remember },
        })
        setStoredToken(res.token, remember)
        setAccount(res.user)
        setSession({ email: res.user.email, userId: res.user.id })
        await fetchAndApplyMe(true)
        return { ok: true }
      } catch (err) {
        return { ok: false, error: err instanceof ApiError ? err.message : 'Unable to log in.' }
      }
    },
    [fetchAndApplyMe],
  )

  const signup = useCallback(
    async (payload: SignupPayload): Promise<AuthResult> => {
      try {
        const cleanName = payload.name.trim()
        const cleanEmail = payload.email.trim().toLowerCase()
        const res = await apiFetch<{ token: string; user: Account }>('/api/auth/register', {
          method: 'POST',
          json: {
            ...payload,
            name: cleanName,
            email: cleanEmail,
          },
        })
        setStoredToken(res.token, true)
        setAccount(res.user)
        setSession({ email: res.user.email, userId: res.user.id })
        await fetchAndApplyMe(true)
        return { ok: true }
      } catch (err) {
        return { ok: false, error: err instanceof ApiError ? err.message : 'Unable to create account.' }
      }
    },
    [fetchAndApplyMe],
  )

  const loginWithFirebase = useCallback(
    async (idToken: string, opts?: { remember?: boolean; displayName?: string }): Promise<AuthResult> => {
      try {
        const remember = opts?.remember ?? true
        const res = await apiFetch<{ token: string; user: Account }>('/api/auth/firebase', {
          method: 'POST',
          json: { idToken, remember, ...(opts?.displayName ? { displayName: opts.displayName } : {}) },
        })
        setStoredToken(res.token, remember)
        setAccount(res.user)
        setSession({ email: res.user.email, userId: res.user.id })
        await fetchAndApplyMe(true)
        return { ok: true }
      } catch (err) {
        return { ok: false, error: err instanceof ApiError ? err.message : 'Unable to complete Firebase sign-in.' }
      }
    },
    [fetchAndApplyMe],
  )

  const linkWithFirebase = useCallback(
    async (idToken: string): Promise<AuthResult> => {
      try {
        await apiFetch('/api/auth/firebase/link', {
          method: 'POST',
          json: { idToken },
        })
        await refreshMe()
        return { ok: true }
      } catch (err) {
        return { ok: false, error: err instanceof ApiError ? err.message : 'Unable to link credential.' }
      }
    },
    [refreshMe],
  )

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' })
    } catch {
      // clear local state regardless
    }
    await signOutFirebaseUnified()
    setStoredToken(null)
    setSession(null)
    setAccount(null)
    setData(null)
  }, [])

  const updateProfile = useCallback(
    async (patch: Partial<Profile>) => {
      try {
        if (patch.reminderSettings || patch.sleepScheduleBedtime || patch.sleepScheduleWakeTime) {
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  profile: {
                    ...prev.profile,
                    ...patch,
                    reminderSettings: patch.reminderSettings
                      ? { ...(prev.profile.reminderSettings || {}), ...patch.reminderSettings }
                      : prev.profile.reminderSettings,
                  },
                }
              : prev,
          )
        }
        await apiFetch('/api/profile', { method: 'PUT', json: patch })
        await refreshMe()
        return true
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to update profile')
        return false
      }
    },
    [refreshMe],
  )

  const completeOnboarding = useCallback(
    async (p: Profile) => {
      try {
        await apiFetch('/api/profile/onboarding', { method: 'POST', json: p })
        await refreshMe()
        return true
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to save onboarding details')
        return false
      }
    },
    [refreshMe],
  )

  const deleteHealthData = useCallback(async () => {
    try {
      await apiFetch('/api/profile/health-data', { method: 'DELETE' })
      await refreshMe()
      return true
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to delete health data')
      return false
    }
  }, [refreshMe])

  const addHealthReading = useCallback(
    async (reading: Omit<HealthReading, 'id'>) => {
      try {
        await apiFetch('/api/profile/readings', { method: 'POST', json: reading })
        await refreshMe()
        return true
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to save health reading')
        return false
      }
    },
    [refreshMe],
  )

  const deleteHealthReading = useCallback(
    async (id: string) => {
      try {
        await apiFetch(`/api/profile/readings/${id}`, { method: 'DELETE' })
        await refreshMe()
        return true
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to delete health reading')
        return false
      }
    },
    [refreshMe],
  )

  const addWater = useCallback(
    async (delta: number) => {
      if (!data) return
      const prev = data.days[today]?.water ?? 0
      const next = Math.max(0, Math.min(20, prev + delta))
      setData((d) => {
        if (!d) return d
        const day = d.days[today] ?? emptyDay()
        return reconcileChallenges({ ...d, days: { ...d.days, [today]: { ...day, water: next } } }, today)
      })
      try {
        await apiFetch('/api/diet/water', { method: 'POST', json: { delta, date: today } })
        await refreshMe()
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to update water intake')
        await refreshMe()
      }
    },
    [data, today, refreshMe],
  )

  const setWaterGoal = useCallback(
    async (goal: number) => {
      try {
        await apiFetch('/api/diet/water', { method: 'POST', json: { goal, date: today } })
        await refreshMe()
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to update water goal')
      }
    },
    [today, refreshMe],
  )

  const logDay = useCallback(
    async (patch: Partial<Omit<DayLog, 'meals' | 'water'>>) => {
      try {
        if (patch.sleep !== undefined) {
          await apiFetch('/api/diet/sleep', { method: 'POST', json: { hours: patch.sleep, date: today } })
        }
        if (patch.steps !== undefined || patch.activeMin !== undefined) {
          await apiFetch('/api/diet/activity', {
            method: 'POST',
            json: { steps: patch.steps ?? 0, activeMin: patch.activeMin ?? 0, date: today },
          })
        }
        await refreshMe()
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to log daily record')
      }
    },
    [today, refreshMe],
  )

  const addMeal = useCallback(
    async (meal: Omit<Meal, 'id'>) => {
      try {
        await apiFetch('/api/diet/meals', { method: 'POST', json: { ...meal, date: today } })
        await refreshMe()
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to log meal')
      }
    },
    [today, refreshMe],
  )

  const updateMeal = useCallback(
    async (id: string, patch: Partial<Omit<Meal, 'id'>>) => {
      try {
        await apiFetch(`/api/diet/meals/${id}`, { method: 'PUT', json: patch })
        await refreshMe()
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to update meal')
      }
    },
    [refreshMe],
  )

  const removeMeal = useCallback(
    async (id: string) => {
      try {
        await apiFetch(`/api/diet/meals/${id}`, { method: 'DELETE' })
        await refreshMe()
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to remove meal')
      }
    },
    [refreshMe],
  )

  const generateDietPlan = useCallback(
    async (opts: {
      dietPreference: string
      dietaryRestrictions: string
      preferredCuisine?: string
      budget?: string
      dislikedFoods?: string
      goals: string[]
      dailyContext?: {
        wantToEat?: string
        currentConcerns?: string
        energyAndSleepToday?: string
        cravings?: string
        portionStyle?: 'light' | 'balanced' | 'filling'
        availableIngredients?: string
        varietyMode?: boolean
        topicNote?: string
      }
    }) => {
      try {
        const res = await apiFetch<{ plan: DietPlan }>('/api/diet/plans/generate', {
          method: 'POST',
          json: { ...opts, lang },
        })
        if (res.plan) {
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  dietPlans: [res.plan, ...(prev.dietPlans || []).filter((p) => p.id !== res.plan.id)],
                }
              : prev,
          )
        }
        void refreshMe()
        return res.plan
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Could not generate AI meal plan')
        return null
      }
    },
    [lang, refreshMe],
  )

  const replaceDietMeal = useCallback(
    async (planId: string, slot: 'Breakfast' | 'Lunch' | 'Snack' | 'Dinner', note?: string) => {
      try {
        const res = await apiFetch<{ plan: DietPlan }>(`/api/diet/plans/${encodeURIComponent(planId)}/replace-meal`, {
          method: 'POST',
          json: { slot, note, lang },
        })
        if (res.plan) {
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  dietPlans: (prev.dietPlans || []).map((p) => (p.id === res.plan.id ? res.plan : p)),
                }
              : prev,
          )
        }
        void refreshMe()
        return res.plan
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Could not replace meal')
        return null
      }
    },
    [lang, refreshMe],
  )

  const saveFavoriteMeal = useCallback(
    async (meal: DietPlanMeal) => {
      try {
        await apiFetch<{ favoriteMeals: FavoriteDietMeal[] }>('/api/diet/favorites', {
          method: 'POST',
          json: {
            slot: meal.slot,
            name: meal.name,
            cuisine: meal.cuisine || '',
            kcal: meal.kcal,
            ingredients: meal.ingredients || [],
            instructions: meal.instructions || meal.details || '',
            tags: meal.tags || [],
            image: meal.image || '',
          },
        })
        await refreshMe()
        return true
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Could not save meal')
        return false
      }
    },
    [refreshMe],
  )

  const removeFavoriteMeal = useCallback(
    async (id: string) => {
      try {
        await apiFetch(`/api/diet/favorites/${encodeURIComponent(id)}`, { method: 'DELETE' })
        await refreshMe()
        return true
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Could not remove saved meal')
        return false
      }
    },
    [refreshMe],
  )

  const toggleManualChallenge = useCallback(
    async (id: string) => {
      try {
        await apiFetch('/api/journey/challenges/toggle', { method: 'POST', json: { id, date: today } })
        await refreshMe()
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to update challenge')
      }
    },
    [today, refreshMe],
  )

  const setDose = useCallback(
    async (medId: string, time: string, status: DoseStatus | null, date = today) => {
      try {
        await apiFetch('/api/medicines/doses', {
          method: 'POST',
          json: { medicineId: medId, time, status, date },
        })
        await refreshMe()
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to update medicine dose')
      }
    },
    [today, refreshMe],
  )

  const addMedicine = useCallback(
    async (m: Omit<Medicine, 'id'>) => {
      try {
        await apiFetch('/api/medicines', { method: 'POST', json: m })
        await refreshMe()
        return true
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to add medicine')
        return false
      }
    },
    [refreshMe],
  )

  const updateMedicine = useCallback(
    async (id: string, m: Partial<Medicine>) => {
      try {
        await apiFetch(`/api/medicines/${id}`, { method: 'PUT', json: m })
        await refreshMe()
        return true
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to update medicine')
        return false
      }
    },
    [refreshMe],
  )

  const removeMedicine = useCallback(
    async (id: string) => {
      try {
        await apiFetch(`/api/medicines/${id}`, { method: 'DELETE' })
        await refreshMe()
        return true
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to remove medicine')
        return false
      }
    },
    [refreshMe],
  )

  const recoverStreak = useCallback(async () => {
    try {
      await apiFetch('/api/journey/recover-streak', { method: 'POST' })
      await refreshMe()
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to recover streak')
    }
  }, [refreshMe])

  const visitModule = useCallback(async (id: string) => {
    setData((d) => (d && !d.visited.includes(id) ? { ...d, visited: [...d.visited, id] } : d))
    apiFetch('/api/journey/visit', { method: 'POST', json: { moduleId: id } }).catch(() => {})
  }, [])

  const uploadDocument = useCallback(
    async (file: File, category: 'prescription' | 'report') => {
      try {
        const fd = new FormData()
        fd.append('file', file)
        fd.append('category', category)
        const endpoint = category === 'prescription' ? '/api/medicines/prescriptions' : '/api/assistant/upload'
        const res = await apiFetch<{ prescription?: { id: string; name: string }; document?: { id: string; name: string } }>(
          endpoint,
          { method: 'POST', body: fd },
        )
        await refreshMe()
        return res.prescription || res.document || null
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'File upload failed')
        return null
      }
    },
    [refreshMe],
  )

  const deletePrescription = useCallback(
    async (id: string) => {
      try {
        await apiFetch(`/api/medicines/prescriptions/${id}`, { method: 'DELETE' })
        await refreshMe()
        return true
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to delete document')
        return false
      }
    },
    [refreshMe],
  )

  const sendChat = useCallback(
    async (opts: {
      conversationId?: string
      message: string
      attachmentId?: string
      includeSymptoms?: boolean
      assessmentId?: string
    }) => {
      try {
        const res = await apiFetch<{ conversation: Conversation }>('/api/assistant/chat', {
          method: 'POST',
          timeoutMs: 45000,
          json: { ...opts, lang },
        })
        await refreshMe()
        return res.conversation
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to send message')
        return null
      }
    },
    [lang, refreshMe],
  )

  const submitSymptomAssessment = useCallback(
    async (payload: {
      view: 'front' | 'back' | 'both'
      regions: string[]
      symptoms: string[]
      customDescription: string
      duration: string
      severity: 'mild' | 'moderate' | 'severe'
      painType: string
      associatedSymptoms: string[]
      followUpAnswers: Record<string, string>
    }) => {
      try {
        const res = await apiFetch<{ assessment: SymptomAssessmentItem }>('/api/symptoms/assess', {
          method: 'POST',
          json: { ...payload, lang },
        })
        await refreshMe()
        return res.assessment
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Could not generate symptom awareness report')
        return null
      }
    },
    [lang, refreshMe],
  )

  const deleteSymptomAssessment = useCallback(
    async (id: string) => {
      try {
        await apiFetch(`/api/symptoms/${id}`, { method: 'DELETE' })
        await refreshMe()
        return true
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to delete symptom assessment')
        return false
      }
    },
    [refreshMe],
  )

  const deleteConversation = useCallback(
    async (id: string) => {
      try {
        await apiFetch(`/api/assistant/conversations/${id}`, { method: 'DELETE' })
        await refreshMe()
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to delete conversation')
      }
    },
    [refreshMe],
  )

  const bookAppointment = useCallback(
    async (a: { doctorId: string; date: string; time: string; mode: 'In-clinic' | 'Video'; reason: string }) => {
      try {
        const res = await apiFetch<{
          appointment: Appointment
          whatsapp?: { sent: boolean; status: string; error?: string } | null
        }>('/api/doctors/appointments', {
          method: 'POST',
          json: a,
        })
        await refreshMe()
        if (res.whatsapp?.status === 'failed' && res.whatsapp.error) {
          toast.warning('Appointment saved, but WhatsApp alert failed', { description: res.whatsapp.error })
        }
        return res.appointment
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to submit appointment request')
        return null
      }
    },
    [refreshMe],
  )

  const rescheduleAppointment = useCallback(
    async (
      id: string,
      patch: { date?: string; time?: string; mode?: 'In-clinic' | 'Video'; status?: 'requested' | 'rescheduled' | 'cancelled' },
    ) => {
      try {
        await apiFetch(`/api/doctors/appointments/${id}`, { method: 'PATCH', json: patch })
        await refreshMe()
        return true
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to update appointment')
        return false
      }
    },
    [refreshMe],
  )

  const cancelAppointment = useCallback(
    async (id: string) => {
      return rescheduleAppointment(id, { status: 'cancelled' })
    },
    [rescheduleAppointment],
  )

  const toggleSavedScheme = useCallback(
    async (slug: string, currentlySaved: boolean) => {
      try {
        await apiFetch(`/api/schemes/${slug}/save`, { method: currentlySaved ? 'DELETE' : 'POST' })
        await refreshMe()
        return true
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Failed to update saved scheme')
        return false
      }
    },
    [refreshMe],
  )

  const markBadgesSeen = useCallback(async (ids: string[]) => {
    setData((d) => (d ? { ...d, seenBadges: Array.from(new Set([...d.seenBadges, ...ids])) } : d))
    apiFetch('/api/journey/badges/seen', { method: 'POST', json: { ids } }).catch(() => {})
  }, [])

  const markNotificationRead = useCallback(
    async (id: string) => {
      await apiFetch(`/api/journey/notifications/${id}/read`, { method: 'PATCH' }).catch(() => {})
      await refreshMe()
    },
    [refreshMe],
  )

  const markAllNotificationsRead = useCallback(async () => {
    await apiFetch('/api/journey/notifications/read-all', { method: 'POST' }).catch(() => {})
    await refreshMe()
  }, [refreshMe])

  const value: Ctx = useMemo(
    () => ({
      hydrated,
      lang,
      setLang,
      t,
      tr,
      session,
      account,
      data,
      today,
      refreshMe,
      login,
      signup,
      loginWithFirebase,
      linkWithFirebase,
      logout,
      updateProfile,
      completeOnboarding,
      deleteHealthData,
      addHealthReading,
      deleteHealthReading,
      addWater,
      setWaterGoal,
      logDay,
      addMeal,
      updateMeal,
      removeMeal,
      generateDietPlan,
      replaceDietMeal,
      saveFavoriteMeal,
      removeFavoriteMeal,
      toggleManualChallenge,
      setDose,
      addMedicine,
      updateMedicine,
      removeMedicine,
      recoverStreak,
      visitModule,
      uploadDocument,
      deletePrescription,
      sendChat,
      deleteConversation,
      submitSymptomAssessment,
      deleteSymptomAssessment,
      bookAppointment,
      rescheduleAppointment,
      cancelAppointment,
      toggleSavedScheme,
      markBadgesSeen,
      markNotificationRead,
      markAllNotificationsRead,
    }),
    [
      hydrated,
      lang,
      setLang,
      t,
      tr,
      session,
      account,
      data,
      today,
      refreshMe,
      login,
      signup,
      loginWithFirebase,
      linkWithFirebase,
      logout,
      updateProfile,
      completeOnboarding,
      deleteHealthData,
      addHealthReading,
      deleteHealthReading,
      addWater,
      setWaterGoal,
      logDay,
      addMeal,
      updateMeal,
      removeMeal,
      generateDietPlan,
      replaceDietMeal,
      saveFavoriteMeal,
      removeFavoriteMeal,
      toggleManualChallenge,
      setDose,
      addMedicine,
      updateMedicine,
      removeMedicine,
      recoverStreak,
      visitModule,
      uploadDocument,
      deletePrescription,
      sendChat,
      deleteConversation,
      submitSymptomAssessment,
      deleteSymptomAssessment,
      bookAppointment,
      rescheduleAppointment,
      cancelAppointment,
      toggleSavedScheme,
      markBadgesSeen,
      markNotificationRead,
      markAllNotificationsRead,
    ],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used within AppProvider')
  return ctx
}

export type { AppNotification, ChatMessage, Conversation }
