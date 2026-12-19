'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Activity, ArrowLeft, Bell, Bookmark, Calendar, Check, ChefHat, Clock, Copy, Droplets, ExternalLink, Footprints, Heart, Loader2, MessageCircle, Moon, Pencil, Pill, PlayCircle, Plus, RefreshCw, RotateCcw, Scale, ShoppingBasket, Sparkles, Stethoscope, Trash2, UtensilsCrossed, Volume2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { dispatchHealixAlarmTest } from '@/components/healix/alarm-runner'
import { BreathingWidget } from '@/components/healix/breathing-widget'
import { NutritionPieChart, VitaminsBadges } from '@/components/healix/nutrition-charts'
import { PictogramBadge } from '@/components/healix/pictograms'
import { HydrationTracker, SleepCard, WeeklyChart, useToday } from '@/components/healix/trackers'
import { Btn, Card, Chip, CollapsibleCard, Field, Modal, PageHeader, Tabs, inputClass } from '@/components/healix/ui'
import { ALARM_SOUNDS, ensureNotificationPermission, playAlarmSound, unlockAlarmAudio, type AlarmSoundId } from '@/lib/alarm'
import { apiFetch } from '@/lib/api'
import { FOOD_CATEGORIES, type MealSlot } from '@/lib/demo-data'
import type { DietPlanMeal, MealDigestiveFeedback, MealMacros, NutrientMicronutrient } from '@/lib/health'
import { getLangMeta } from '@/lib/i18n'
import { useApp } from '@/lib/store'
import { cn } from '@/lib/utils'

type Tab = 'meals' | 'hydration' | 'sleep' | 'activity'
const TABS: Tab[] = ['meals', 'hydration', 'sleep', 'activity']
type RoutinePlan = {
  id: string
  durationWeeks: 1 | 2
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
}
const FOOD_PREFS = ['Vegetarian', 'Eggetarian', 'Non-vegetarian', 'Vegan', 'Jain']
const CUISINES = ['Pan-Indian', 'North Indian', 'South Indian', 'Maharashtrian', 'Gujarati', 'Bengali', 'Punjabi', 'Rajasthani']
const BUDGETS = ['Budget-friendly', 'Balanced', 'Flexible']
const ACTIVITY_LEVELS = ['Sedentary', 'Lightly active', 'Moderately active', 'Very active']
const DIET_GOALS = ['Balanced everyday energy', 'Digestive comfort', 'Gentle weight management', 'Muscle & strength support', 'Blood-sugar mindful']
const MEAL_QUALITY_TAGS = ['Home-cooked', 'High protein', 'Fibre-rich', 'Light meal', 'Fried / oily', 'Outside / packaged']
const DIGESTIVE_FEEDBACK_OPTIONS: Array<{ value: MealDigestiveFeedback; label: string }> = [
  { value: 'light_energetic', label: 'Light & energetic' },
  { value: 'satisfied', label: 'Satisfied & comfortable' },
  { value: 'heavy_full', label: 'Too full / sluggish' },
  { value: 'acidity_bloating', label: 'Acidity / bloating' },
  { value: 'still_hungry', label: 'Still hungry soon' },
]

type GroceryCategory = 'Produce' | 'Grains & Dal' | 'Dairy & Protein' | 'Spices & Pantry' | 'Custom'
type GroceryEntry = {
  key: string
  label: string
  category: GroceryCategory
  usedIn: string[]
  isCustom: boolean
}

const GROCERY_CATEGORY_KEYWORDS: Array<{ category: Exclude<GroceryCategory, 'Custom'>; words: string[] }> = [
  {
    category: 'Produce',
    words: [
      'spinach', 'palak', 'tomato', 'onion', 'garlic', 'ginger', 'coriander', 'cilantro', 'mint', 'lemon',
      'cucumber', 'carrot', 'beetroot', 'broccoli', 'capsicum', 'pepper', 'bell pepper', 'cabbage', 'cauliflower',
      'methi', 'fenugreek', 'okra', 'bhindi', 'lauki', 'bottle gourd', 'ridge gourd', 'pumpkin', 'potato',
      'sweet potato', 'banana', 'apple', 'berry', 'berries', 'papaya', 'pomegranate', 'orange', 'mango',
      'avocado', 'beans', 'peas', 'mushroom', 'lettuce', 'kale', 'zucchini', 'salad', 'greens', 'veggie', 'vegetable', 'fruit',
    ],
  },
  {
    category: 'Dairy & Protein',
    words: [
      'paneer', 'curd', 'yogurt', 'dahi', 'milk', 'buttermilk', 'chaas', 'cheese', 'egg', 'eggs',
      'chicken', 'fish', 'salmon', 'tofu', 'soya', 'soy', 'whey', 'almond', 'walnut', 'peanut',
      'cashew', 'chia', 'flax', 'pumpkin seed', 'sunflower seed', 'nuts', 'seeds', 'sprouts',
    ],
  },
  {
    category: 'Grains & Dal',
    words: [
      'oats', 'oatmeal', 'rice', 'brown rice', 'basmati', 'quinoa', 'poha', 'suji', 'rava', 'semolina',
      'atta', 'wheat', 'whole wheat', 'roti', 'chapati', 'bread', 'multigrain', 'millet', 'ragi', 'jowar', 'bajra',
      'daliya', 'vermicelli', 'moong', 'masoor', 'toor', 'arhar', 'chana', 'chickpea', 'rajma', 'lentil', 'dal', 'besan', 'idli', 'dosa',
    ],
  },
  {
    category: 'Spices & Pantry',
    words: [
      'oil', 'olive oil', 'ghee', 'mustard', 'cumin', 'jeera', 'turmeric', 'haldi', 'cinnamon', 'cardamom',
      'clove', 'masala', 'salt', 'rock salt', 'honey', 'jaggery', 'tea', 'green tea', 'coffee', 'vinegar', 'sesame', 'coconut',
    ],
  },
]

const FALLBACK_INGREDIENT_MATCHERS: Array<{ pattern: RegExp; item: string }> = [
  { pattern: /\boats?\b/i, item: 'Rolled oats' },
  { pattern: /\bpoha\b/i, item: 'Flattened rice (Poha)' },
  { pattern: /\bidli|dosa|uttapam\b/i, item: 'Idli/dosa batter' },
  { pattern: /\bupma|suji|rava\b/i, item: 'Semolina (Suji/Rava)' },
  { pattern: /\bparatha|roti|chapati|phulka|wheat\b/i, item: 'Whole wheat flour (Atta)' },
  { pattern: /\brice|pulao|khichdi|biryani|curd rice\b/i, item: 'Rice / Brown rice' },
  { pattern: /\bmillet|ragi|jowar|bajra\b/i, item: 'Millet / Ragi flour' },
  { pattern: /\bquinoa\b/i, item: 'Quinoa' },
  { pattern: /\bmoong|mung\b/i, item: 'Moong dal' },
  { pattern: /\bdal|lentil|sambar|rasam|khichdi\b/i, item: 'Yellow/Toor dal' },
  { pattern: /\bchana|chickpea|chole|besan|chilla\b/i, item: 'Chickpeas / Besan' },
  { pattern: /\brajma\b/i, item: 'Rajma (kidney beans)' },
  { pattern: /\bpaneer\b/i, item: 'Fresh paneer' },
  { pattern: /\bcurd|yogurt|dahi|raita|chaas|buttermilk\b/i, item: 'Fresh curd / yogurt' },
  { pattern: /\bmilk\b/i, item: 'Milk / plant milk' },
  { pattern: /\btofu\b/i, item: 'Firm tofu' },
  { pattern: /\begg\b/i, item: 'Eggs' },
  { pattern: /\bchicken\b/i, item: 'Chicken breast' },
  { pattern: /\bfish|salmon\b/i, item: 'Fresh fish' },
  { pattern: /\bsprout\b/i, item: 'Mixed sprouts' },
  { pattern: /\bpalak|spinach|saag|greens\b/i, item: 'Fresh spinach (Palak)' },
  { pattern: /\bsalad|cucumber|veggie|vegetable|mix veg|sabzi|stir[- ]fry\b/i, item: 'Seasonal vegetables & cucumber' },
  { pattern: /\bapple|banana|fruit|berries|papaya|pomegranate\b/i, item: 'Fresh seasonal fruits' },
  { pattern: /\bnut|almond|walnut|seed|chia|flax|makhana\b/i, item: 'Almonds, walnuts & mixed seeds' },
  { pattern: /\bpeanut\b/i, item: 'Roasted peanuts' },
  { pattern: /\bgreen tea|herbal tea|tulsi\b/i, item: 'Herbal / green tea' },
  { pattern: /\blemon|nimbu\b/i, item: 'Fresh lemons' },
]

function categorizeGrocery(raw: string): GroceryCategory {
  const lower = raw.toLowerCase()
  for (const group of GROCERY_CATEGORY_KEYWORDS) {
    if (group.words.some((w) => lower.includes(w))) return group.category
  }
  return 'Spices & Pantry'
}

function normalizeIngredientLabel(raw: string): string {
  return raw
    .replace(/^[-•*\d.)\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractMealIngredients(meal: DietPlanMeal): string[] {
  if (Array.isArray(meal.ingredients) && meal.ingredients.length > 0) {
    return meal.ingredients
      .map(normalizeIngredientLabel)
      .filter((item) => item.length > 1 && item.length < 60)
  }
  const haystack = `${meal.name} ${meal.details || ''}`
  const matched = FALLBACK_INGREDIENT_MATCHERS
    .filter((entry) => entry.pattern.test(haystack))
    .map((entry) => entry.item)
  if (matched.length > 0) return matched
  return meal.name
    .split(/\+|,|with|and|&/i)
    .map((part) => part.replace(/\b(bowl|thali|platter|meal|combo|plate|style)\b/gi, '').trim())
    .filter((part) => part.length > 2 && part.length < 40)
}

export function Diet() {
  const params = useSearchParams()
  const router = useRouter()
  const initial = params.get('tab') as Tab
  const fromAssistant = params.get('fromAssistant') === '1'
  const autoPlan = params.get('autoPlan') === '1'
  const topicParam = (params.get('topic') || '').trim()
  const [tab, setTabState] = useState<Tab>(TABS.includes(initial) ? initial : 'meals')
  const {
    t,
    tr,
    lang,
    data,
    addMeal,
    updateMeal,
    removeMeal,
    updateProfile,
    generateDietPlan,
    replaceDietMeal,
    saveFavoriteMeal,
    removeFavoriteMeal,
  } = useApp()
  const day = useToday()
  const [open, setOpen] = useState(false)
  const [editingMealId, setEditingMealId] = useState<string | null>(null)
  const [form, setForm] = useState<{
    slot: MealSlot
    name: string
    kcal: string
    portionSize: string
    hungerBefore: 'mild' | 'moderate' | 'very_hungry'
    digestiveFeedback: MealDigestiveFeedback
    qualityTags: string[]
    notes: string
    macros?: MealMacros
    vitaminsMinerals?: NutrientMicronutrient[]
    balanceSummary?: string
  }>({
    slot: 'Lunch',
    name: '',
    kcal: '',
    portionSize: '',
    hungerBefore: 'moderate',
    digestiveFeedback: 'satisfied',
    qualityTags: ['Home-cooked'],
    notes: '',
  })
  const [analyzingMeal, setAnalyzingMeal] = useState(false)
  const [expandedLoggedMeal, setExpandedLoggedMeal] = useState<string | null>(null)
  const [routine, setRoutine] = useState<RoutinePlan | null>(null)
  const [routineWeeks, setRoutineWeeks] = useState<1 | 2>(1)
  const [routineFocus, setRoutineFocus] = useState('Balanced nutrition, energy & sleep routine')
  const [routineMinutes, setRoutineMinutes] = useState(35)
  const [generatingRoutine, setGeneratingRoutine] = useState(false)

  useEffect(() => {
    if (!data) return
    apiFetch<{ routine: RoutinePlan | null }>('/api/diet/routine')
      .then((res) => {
        if (res.routine) setRoutine(res.routine)
      })
      .catch(() => {})
  }, [data])

  async function generateRoutinePlan(e: React.FormEvent) {
    e.preventDefault()
    setGeneratingRoutine(true)
    try {
      const res = await apiFetch<{ routine: RoutinePlan }>('/api/diet/routine/generate', {
        method: 'POST',
        json: {
          durationWeeks: routineWeeks,
          goalFocus: routineFocus,
          dailyMinutes: routineMinutes,
          lang,
        },
      })
      setRoutine(res.routine)
      toast.success(tr(`${routineWeeks}-week personalised lifestyle routine ready`))
    } catch {
      toast.error(tr('Could not generate routine right now. Please try again.'))
    } finally {
      setGeneratingRoutine(false)
    }
  }
  const [error, setError] = useState('')
  const [generating, setGenerating] = useState(false)
  const [planError, setPlanError] = useState('')
  const [replacingSlot, setReplacingSlot] = useState<string | null>(null)
  const [expandedMeal, setExpandedMeal] = useState<string | null>(null)
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null)
  const [showProfileFieldsInPlanModal, setShowProfileFieldsInPlanModal] = useState(false)
  const planSectionRef = useRef<HTMLElement | null>(null)

  // Nutrition profile state (saved together inside Generate AI Plan flow)
  const [onbForm, setOnbForm] = useState({
    age: '',
    height: '',
    weight: '',
    food: 'Vegetarian',
    preferredCuisine: 'Pan-Indian',
    budget: 'Balanced',
    activityLevel: 'Moderately active',
    sleepRoutine: 'Wake 7 AM · Lunch 1 PM · Dinner 8 PM',
    dietaryRestrictions: '',
    conditions: '',
    dislikedFoods: '',
    goals: [] as string[],
  })

  // Unified Generate AI Plan modal state
  const [checkInOpen, setCheckInOpen] = useState(false)
  const [dailyCtx, setDailyCtx] = useState({
    wantToEat: '',
    currentConcerns: '',
    energyAndSleepToday: 'Balanced everyday energy',
    cravings: '',
    portionStyle: 'balanced' as 'light' | 'balanced' | 'filling',
    availableIngredients: '',
    varietyMode: true,
    topicNote: topicParam,
    budgetTier: 'Balanced' as 'Budget-friendly' | 'Balanced' | 'Premium',
    regionalStyle: 'Pan-Indian' as 'Pan-Indian' | 'North Indian' | 'South Indian' | 'West Indian' | 'East Indian',
  })
  const [checkedGroceries, setCheckedGroceries] = useState<string[]>([])
  const [customGroceries, setCustomGroceries] = useState<string[]>([])
  const [groceryInput, setGroceryInput] = useState('')
  const [pantryInput, setPantryInput] = useState('')
  const [groceryHorizon, setGroceryHorizon] = useState<'day' | 'week'>('day')
  const [groceryCategory, setGroceryCategory] = useState<'All' | GroceryCategory>('All')
  const [copiedGroceries, setCopiedGroceries] = useState(false)

  useEffect(() => {
    try {
      const savedChecked = localStorage.getItem('healix:checkedGroceries')
      if (savedChecked) setCheckedGroceries(JSON.parse(savedChecked))
      const savedCustom = localStorage.getItem('healix:customGroceries')
      if (savedCustom) setCustomGroceries(JSON.parse(savedCustom))
      const savedPantry = localStorage.getItem('healix:pantryItems')
      if (savedPantry) setPantryInput(savedPantry)
    } catch {
      // ignore storage errors
    }
  }, [])

  function toggleGroceryItem(key: string) {
    setCheckedGroceries((prev) => {
      const next = prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]
      try {
        localStorage.setItem('healix:checkedGroceries', JSON.stringify(next))
      } catch {
        // ignore storage errors
      }
      return next
    })
  }

  function addCustomGrocery() {
    const cleaned = normalizeIngredientLabel(groceryInput)
    if (!cleaned) return
    setCustomGroceries((prev) => {
      if (prev.some((x) => x.toLowerCase() === cleaned.toLowerCase())) return prev
      const next = [...prev, cleaned]
      try {
        localStorage.setItem('healix:customGroceries', JSON.stringify(next))
      } catch {
        // ignore storage errors
      }
      return next
    })
    setGroceryInput('')
  }

  function removeCustomGrocery(label: string) {
    setCustomGroceries((prev) => {
      const next = prev.filter((x) => x !== label)
      try {
        localStorage.setItem('healix:customGroceries', JSON.stringify(next))
      } catch {
        // ignore storage errors
      }
      return next
    })
  }

  function updatePantryInput(val: string) {
    setPantryInput(val)
    try {
      localStorage.setItem('healix:pantryItems', val)
    } catch {
      // ignore storage errors
    }
  }

  function clearCheckedGroceries(keysToClear: string[]) {
    setCheckedGroceries((prev) => {
      const next = prev.filter((k) => !keysToClear.includes(k))
      try {
        localStorage.setItem('healix:checkedGroceries', JSON.stringify(next))
      } catch {
        // ignore storage errors
      }
      return next
    })
  }
  const initSyncRef = useRef(false)
  const autoPlanTriggeredRef = useRef('')

  useEffect(() => {
    if (TABS.includes(initial)) {
      setTabState(initial)
    }
  }, [initial])

  useEffect(() => {
    if (!data || !autoPlan) return
    const key = `${autoPlan}|${topicParam}`
    if (autoPlanTriggeredRef.current === key) return
    autoPlanTriggeredRef.current = key
    setTabState('meals')
    if (topicParam) {
      setDailyCtx((prev) => ({
        ...prev,
        topicNote: topicParam,
        wantToEat: prev.wantToEat || topicParam,
      }))
    }
    setShowProfileFieldsInPlanModal(!Boolean(data.profile.dietProfile?.nutritionOnboarded))
    setPlanError('')
    setCheckInOpen(true)
  }, [data, autoPlan, topicParam])

  const [bmiHeight, setBmiHeight] = useState('')
  const [bmiWeight, setBmiWeight] = useState('')

  useEffect(() => {
    if (!data || initSyncRef.current) return
    initSyncRef.current = true
    const p = data.profile
    setOnbForm({
      age: p.age || '',
      height: p.height && !['unknown', 'later'].includes(p.height) ? p.height : '',
      weight: p.weight && !['unknown', 'later'].includes(p.weight) ? p.weight : '',
      food: p.food || 'Vegetarian',
      preferredCuisine: p.dietProfile?.preferredCuisine || 'Pan-Indian',
      budget: p.dietProfile?.budget || 'Balanced',
      activityLevel: p.activityLevel || 'Moderately active',
      sleepRoutine: p.sleepRoutine || 'Wake 7 AM · Lunch 1 PM · Dinner 8 PM',
      dietaryRestrictions: p.dietaryRestrictions || p.allergies || '',
      conditions: p.conditions && !['unknown', 'later'].includes(p.conditions) ? p.conditions : '',
      dislikedFoods: p.dietProfile?.dislikedFoods || '',
      goals: p.goals || [],
    })
    setBmiHeight(p.height && !['unknown', 'later'].includes(p.height) ? p.height : '')
    setBmiWeight(p.weight && !['unknown', 'later'].includes(p.weight) ? p.weight : '')
  }, [data])

  function setTab(v: Tab) {
    setTabState(v)
    router.replace(`/diet?tab=${v}`, { scroll: false })
  }

  if (!data) return null
  const pref = data.profile.food || 'Vegetarian'
  const dietProfile = data.profile.dietProfile
  const isNutritionOnboarded = Boolean(dietProfile?.nutritionOnboarded)
  const interactionCount = dietProfile?.interactionCount || 0
  const favoriteMeals = dietProfile?.favoriteMeals || []
  const kcal = day.meals.reduce((s, m) => s + m.kcal, 0)
  const savedPlans = data.dietPlans || []
  const latestPlan = (selectedPlanId ? savedPlans.find((p) => p.id === selectedPlanId) : null) || savedPlans[0] || null
  const recentSymptomsList = data.symptomAssessments || []
  const activeMedicinesList = data.medicines || []

  async function logPlanned(m: DietPlanMeal) {
    await addMeal({
      slot: m.slot,
      name: m.name,
      kcal: m.kcal,
      portionSize: m.portionSize || '',
      qualityTags: ['Home-cooked', 'AI-matched'],
      digestiveFeedback: 'satisfied',
      macros: m.macros,
      vitaminsMinerals: m.vitaminsMinerals || [],
      balanceSummary: m.details || '',
    })
    toast.success(`${m.slot} logged · +5 pts`)
  }

  async function analyzeCurrentMealForm() {
    if (form.name.trim().length < 2) {
      setError(tr('Enter what you ate first so Gemini can estimate protein and vitamins.'))
      return null
    }
    setError('')
    setAnalyzingMeal(true)
    try {
      const res = await apiFetch<{
        kcal: number
        macros: MealMacros
        vitaminsMinerals: NutrientMicronutrient[]
        qualityTags: string[]
        balanceSummary: string
      }>('/api/diet/meals/analyze', {
        method: 'POST',
        json: {
          name: form.name.trim(),
          portionSize: form.portionSize.trim(),
          slot: form.slot,
          lang,
        },
      })
      setForm((prev) => ({
        ...prev,
        kcal: prev.kcal.trim() ? prev.kcal : String(res.kcal),
        macros: res.macros,
        vitaminsMinerals: res.vitaminsMinerals,
        balanceSummary: res.balanceSummary,
        qualityTags: Array.from(new Set([...(prev.qualityTags || []), ...(res.qualityTags || [])])).slice(0, 5),
      }))
      return res
    } catch {
      toast.error(tr('Could not calculate nutrition right now — you can still save the meal.'))
      return null
    } finally {
      setAnalyzingMeal(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (form.name.trim().length < 2) return setError(tr('Please describe the meal.'))
    let k = Number(form.kcal || 0)
    if (!(k >= 0 && k <= 3000)) return setError(tr('Calories should be between 0 and 3000 (optional).'))

    let macros = form.macros
    let vitaminsMinerals = form.vitaminsMinerals || []
    let balanceSummary = form.balanceSummary || ''
    let qualityTags = form.qualityTags

    // Auto-calculate protein % & vitamins via Gemini when user logs a meal without clicking Preview first
    if (!macros) {
      setAnalyzingMeal(true)
      try {
        const res = await apiFetch<{
          kcal: number
          macros: MealMacros
          vitaminsMinerals: NutrientMicronutrient[]
          qualityTags: string[]
          balanceSummary: string
        }>('/api/diet/meals/analyze', {
          method: 'POST',
          json: { name: form.name.trim(), portionSize: form.portionSize.trim(), slot: form.slot, lang },
        })
        macros = res.macros
        vitaminsMinerals = res.vitaminsMinerals || []
        balanceSummary = res.balanceSummary || ''
        if (!k && res.kcal) k = res.kcal
        qualityTags = Array.from(new Set([...qualityTags, ...(res.qualityTags || [])])).slice(0, 5)
      } catch {
        // Never block logging if AI is unavailable
      } finally {
        setAnalyzingMeal(false)
      }
    }

    const payload = {
      slot: form.slot,
      name: form.name.trim(),
      kcal: k,
      portionSize: form.portionSize.trim(),
      hungerBefore: form.hungerBefore,
      digestiveFeedback: form.digestiveFeedback,
      qualityTags,
      notes: form.notes.trim(),
      macros,
      vitaminsMinerals,
      balanceSummary,
    }
    if (editingMealId) {
      await updateMeal(editingMealId, payload)
      toast.success(tr('Meal updated with nutrition chart'))
    } else {
      await addMeal(payload)
      toast.success(`${form.slot} logged · +5 pts`)
    }
    setEditingMealId(null)
    setForm({
      slot: 'Lunch',
      name: '',
      kcal: '',
      portionSize: '',
      hungerBefore: 'moderate',
      digestiveFeedback: 'satisfied',
      qualityTags: ['Home-cooked'],
      notes: '',
      macros: undefined,
      vitaminsMinerals: undefined,
      balanceSummary: undefined,
    })
    setError('')
    setOpen(false)
  }

  const hCm = Number(bmiHeight)
  const wKg = Number(bmiWeight)
  const bmi = hCm > 40 && hCm < 250 && wKg > 2 && wKg < 350 ? wKg / (hCm / 100) ** 2 : null
  const bmiCategory =
    bmi === null
      ? null
      : bmi < 18.5
        ? 'Underweight (< 18.5)'
        : bmi < 25
          ? 'Normal range (18.5 – 24.9)'
          : bmi < 30
            ? 'Overweight (25.0 – 29.9)'
            : 'Obese (≥ 30.0)'

  function startGenerateFlow() {
    setPlanError('')
    setShowProfileFieldsInPlanModal(!isNutritionOnboarded)
    setCheckInOpen(true)
  }

  async function executeGeneratePlan(e?: React.FormEvent) {
    if (e) e.preventDefault()
    setGenerating(true)
    setPlanError('')
    const saved = await updateProfile({
      age: onbForm.age.trim(),
      height: onbForm.height.trim(),
      weight: onbForm.weight.trim(),
      food: onbForm.food,
      activityLevel: onbForm.activityLevel,
      sleepRoutine: onbForm.sleepRoutine.trim(),
      dietaryRestrictions: onbForm.dietaryRestrictions.trim(),
      conditions: onbForm.conditions.trim(),
      goals: onbForm.goals,
      dietProfile: {
        nutritionOnboarded: true,
        preferredCuisine: onbForm.preferredCuisine,
        budget: onbForm.budget,
        dislikedFoods: onbForm.dislikedFoods.trim(),
        interactionCount,
        favoriteMeals,
      },
    })
    if (onbForm.height) setBmiHeight(onbForm.height)
    if (onbForm.weight) setBmiWeight(onbForm.weight)
    if (!saved) {
      setGenerating(false)
      setPlanError(tr('Could not save your nutrition profile right now. Please try again.'))
      return
    }

    const plan = await generateDietPlan({
      dietPreference: onbForm.food || pref,
      dietaryRestrictions: onbForm.dietaryRestrictions || data?.profile.dietaryRestrictions || '',
      preferredCuisine: onbForm.preferredCuisine,
      budget: onbForm.budget,
      dislikedFoods: onbForm.dislikedFoods,
      goals: onbForm.goals.length ? onbForm.goals : data?.profile.goals || [],
      dailyContext: {
        wantToEat: dailyCtx.wantToEat.trim(),
        currentConcerns: dailyCtx.currentConcerns.trim(),
        energyAndSleepToday: dailyCtx.energyAndSleepToday.trim(),
        cravings: dailyCtx.cravings.trim(),
        portionStyle: dailyCtx.portionStyle,
        availableIngredients: dailyCtx.availableIngredients.trim(),
        varietyMode: dailyCtx.varietyMode,
        topicNote: dailyCtx.topicNote.trim(),
      },
    })
    setGenerating(false)
    if (plan) {
      setSelectedPlanId(plan.id)
      setCheckInOpen(false)
      toast.success(tr('Preferences saved & personalised AI meal plan created'))
      setTimeout(() => {
        planSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 80)
    } else {
      setPlanError(tr('Could not generate AI meal plan right now. Check your connection or try again in a moment.'))
    }
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-8">
      <PageHeader
        eyebrow={t('nav.diet')}
        title={t('diet.title')}
        description={tr('AI-personalised nutrition shaped around your cuisine, ingredients at home, goals and digestive comfort.')}
      />

      {fromAssistant && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-primary/25 bg-secondary/40 text-sm">
          <div>
            <p className="font-medium text-primary">
              {tr('Nutrition context from AI Assistant')}
              {topicParam ? ` · ${topicParam}` : ''}
            </p>
            <p className="text-xs text-muted-foreground">
              {tr('Click Generate AI plan below to build gentle, tailored meals around what you discussed.')}
            </p>
          </div>
          <Link
            href="/assistant"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground hover:border-primary/40"
          >
            <ArrowLeft className="size-3.5" /> {tr('Back to AI Assistant')}
          </Link>
        </Card>
      )}

      <Tabs
        tabs={[
          { id: 'meals', label: t('diet.tabMeals') },
          { id: 'hydration', label: t('dash.hydration') },
          { id: 'sleep', label: t('dash.sleep') },
          { id: 'activity', label: tr('1–2 Week AI Routine') },
        ]}
        value={tab}
        onChange={setTab}
        className="self-start"
      />

      {tab === 'meals' && (
        <div className="flex flex-col gap-4 sm:gap-8">
          <Card className="flex flex-col gap-3 sm:gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{tr('Your AI nutrition preferences')}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {isNutritionOnboarded
                    ? `${tr(onbForm.food)} · ${tr(onbForm.preferredCuisine)} · ${tr(onbForm.budget)}${onbForm.dislikedFoods ? ` · Avoids: ${onbForm.dislikedFoods}` : ''}`
                    : tr('Complete a quick 1-minute profile setup so Healix tailors every meal plan to your tastes and goals.')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Btn size="sm" onClick={startGenerateFlow} disabled={generating}>
                  {generating ? <Loader2 className="animate-spin" /> : <Sparkles />}
                  {generating ? tr('Generating…') : t('diet.generatePlan')}
                </Btn>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 sm:gap-2">
              {FOOD_PREFS.map((f) => (
                <Chip
                  key={f}
                  active={pref === f}
                  onClick={async () => {
                    setOnbForm((prev) => ({ ...prev, food: f }))
                    await updateProfile({ food: f })
                    toast(tr(`Meal preference updated to ${f.toLowerCase()}`))
                  }}
                >
                  {tr(f)}
                </Chip>
              ))}
            </div>
            <p className="hidden text-xs leading-relaxed text-muted-foreground sm:block">
              {tr('Meal plans are general wellness suggestions, not medical nutrition therapy. Consult a doctor or dietitian for therapeutic diets.')}
            </p>
          </Card>

          <section ref={planSectionRef} className="flex flex-col gap-3 sm:gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
              <div>
                <h2 className="font-serif text-xl text-primary sm:text-3xl">
                  {latestPlan ? t('diet.savedPlan') : t('diet.todayPlan')}
                </h2>
                {latestPlan?.notes && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground sm:mt-1 sm:line-clamp-none sm:text-sm">{tr(latestPlan.notes)}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {savedPlans.length > 1 && (
                  <select
                    aria-label={tr('Select saved AI plan')}
                    value={latestPlan?.id || ''}
                    onChange={(e) => setSelectedPlanId(e.target.value)}
                    className="h-8 rounded-full border border-border bg-card px-3 text-xs text-foreground"
                  >
                    {savedPlans.map((p, idx) => (
                      <option key={p.id} value={p.id}>
                        {idx === 0 ? tr('Latest') : `#${idx + 1}`} · {p.date} ({p.dietPreference})
                      </option>
                    ))}
                  </select>
                )}
                {latestPlan && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs font-medium text-primary">
                    <Sparkles className="size-3.5" /> {tr(latestPlan.dietPreference)} · {latestPlan.date}
                  </span>
                )}
              </div>
            </div>

            {/* Live Healix Behaviour & Health Signals Strip + Gemini Holistic Analysis */}
            <CollapsibleCard
              title={tr('Holistic AI health & behaviour analysis')}
              icon={<Sparkles className="size-4 shrink-0 text-primary" />}
              subtitle={`${tr('Water')} ${latestPlan?.analysis?.recordedSignals?.avgWaterGlasses ?? day.water}/${latestPlan?.analysis?.recordedSignals?.waterGoal ?? (data.profile.waterGoalGlasses || 8)} · ${tr('Meds')} ${latestPlan?.analysis?.recordedSignals?.activeMedicinesCount ?? activeMedicinesList.length}`}
              mobileCollapsed
              className="border-primary/20 bg-secondary/30"
            >

              <div className="flex flex-wrap gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1 text-foreground">
                  <Droplets className="size-3.5 text-primary" />
                  {tr('Hydration')}: {latestPlan?.analysis?.recordedSignals?.avgWaterGlasses ?? day.water}/{latestPlan?.analysis?.recordedSignals?.waterGoal ?? (data.profile.waterGoalGlasses || 8)}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1 text-foreground">
                  <Moon className="size-3.5 text-primary" />
                  {tr('Sleep')}:{' '}
                  {latestPlan?.analysis?.recordedSignals?.avgSleepHours != null
                    ? `${latestPlan.analysis.recordedSignals.avgSleepHours}h`
                    : day.sleep != null
                      ? `${day.sleep}h`
                      : tr('Not logged')}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1 text-foreground">
                  <Activity className="size-3.5 text-primary" />
                  {tr('Activity')}:{' '}
                  {latestPlan?.analysis?.recordedSignals?.avgSteps != null
                    ? `${latestPlan.analysis.recordedSignals.avgSteps.toLocaleString('en-IN')} steps`
                    : day.steps != null
                      ? `${day.steps.toLocaleString('en-IN')} steps`
                      : tr(onbForm.activityLevel)}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1 text-foreground">
                  <Pill className="size-3.5 text-primary" />
                  {tr('Medicines factored')}: {latestPlan?.analysis?.recordedSignals?.activeMedicinesCount ?? activeMedicinesList.length}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1 text-foreground">
                  <Stethoscope className="size-3.5 text-primary" />
                  {tr('Symptom records')}: {latestPlan?.analysis?.recordedSignals?.recentSymptomsCount ?? recentSymptomsList.length}
                </span>
              </div>

              {latestPlan?.analysis && (latestPlan.analysis.healthSummary || latestPlan.analysis.behaviorInsights?.length > 0) ? (
                <div className="flex flex-col gap-2.5 border-t border-border/60 pt-3 text-xs">
                  {latestPlan.analysis.focusAreas?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {latestPlan.analysis.focusAreas.map((f) => (
                        <span key={f} className="rounded-full bg-primary/10 px-2.5 py-0.5 font-medium text-primary">
                          {tr(f)}
                        </span>
                      ))}
                    </div>
                  )}
                  {latestPlan.analysis.healthSummary && (
                    <p className="text-sm leading-relaxed text-foreground">{tr(latestPlan.analysis.healthSummary)}</p>
                  )}
                  {latestPlan.analysis.behaviorInsights?.length > 0 && (
                    <ul className="grid gap-1.5 sm:grid-cols-3">
                      {latestPlan.analysis.behaviorInsights.map((insight, idx) => (
                        <li key={idx} className="rounded-2xl border border-border bg-card p-3 leading-relaxed text-muted-foreground">
                          {tr(insight)}
                        </li>
                      ))}
                    </ul>
                  )}
                  {latestPlan.analysis.hydrationAndTimingTip && (
                    <p className="rounded-xl bg-card/80 px-3 py-2 text-muted-foreground">
                      <span className="font-semibold text-primary">{tr('Hydration & routine tip')}:</span>{' '}
                      {tr(latestPlan.analysis.hydrationAndTimingTip)}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {tr('Generate an AI plan to have Gemini analyze your hydration, sleep, activity, active medicines, symptoms, and daily needs into tailored meals.')}
                </p>
              )}
            </CollapsibleCard>

            {!latestPlan ? (
              <Card className="flex flex-col items-center gap-3 py-8 text-center sm:gap-4 sm:py-12">
                <ChefHat className="size-10 text-primary" />
                <div className="max-w-md space-y-1">
                  <p className="font-serif text-xl text-primary sm:text-2xl">{tr('No static meal template — build your personalised plan')}</p>
                  <p className="text-xs text-muted-foreground sm:text-sm">
                    {tr('Click Generate AI plan above to save your profile, answer a few quick questions, and get tailored meals with nutrition pie charts and recipes.')}
                  </p>
                </div>
              </Card>
            ) : (
              <div className="no-scrollbar -mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-1 md:mx-0 md:grid md:grid-cols-2 md:gap-5 md:overflow-visible md:px-0">
                {latestPlan.meals.map((m) => {
                  const logged = day.meals.some((x) => x.name === m.name)
                  const savedFav = favoriteMeals.find((f) => f.name === m.name)
                  const isExpanded = expandedMeal === m.slot
                  const qWeb = encodeURIComponent(`${m.name} healthy Indian recipe`)
                  const qVideo = encodeURIComponent(`${m.name} recipe`)
                  const webRecipeUrl = `https://www.google.com/search?q=${qWeb}`
                  const videoRecipeUrl = `https://www.youtube.com/results?search_query=${qVideo}`
                  return (
                    <article key={m.slot} className="flex w-[86vw] max-w-sm shrink-0 snap-start flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition hover:border-primary/40 sm:rounded-3xl md:w-auto md:max-w-none">
                      <div className="flex items-center justify-between border-b border-border/70 bg-secondary/45 px-5 py-4">
                        <div className="flex flex-col">
                          <span className="text-xs font-semibold uppercase tracking-wider text-primary">{tr(m.slot)}</span>
                          {m.cuisine && <span className="text-[11px] text-muted-foreground">{tr(m.cuisine)}</span>}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-card px-3 py-1 text-xs font-semibold text-primary">
                            ~{m.kcal} kcal
                          </span>
                          <button
                            type="button"
                            onClick={() => (savedFav ? removeFavoriteMeal(savedFav.id) : saveFavoriteMeal(m))}
                            aria-label={savedFav ? 'Remove from favourites' : 'Save favourite meal'}
                            className={cn(
                              'flex size-8 cursor-pointer items-center justify-center rounded-full transition',
                              savedFav ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground hover:text-primary',
                            )}
                          >
                            <Heart className={cn('size-4', savedFav && 'fill-current')} />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-1 flex-col gap-4 p-5">
                        <div>
                          <h3 className="font-serif text-2xl leading-snug text-foreground text-pretty">{tr(m.name)}</h3>
                          {m.portionSize && (
                            <p className="mt-1 text-xs font-medium text-primary">
                              {tr('Portion size')}: <span className="font-normal text-foreground">{tr(m.portionSize)}</span>
                            </p>
                          )}
                          {m.details && <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{tr(m.details)}</p>}
                        </div>

                        <NutritionPieChart macros={m.macros} kcal={m.kcal} size="sm" />

                        <VitaminsBadges items={m.vitaminsMinerals} label="Vitamins & mineral content" />

                        {(m.ingredients?.length || m.instructions) && (
                          <div className="space-y-2 rounded-2xl border border-border/70 bg-muted/25 p-3.5 text-xs">
                            {m.ingredients && m.ingredients.length > 0 && (
                              <div>
                                <p className="font-semibold text-foreground">{tr('Key ingredients')}</p>
                                <p className="mt-0.5 leading-relaxed text-muted-foreground">
                                  {m.ingredients.slice(0, isExpanded ? 10 : 5).map((ing) => tr(ing)).join(' · ')}
                                  {!isExpanded && m.ingredients.length > 5 ? ` (+${m.ingredients.length - 5} more)` : ''}
                                </p>
                              </div>
                            )}
                            {m.instructions && (
                              <div>
                                <p className="font-semibold text-foreground">{tr('How to prepare')}</p>
                                <p className={cn('mt-0.5 leading-relaxed text-muted-foreground', !isExpanded && 'line-clamp-2')}>
                                  {tr(m.instructions)}
                                </p>
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => setExpandedMeal(isExpanded ? null : m.slot)}
                              className="cursor-pointer text-[11px] font-medium text-primary hover:underline"
                            >
                              {isExpanded ? tr('Show less') : tr('Read full ingredients & steps')}
                            </button>
                          </div>
                        )}

                        {m.alternatives && m.alternatives.length > 0 && (
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            <span className="font-semibold text-foreground">{tr('Alternatives')}:</span>{' '}
                            {m.alternatives.map((alt) => tr(alt)).join(' · ')}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-2">
                          <a
                            href={webRecipeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/45 px-3 py-1.5 text-xs font-medium text-primary transition hover:border-primary/40 hover:bg-secondary"
                          >
                            <UtensilsCrossed className="size-3.5" />
                            {tr('Full recipe guide')}
                            <ExternalLink className="size-3" />
                          </a>
                          <a
                            href={videoRecipeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/45 px-3 py-1.5 text-xs font-medium text-primary transition hover:border-primary/40 hover:bg-secondary"
                          >
                            <PlayCircle className="size-3.5" />
                            {tr('Watch recipe video')}
                            <ExternalLink className="size-3" />
                          </a>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {m.tags.map((tag) => (
                            <span key={tag} className="rounded-full bg-secondary px-2.5 py-0.5 text-xs text-primary">
                              {tr(tag)}
                            </span>
                          ))}
                        </div>

                        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                          <Btn
                            size="sm"
                            variant="outline"
                            disabled={replacingSlot === m.slot}
                            onClick={async () => {
                              setReplacingSlot(m.slot)
                              await replaceDietMeal(latestPlan.id, m.slot)
                              setReplacingSlot(null)
                            }}
                          >
                            <RefreshCw className={cn('size-3.5', replacingSlot === m.slot && 'animate-spin')} />
                            {tr('Swap dish')}
                          </Btn>
                          <Btn size="sm" variant={logged ? 'outline' : 'secondary'} disabled={logged} onClick={() => logPlanned(m)}>
                            {logged ? (
                              <>
                                <Check className="size-3.5" /> {tr('Logged')}
                              </>
                            ) : (
                              tr('Log meal')
                            )}
                          </Btn>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}

            {latestPlan && latestPlan.meals.length > 0 && (() => {
              const pantryTerms = `${pantryInput},${dailyCtx.availableIngredients}`
                .split(/[,;\n]+/)
                .map((s) => s.trim().toLowerCase())
                .filter((s) => s.length >= 2)

              const ingredientMap = new Map<string, GroceryEntry>()
              for (const meal of latestPlan.meals) {
                const rawList = extractMealIngredients(meal)
                for (const raw of rawList) {
                  const key = raw.toLowerCase()
                  const existing = ingredientMap.get(key)
                  if (existing) {
                    if (!existing.usedIn.includes(meal.slot)) existing.usedIn.push(meal.slot)
                  } else {
                    ingredientMap.set(key, {
                      key,
                      label: raw,
                      category: categorizeGrocery(raw),
                      usedIn: [meal.slot],
                      isCustom: false,
                    })
                  }
                }
              }

              for (const custom of customGroceries) {
                const key = custom.toLowerCase()
                if (!ingredientMap.has(key)) {
                  ingredientMap.set(key, {
                    key,
                    label: custom,
                    category: 'Custom',
                    usedIn: [],
                    isCustom: true,
                  })
                }
              }

              const allEntries = Array.from(ingredientMap.values())
              const skippedInKitchen = allEntries.filter(
                (entry) =>
                  !entry.isCustom &&
                  pantryTerms.some((term) => entry.key.includes(term) || term.includes(entry.key)),
              )
              const activeEntries = allEntries.filter(
                (entry) =>
                  entry.isCustom ||
                  !pantryTerms.some((term) => entry.key.includes(term) || term.includes(entry.key)),
              )

              if (allEntries.length === 0) return null

              const categories: Array<'All' | GroceryCategory> = [
                'All',
                'Produce',
                'Grains & Dal',
                'Dairy & Protein',
                'Spices & Pantry',
                'Custom',
              ]
              const visibleEntries =
                groceryCategory === 'All'
                  ? activeEntries
                  : activeEntries.filter((e) => e.category === groceryCategory)

              const activeKeys = activeEntries.map((e) => e.key)
              const checkedCount = activeEntries.filter(
                (e) => checkedGroceries.includes(e.key) || checkedGroceries.includes(e.label),
              ).length
              const remainingEntries = activeEntries.filter(
                (e) => !checkedGroceries.includes(e.key) && !checkedGroceries.includes(e.label),
              )

              const shareLines = [
                `${tr('Healix Smart Grocery List')} (${groceryHorizon === 'week' ? tr('7-Day Stock') : tr('Today')})`,
                ...remainingEntries.map((e) =>
                  `- ${tr(e.label)}${e.usedIn.length ? ` (${e.usedIn.map((s) => tr(s)).join(', ')})` : ''}${groceryHorizon === 'week' ? ' x7' : ''}`,
                ),
              ]
              const shareText = shareLines.join('\n')

              return (
                <CollapsibleCard
                  title={tr('Smart Grocery List')}
                  icon={<ShoppingBasket className="size-4 shrink-0 text-primary" />}
                  badge={
                    <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-primary">
                      {checkedCount}/{activeEntries.length} {tr('picked')}
                    </span>
                  }
                  subtitle={tr('Auto-extracted ingredients skipping items already at home')}
                  mobileCollapsed
                  className="border-primary/20"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      {tr('Extracts raw ingredients from your current AI meal plan and automatically skips items you already have at home.')}
                    </p>
                    <div className="flex items-center gap-1 rounded-full border border-border bg-secondary/40 p-1 text-xs">
                      <button
                        type="button"
                        onClick={() => setGroceryHorizon('day')}
                        className={cn(
                          'rounded-full px-3 py-1 font-medium transition',
                          groceryHorizon === 'day' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {tr('1-Day')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setGroceryHorizon('week')}
                        className={cn(
                          'rounded-full px-3 py-1 font-medium transition',
                          groceryHorizon === 'week' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {tr('7-Day Stock')}
                      </button>
                    </div>
                  </div>

                  {/* Pantry exclusion bar */}
                  <div className="flex flex-col gap-2 rounded-2xl border border-border bg-secondary/25 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                        {tr('Already at home (auto-skipped from shopping list)')}
                      </label>
                      {skippedInKitchen.length > 0 && (
                        <span className="text-[11px] font-medium text-emerald-700">
                          {skippedInKitchen.length} {tr('items skipped')}
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      value={pantryInput}
                      onChange={(e) => updatePantryInput(e.target.value)}
                      placeholder={tr('e.g. rice, turmeric, curd, onion, oil...')}
                      className={cn(inputClass, 'bg-card text-xs')}
                    />
                    {skippedInKitchen.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {skippedInKitchen.map((skip) => (
                          <span
                            key={skip.key}
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] text-emerald-800"
                          >
                            <Check className="size-3" /> {tr(skip.label)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Category tabs */}
                  <div className="flex flex-wrap gap-1.5">
                    {categories.map((cat) => {
                      const count =
                        cat === 'All'
                          ? activeEntries.length
                          : activeEntries.filter((e) => e.category === cat).length
                      if (cat !== 'All' && count === 0) return null
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setGroceryCategory(cat)}
                          className={cn(
                            'rounded-full border px-3 py-1 text-xs font-medium transition',
                            groceryCategory === cat
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
                          )}
                        >
                          {tr(cat)} ({count})
                        </button>
                      )
                    })}
                  </div>

                  {/* Checklist */}
                  {visibleEntries.length === 0 ? (
                    <p className="rounded-2xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                      {tr('All ingredients in this filter are already in your kitchen or checked off.')}
                    </p>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {visibleEntries.map((entry) => {
                        const done =
                          checkedGroceries.includes(entry.key) || checkedGroceries.includes(entry.label)
                        return (
                          <div
                            key={entry.key}
                            className={cn(
                              'flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-left transition',
                              done
                                ? 'border-primary/30 bg-secondary/50 text-muted-foreground'
                                : 'border-border bg-card text-foreground hover:border-primary/40',
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => toggleGroceryItem(entry.key)}
                              className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                            >
                              <span
                                className={cn(
                                  'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border',
                                  done
                                    ? 'border-primary bg-primary text-primary-foreground'
                                    : 'border-muted-foreground/40',
                                )}
                              >
                                {done && <Check className="size-3" />}
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className={cn('truncate text-xs font-semibold', done && 'line-through')}>
                                  {tr(entry.label)}
                                  {groceryHorizon === 'week' && !entry.isCustom ? ' · ×7' : ''}
                                </p>
                                <p className="truncate text-[10px] text-muted-foreground">
                                  {tr(entry.category)}
                                  {entry.usedIn.length > 0
                                    ? ` · ${tr('For')}: ${entry.usedIn.map((s) => tr(s)).join(', ')}`
                                    : ''}
                                </p>
                              </div>
                            </button>
                            {entry.isCustom && (
                              <button
                                type="button"
                                onClick={() => removeCustomGrocery(entry.label)}
                                title={tr('Remove custom item')}
                                className="rounded-lg p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {/* Add custom item + Export / Share */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                    <div className="flex w-full items-center gap-2 sm:min-w-[220px] sm:flex-1">
                      <input
                        type="text"
                        value={groceryInput}
                        onChange={(e) => setGroceryInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            addCustomGrocery()
                          }
                        }}
                        placeholder={tr('Add extra item (e.g. Bananas, Chia seeds)...')}
                        className={cn(inputClass, 'text-xs')}
                      />
                      <Btn type="button" size="sm" variant="secondary" onClick={addCustomGrocery}>
                        <Plus className="size-3.5" /> {tr('Add')}
                      </Btn>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {checkedCount > 0 && (
                        <Btn
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => clearCheckedGroceries(activeKeys)}
                        >
                          <RotateCcw className="size-3.5" /> {tr('Reset')}
                        </Btn>
                      )}
                      <Btn
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={remainingEntries.length === 0}
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(shareText)
                            setCopiedGroceries(true)
                            toast.success(tr('Remaining grocery list copied!'))
                            setTimeout(() => setCopiedGroceries(false), 2000)
                          } catch {
                            toast.error(tr('Could not copy to clipboard.'))
                          }
                        }}
                      >
                        <Copy className="size-3.5" />
                        {copiedGroceries ? tr('Copied!') : tr('Copy remaining')}
                      </Btn>
                      <a
                        href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border border-emerald-600/30 bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-700',
                          remainingEntries.length === 0 && 'pointer-events-none opacity-50',
                        )}
                      >
                        <MessageCircle className="size-3.5" /> {tr('WhatsApp List')}
                      </a>
                    </div>
                  </div>
                </CollapsibleCard>
              )
            })()}
          </section>

          {favoriteMeals.length > 0 && (
            <Card className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Bookmark className="size-4 text-primary" />
                <h2 className="font-serif text-2xl text-primary">{t('diet.favoritesTitle')} ({favoriteMeals.length})</h2>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {favoriteMeals.map((fav) => (
                  <div key={fav.id} className="flex items-start justify-between gap-3 rounded-2xl border border-border bg-card p-3.5">
                    <div className="min-w-0 flex-1">
                      <span className="text-[11px] font-medium uppercase tracking-wider text-primary">
                        {tr(fav.slot)}{fav.cuisine ? ` · ${fav.cuisine}` : ''}
                      </span>
                      <p className="truncate font-medium text-foreground">{fav.name}</p>
                      <p className="text-xs text-muted-foreground">~{fav.kcal} kcal</p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Btn
                        size="sm"
                        variant="secondary"
                        onClick={async () => {
                          await addMeal({ slot: fav.slot, name: fav.name, kcal: fav.kcal, qualityTags: ['Home-cooked'] })
                          toast.success(`${fav.slot} logged · +5 pts`)
                        }}
                      >
                        {tr('Log')}
                      </Btn>
                      <button
                        type="button"
                        onClick={() => removeFavoriteMeal(fav.id)}
                        className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-destructive"
                        aria-label={`Remove ${fav.name}`}
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <CollapsibleCard
            title={tr('Adult BMI calculator')}
            icon={<Scale className="size-4 shrink-0 text-primary" />}
            badge={
              bmi !== null ? (
                <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-primary">
                  BMI {bmi.toFixed(1)} · {tr(bmiCategory || '')}
                </span>
              ) : undefined
            }
            mobileCollapsed
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={tr('Height (cm)')} htmlFor="bmi-h">
                <input
                  id="bmi-h"
                  inputMode="decimal"
                  value={bmiHeight}
                  onChange={(e) => setBmiHeight(e.target.value)}
                  placeholder="e.g. 165"
                  className={inputClass}
                />
              </Field>
              <Field label={tr('Weight (kg)')} htmlFor="bmi-w">
                <input
                  id="bmi-w"
                  inputMode="decimal"
                  value={bmiWeight}
                  onChange={(e) => setBmiWeight(e.target.value)}
                  placeholder="e.g. 62"
                  className={inputClass}
                />
              </Field>
              <div className="flex items-end">
                <Btn
                  variant="secondary"
                  className="w-full"
                  disabled={bmi === null}
                  onClick={async () => {
                    if (bmi === null) return
                    await updateProfile({ height: bmiHeight, weight: bmiWeight })
                    toast.success(tr('Height & weight saved to profile'))
                  }}
                >
                  {tr('Save to profile')}
                </Btn>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {bmi === null
                ? tr('Enter your height (cm) and weight (kg) to calculate adult BMI. Unknown values are never assumed.')
                : tr('WHO adult BMI categories: <18.5 Underweight · 18.5–24.9 Normal · 25.0–29.9 Overweight · ≥30.0 Obese. Note: for South Asian adults, doctors often review cardiometabolic risk starting around BMI 23.0.')}
            </p>
          </CollapsibleCard>

          <section className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
            <Card className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-serif text-2xl text-primary">{tr('Meal log')}</h2>
                  <p className="text-xs text-muted-foreground">
                    {tr('Record portions, plate quality, and how your stomach felt so AI adapts future meals.')}
                  </p>
                </div>
                <Btn
                  size="sm"
                  onClick={() => {
                    setEditingMealId(null)
                    setForm({
                      slot: 'Lunch',
                      name: '',
                      kcal: '',
                      portionSize: '',
                      hungerBefore: 'moderate',
                      digestiveFeedback: 'satisfied',
                      qualityTags: ['Home-cooked'],
                      notes: '',
                    })
                    setOpen(true)
                  }}
                >
                  <Plus /> {tr('Add meal')}
                </Btn>
              </div>
              {day.meals.length === 0 ? (
                <p className="py-6 text-sm text-muted-foreground">
                  {tr('Nothing logged yet today. Logging 3 meals completes the healthy eating challenge.')}
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    <span className="rounded-full bg-secondary px-2.5 py-1 font-medium text-primary">
                      {day.meals.filter((m) => m.qualityTags?.includes('Home-cooked')).length}/{day.meals.length} {tr('home-cooked')}
                    </span>
                    <span className="rounded-full bg-secondary px-2.5 py-1 font-medium text-primary">
                      {day.meals.filter((m) => m.qualityTags?.some((q) => q === 'High protein' || q === 'Fibre-rich')).length}{' '}
                      {tr('protein/fibre rich')}
                    </span>
                    {day.meals.some((m) => m.digestiveFeedback === 'acidity_bloating' || m.digestiveFeedback === 'heavy_full') && (
                      <span className="rounded-full bg-amber-500/15 px-2.5 py-1 font-medium text-amber-800 dark:text-amber-200">
                        {tr('Digestion discomfort noted — AI will keep next meals lighter')}
                      </span>
                    )}
                  </div>
                  <ul className="flex flex-col divide-y divide-border">
                    {day.meals.map((m) => {
                      const feedbackLabel = DIGESTIVE_FEEDBACK_OPTIONS.find((x) => x.value === m.digestiveFeedback)?.label
                      const showChart = expandedLoggedMeal === m.id
                      return (
                        <li key={m.id} className="flex flex-col gap-2 py-3">
                          <div className="flex items-start gap-2">
                            <span className="mt-0.5 w-20 shrink-0 text-xs font-medium uppercase tracking-wider text-muted-foreground">{tr(m.slot)}</span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-foreground">{tr(m.name)}</p>
                              <div className="mt-0.5 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                                {m.portionSize && <span>{tr('Portion')}: {tr(m.portionSize)}</span>}
                                {m.kcal > 0 && <span>· {m.kcal} kcal</span>}
                                {feedbackLabel && <span>· {tr('Felt')}: {tr(feedbackLabel)}</span>}
                                {m.qualityTags?.map((q) => (
                                  <span key={q} className="rounded-full bg-secondary/60 px-2 py-0.5 text-[10px] text-primary">
                                    {tr(q)}
                                  </span>
                                ))}
                              </div>
                              {(m.macros || (m.vitaminsMinerals && m.vitaminsMinerals.length > 0)) && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedLoggedMeal(showChart ? null : m.id)}
                                  className="mt-1 cursor-pointer text-[11px] font-medium text-primary hover:underline"
                                >
                                  {showChart ? tr('Hide nutrition pie & vitamins') : tr('View protein % pie & vitamins')}
                                </button>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMealId(m.id)
                                setForm({
                                  slot: m.slot as MealSlot,
                                  name: m.name,
                                  kcal: m.kcal ? String(m.kcal) : '',
                                  portionSize: m.portionSize || '',
                                  hungerBefore: m.hungerBefore || 'moderate',
                                  digestiveFeedback: m.digestiveFeedback || 'satisfied',
                                  qualityTags: m.qualityTags || [],
                                  notes: m.notes || '',
                                  macros: m.macros,
                                  vitaminsMinerals: m.vitaminsMinerals,
                                  balanceSummary: m.balanceSummary,
                                })
                                setOpen(true)
                              }}
                              className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-primary"
                              aria-label={`Edit ${m.name}`}
                            >
                              <Pencil className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await removeMeal(m.id)
                                toast('Meal removed')
                              }}
                              className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-destructive"
                              aria-label={`Remove ${m.name}`}
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                          {showChart && (
                            <div className="ml-0 flex flex-col gap-2 rounded-2xl bg-muted/35 p-3 sm:ml-20">
                              <NutritionPieChart macros={m.macros} kcal={m.kcal} size="sm" />
                              <VitaminsBadges items={m.vitaminsMinerals} label="Vitamins & minerals" />
                              {m.balanceSummary && <p className="text-xs text-muted-foreground">{tr(m.balanceSummary)}</p>}
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </>
              )}
              <p className="border-t border-border pt-3 text-sm text-muted-foreground">
                {day.meals.length} {tr('meals')} · ~{kcal.toLocaleString('en-IN')} kcal — {tr('listen to your hunger and digestive comfort.')}
              </p>
            </Card>
            <CollapsibleCard title={tr('Food groups')} subtitle={tr('Quick-tap to log a meal')} mobileCollapsed>
              <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                {FOOD_CATEGORIES.map((c, i) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setEditingMealId(null)
                      setForm((f) => ({
                        ...f,
                        name: c.example.split(',')[0],
                        macros: undefined,
                        vitaminsMinerals: undefined,
                        balanceSummary: undefined,
                      }))
                      setOpen(true)
                    }}
                    className="flex cursor-pointer flex-col items-start gap-2 rounded-2xl bg-secondary/50 p-3.5 text-left transition hover:bg-secondary sm:p-4"
                  >
                    <PictogramBadge name={(['nutrition', 'heart', 'lungs', 'nutrition', 'hydration', 'activity'] as const)[i]} size="sm" tone="white" />
                    <span className="text-sm font-medium text-foreground">{tr(c.label)}</span>
                    <span className="line-clamp-2 text-xs leading-snug text-muted-foreground">{tr(c.example)}</span>
                  </button>
                ))}
              </div>
            </CollapsibleCard>
          </section>

          <CollapsibleCard title={tr('Weekly meals logged')} mobileCollapsed>
            <WeeklyChart metric="kcal" />
          </CollapsibleCard>
        </div>
      )}

      {tab === 'hydration' && (
        <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
          <HydrationTracker />
          <Card className="flex flex-col gap-3">
            <h2 className="font-serif text-2xl text-primary">This week</h2>
            <WeeklyChart metric="water" />
          </Card>
        </div>
      )}
      {tab === 'sleep' && (
        <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
          <div className="flex flex-col gap-4">
            <SleepCard />
            <Card className="flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <Bell className="size-4 text-primary" />
                <div>
                  <p className="font-medium text-foreground">{tr('Bedtime & early wake-up alarm reminders')}</p>
                  <p className="text-xs text-muted-foreground">
                    {tr('Get a calm bedtime chime (e.g. 10:00 PM) to wind down and an uplifting morning bell to wake up early.')}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-3 rounded-2xl border border-border bg-secondary/30 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-foreground">{tr('Bedtime sleep reminder')}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(data.profile.reminderSettings?.sleepBedtimeEnabled)}
                    aria-label={tr('Bedtime sleep reminder')}
                    onClick={async () => {
                      unlockAlarmAudio()
                      const nextOn = !data.profile.reminderSettings?.sleepBedtimeEnabled
                      const bed = data.profile.sleepScheduleBedtime || '22:00'
                      const ok = await updateProfile({ reminderSettings: { sleepBedtimeEnabled: nextOn } })
                      if (!ok) return
                      if (nextOn) {
                        const dateKeyToday = new Date().toISOString().slice(0, 10)
                        localStorage.removeItem(`healix:alarm:bed:${dateKeyToday}:${bed}`)
                        await ensureNotificationPermission()
                        playAlarmSound((data.profile.reminderSettings?.sleepSound as AlarmSoundId) || 'soft-chime', { repeatCount: 1 })
                      }
                      toast.success(nextOn ? tr('Bedtime reminder enabled & saved') : tr('Bedtime reminder paused'))
                    }}
                    className={cn(
                      'relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition',
                      data.profile.reminderSettings?.sleepBedtimeEnabled ? 'bg-primary' : 'bg-muted',
                    )}
                  >
                    <span
                      className={cn(
                        'absolute top-0.5 size-5 rounded-full bg-card shadow transition-all',
                        data.profile.reminderSettings?.sleepBedtimeEnabled ? 'left-5' : 'left-0.5',
                      )}
                    />
                  </button>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <Field label={tr('Target bedtime (e.g. 10:00 PM)')} htmlFor="bed-sched">
                    <input
                      id="bed-sched"
                      type="time"
                      value={data.profile.sleepScheduleBedtime || '22:00'}
                      onChange={(e) => {
                        const val = e.target.value
                        const dateKeyToday = new Date().toISOString().slice(0, 10)
                        localStorage.removeItem(`healix:alarm:bed:${dateKeyToday}:${val}`)
                        void updateProfile({ sleepScheduleBedtime: val })
                      }}
                      className={inputClass}
                    />
                  </Field>
                  <Field label={tr('Bedtime sound')} htmlFor="bed-sound">
                    <select
                      id="bed-sound"
                      value={data.profile.reminderSettings?.sleepSound || 'soft-chime'}
                      onChange={(e) => {
                        const s = e.target.value as AlarmSoundId
                        unlockAlarmAudio()
                        void updateProfile({ reminderSettings: { sleepSound: s } })
                        playAlarmSound(s, {
                          repeatCount: 1,
                          speak: data.profile.reminderSettings?.speakAlerts !== false,
                          voiceText: tr('It is time to sleep. Wind down for proper rest.'),
                          speechLang: getLangMeta(lang).speechLang,
                        })
                      }}
                      className={inputClass}
                    >
                      {ALARM_SOUNDS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {tr(s.label)}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Btn
                  type="button"
                  size="sm"
                  variant="outline"
                  className="self-start"
                  onClick={async () => {
                    unlockAlarmAudio()
                    await ensureNotificationPermission()
                    const s = (data.profile.reminderSettings?.sleepSound as AlarmSoundId) || 'soft-chime'
                    dispatchHealixAlarmTest({
                      kind: 'sleep-bed',
                      title: `${tr('Bedtime sleep reminder')} · ${data.profile.sleepScheduleBedtime || '22:00'}`,
                      body: tr('It is time to sleep. Wind down for proper rest.'),
                      sound: s,
                      speak: data.profile.reminderSettings?.speakAlerts !== false,
                      speechLang: getLangMeta(lang).speechLang,
                    })
                  }}
                >
                  <Volume2 className="size-3.5" /> {tr('Test bedtime alarm')}
                </Btn>
              </div>

              <div className="flex flex-col gap-3 rounded-2xl border border-border bg-secondary/30 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-foreground">{tr('Early wake-up alarm')}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(data.profile.reminderSettings?.sleepWakeEnabled)}
                    aria-label={tr('Early wake-up alarm')}
                    onClick={async () => {
                      unlockAlarmAudio()
                      const nextOn = !data.profile.reminderSettings?.sleepWakeEnabled
                      const wake = data.profile.sleepScheduleWakeTime || '06:00'
                      const ok = await updateProfile({ reminderSettings: { sleepWakeEnabled: nextOn } })
                      if (!ok) return
                      if (nextOn) {
                        const dateKeyToday = new Date().toISOString().slice(0, 10)
                        localStorage.removeItem(`healix:alarm:wake:${dateKeyToday}:${wake}`)
                        await ensureNotificationPermission()
                        playAlarmSound((data.profile.reminderSettings?.sleepWakeSound as AlarmSoundId) || 'morning-bell', { repeatCount: 1 })
                      }
                      toast.success(nextOn ? tr('Early wake-up alarm enabled & saved') : tr('Early wake-up alarm paused'))
                    }}
                    className={cn(
                      'relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition',
                      data.profile.reminderSettings?.sleepWakeEnabled ? 'bg-primary' : 'bg-muted',
                    )}
                  >
                    <span
                      className={cn(
                        'absolute top-0.5 size-5 rounded-full bg-card shadow transition-all',
                        data.profile.reminderSettings?.sleepWakeEnabled ? 'left-5' : 'left-0.5',
                      )}
                    />
                  </button>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <Field label={tr('Target wake time (early)')} htmlFor="wake-sched">
                    <input
                      id="wake-sched"
                      type="time"
                      value={data.profile.sleepScheduleWakeTime || '06:00'}
                      onChange={(e) => {
                        const val = e.target.value
                        const dateKeyToday = new Date().toISOString().slice(0, 10)
                        localStorage.removeItem(`healix:alarm:wake:${dateKeyToday}:${val}`)
                        void updateProfile({ sleepScheduleWakeTime: val })
                      }}
                      className={inputClass}
                    />
                  </Field>
                  <Field label={tr('Wake-up alarm sound')} htmlFor="wake-sound">
                    <select
                      id="wake-sound"
                      value={data.profile.reminderSettings?.sleepWakeSound || 'morning-bell'}
                      onChange={(e) => {
                        const s = e.target.value as AlarmSoundId
                        unlockAlarmAudio()
                        void updateProfile({ reminderSettings: { sleepWakeSound: s } })
                        playAlarmSound(s, {
                          repeatCount: 1,
                          speak: data.profile.reminderSettings?.speakAlerts !== false,
                          voiceText: tr('Good morning! Time to wake up early and start fresh.'),
                          speechLang: getLangMeta(lang).speechLang,
                        })
                      }}
                      className={inputClass}
                    >
                      {ALARM_SOUNDS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {tr(s.label)}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Btn
                  type="button"
                  size="sm"
                  variant="outline"
                  className="self-start"
                  onClick={async () => {
                    unlockAlarmAudio()
                    await ensureNotificationPermission()
                    const s = (data.profile.reminderSettings?.sleepWakeSound as AlarmSoundId) || 'morning-bell'
                    dispatchHealixAlarmTest({
                      kind: 'sleep-wake',
                      title: `${tr('Early wake-up alarm')} · ${data.profile.sleepScheduleWakeTime || '06:00'}`,
                      body: tr('Good morning! Time to wake up early and start fresh.'),
                      sound: s,
                      speak: data.profile.reminderSettings?.speakAlerts !== false,
                      speechLang: getLangMeta(lang).speechLang,
                    })
                  }}
                >
                  <Volume2 className="size-3.5" /> {tr('Test wake-up alarm')}
                </Btn>
              </div>
              <p className="text-xs text-muted-foreground">{tr('Consistent bedtime and early wake times strengthen your circadian rhythm.')}</p>
            </Card>
            <Card className="flex flex-col gap-2 bg-secondary/50">
              <p className="font-medium text-foreground">Can’t sleep? Wind-down & breathing</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Dim screens, keep lighting warm, and try 4-7-8 breathing below to settle your nervous system.
              </p>
              <BreathingWidget compact />
            </Card>
          </div>
          <Card className="flex flex-col gap-3 self-start">
            <h2 className="font-serif text-2xl text-primary">Sleep this week</h2>
            <WeeklyChart metric="sleep" />
          </Card>
        </div>
      )}
      {tab === 'activity' && (
        <div className="flex flex-col gap-6">
          <Card className="flex flex-col gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                {tr('Personalised AI lifestyle & movement planner')}
              </p>
              <h2 className="mt-1 font-serif text-2xl text-primary">
                {tr('Build your 1-week or 2-week diet & daily routine')}
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {tr('Replaces generic step counting with a tailored 7-day or 14-day schedule connected to your AI diet plan, recommended daily walking steps, active windows, and rest.')}
              </p>
            </div>

            <form onSubmit={generateRoutinePlan} className="grid gap-3 md:grid-cols-[auto_1fr_auto_auto]">
              <div className="flex rounded-full bg-muted p-1">
                {([1, 2] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setRoutineWeeks(w)}
                    className={cn(
                      'cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition',
                      routineWeeks === w ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {w === 1 ? tr('1 Week (7 Days)') : tr('2 Weeks (14 Days)')}
                  </button>
                ))}
              </div>
              <select
                aria-label={tr('Routine goal focus')}
                value={routineFocus}
                onChange={(e) => setRoutineFocus(e.target.value)}
                className={inputClass}
              >
                <option value="Balanced nutrition, energy & sleep routine">{tr('Balanced nutrition, energy & sleep routine')}</option>
                <option value="Digestive & gut comfort after meals">{tr('Digestive & gut comfort after meals')}</option>
                <option value="Steady weight & blood-sugar rhythm">{tr('Steady weight & blood-sugar rhythm')}</option>
                <option value="Stress recovery, mobility & stamina">{tr('Stress recovery, mobility & stamina')}</option>
              </select>
              <select
                aria-label={tr('Daily active time')}
                value={routineMinutes}
                onChange={(e) => setRoutineMinutes(Number(e.target.value))}
                className={inputClass}
              >
                <option value={20}>{tr('20 min / day')}</option>
                <option value={35}>{tr('35 min / day')}</option>
                <option value={60}>{tr('60 min / day')}</option>
              </select>
              <Btn type="submit" disabled={generatingRoutine}>
                {generatingRoutine ? <Loader2 className="animate-spin size-4" /> : <Sparkles className="size-4" />}
                {generatingRoutine ? tr('Planning…') : tr('Generate AI routine')}
              </Btn>
            </form>
          </Card>

          {!routine ? (
            <Card className="flex flex-col items-center gap-3 py-12 text-center">
              <Calendar className="size-9 text-primary" />
              <p className="font-serif text-2xl text-primary">{tr('No 1–2 week routine generated yet')}</p>
              <p className="max-w-md text-sm text-muted-foreground">
                {tr('Choose 1 week or 2 weeks above and let Gemini design a tailored schedule with recommended daily steps, meal habits, and recovery.')}
              </p>
            </Card>
          ) : (
            <div className="flex flex-col gap-6">
              <Card className="flex flex-col gap-4 border-primary/25 bg-secondary/35">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground">
                    {routine.durationWeeks === 2 ? tr('2-Week Plan (14 Days)') : tr('1-Week Plan (7 Days)')} · {tr(routine.goalFocus)}
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-foreground">{tr(routine.summary)}</p>
                {routine.dailyStepGuidance && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-primary/20 bg-card p-3.5 text-xs">
                    <Footprints className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div>
                      <p className="font-semibold text-primary">{tr('Recommended daily step & walking guidance')}</p>
                      <p className="mt-0.5 leading-relaxed text-foreground">{tr(routine.dailyStepGuidance)}</p>
                    </div>
                  </div>
                )}

                {routine.dailySchedule?.length > 0 && (
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                    {routine.dailySchedule.map((slot, i) => (
                      <div key={i} className="rounded-2xl border border-border bg-card p-3 text-xs">
                        <p className="flex items-center gap-1.5 font-semibold text-primary">
                          <Clock className="size-3.5" /> {tr(slot.timeWindow)}
                        </p>
                        <p className="mt-1 font-medium text-foreground">{tr(slot.activity)}</p>
                        <p className="mt-0.5 text-muted-foreground">{tr(slot.purpose)}</p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <div className="no-scrollbar -mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-1 md:mx-0 md:grid md:grid-cols-2 md:gap-4 md:overflow-visible md:px-0">
                {routine.days.map((d) => (
                  <Card key={d.day} className="flex w-[84vw] max-w-sm shrink-0 snap-start flex-col gap-2.5 md:w-auto md:max-w-none">
                    <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
                      <span className="font-serif text-lg text-primary">{tr(d.label)}</span>
                      <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-medium text-primary">
                        {tr(d.focus)}
                      </span>
                    </div>
                    <div className="space-y-1.5 text-xs">
                      <p className="text-foreground">
                        <span className="font-semibold text-primary">{tr('Diet & hydration')}:</span> {tr(d.mealHabit)}
                      </p>
                      <p className="text-foreground">
                        <span className="font-semibold text-primary">{tr('Movement & steps')}:</span> {tr(d.movementAndSteps)}
                      </p>
                      <p className="text-muted-foreground">
                        <span className="font-semibold text-foreground">{tr('Mindfulness & rest')}:</span> {tr(d.mindfulnessAndRest)}
                      </p>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => {
          setOpen(false)
          setEditingMealId(null)
        }}
        title={editingMealId ? tr('Edit meal log') : tr('Log a meal & how it felt')}
        description={tr('Track portion, plate balance, and digestive response so your nutrition log gives genuine insight.')}
        wide
      >
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr('Meal slot')} htmlFor="slot">
              <select id="slot" value={form.slot} onChange={(e) => setForm((f) => ({ ...f, slot: e.target.value as MealSlot }))} className={inputClass}>
                {['Breakfast', 'Lunch', 'Snack', 'Dinner'].map((s) => (
                  <option key={s} value={s}>
                    {tr(s)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={tr('Portion size')} htmlFor="meal-portion" optional={t('onb.optional')}>
              <input
                id="meal-portion"
                value={form.portionSize}
                onChange={(e) => setForm((f) => ({ ...f, portionSize: e.target.value }))}
                className={inputClass}
                placeholder={tr('e.g. 1 bowl + 2 phulkas')}
              />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1.5fr_1fr]">
            <Field label={tr('What did you eat?')} htmlFor="meal-name">
              <input id="meal-name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className={inputClass} placeholder={tr('e.g. 2 rotis, dal, bhindi')} autoFocus />
            </Field>
            <Field label={tr('Approx. calories')} htmlFor="kcal" optional={t('onb.optional')} error={error}>
              <input id="kcal" inputMode="numeric" value={form.kcal} onChange={(e) => setForm((f) => ({ ...f, kcal: e.target.value }))} className={inputClass} placeholder="e.g. 380" />
            </Field>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary/20 bg-secondary/30 px-3.5 py-2.5">
            <span className="text-xs text-muted-foreground">
              {tr('Want to inspect % protein, carbs, fat & vitamins before saving?')}
            </span>
            <Btn type="button" size="sm" variant="secondary" disabled={analyzingMeal} onClick={() => void analyzeCurrentMealForm()}>
              {analyzingMeal ? <Loader2 className="animate-spin size-3.5" /> : <Sparkles className="size-3.5" />}
              {analyzingMeal ? tr('Analyzing…') : tr('Calculate % protein & vitamins')}
            </Btn>
          </div>
          {form.macros && (
            <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3">
              <NutritionPieChart macros={form.macros} kcal={Number(form.kcal || 0)} size="md" />
              <VitaminsBadges items={form.vitaminsMinerals} label="Estimated vitamins & minerals" />
              {form.balanceSummary && <p className="text-xs text-muted-foreground">{tr(form.balanceSummary)}</p>}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr('Hunger before eating')} htmlFor="meal-hunger">
              <select
                id="meal-hunger"
                value={form.hungerBefore}
                onChange={(e) => setForm((f) => ({ ...f, hungerBefore: e.target.value as 'mild' | 'moderate' | 'very_hungry' }))}
                className={inputClass}
              >
                <option value="mild">{tr('Mild hunger')}</option>
                <option value="moderate">{tr('Moderate hunger')}</option>
                <option value="very_hungry">{tr('Very hungry / skipped meal earlier')}</option>
              </select>
            </Field>
            <Field label={tr('How did you feel after eating?')} htmlFor="meal-feel">
              <select
                id="meal-feel"
                value={form.digestiveFeedback}
                onChange={(e) => setForm((f) => ({ ...f, digestiveFeedback: e.target.value as MealDigestiveFeedback }))}
                className={inputClass}
              >
                {DIGESTIVE_FEEDBACK_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {tr(opt.label)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="flex flex-col gap-1.5">
            <p className="text-xs font-medium text-foreground">{tr('Meal quality tags')}</p>
            <div className="flex flex-wrap gap-1.5">
              {MEAL_QUALITY_TAGS.map((tag) => (
                <Chip
                  key={tag}
                  active={form.qualityTags.includes(tag)}
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      qualityTags: f.qualityTags.includes(tag) ? f.qualityTags.filter((x) => x !== tag) : [...f.qualityTags, tag],
                    }))
                  }
                >
                  {tr(tag)}
                </Chip>
              ))}
            </div>
          </div>
          <Field label={tr('Personal nutrition note')} htmlFor="meal-note" optional={t('onb.optional')}>
            <input
              id="meal-note"
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              className={inputClass}
              placeholder={tr('e.g. Felt energized, low oil, extra salad')}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Btn variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Btn>
            <Btn type="submit">{t('common.save')}</Btn>
          </div>
        </form>
      </Modal>

      {/* Unified Modal: Collects/Updates All Nutrition Profile & Daily Check-in Answers, Saves & Generates AI Plan */}
      <Modal
        open={checkInOpen}
        onClose={() => setCheckInOpen(false)}
        title={t('diet.generatePlan')}
        description={tr('Enter or review your nutrition details and today’s preferences — Healix saves everything and builds your personalised meal plan.')}
        wide
      >
        <form onSubmit={executeGeneratePlan} className="flex flex-col gap-4">
          <div className="rounded-2xl border border-border bg-secondary/25 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  {tr('Nutrition & body profile')}
                </p>
                <p className="text-xs text-muted-foreground">
                  {`${tr(onbForm.food)} · ${tr(onbForm.preferredCuisine)} · ${tr(onbForm.budget)} · ${tr(onbForm.activityLevel)}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowProfileFieldsInPlanModal((v) => !v)}
                className="cursor-pointer text-xs font-medium text-primary hover:underline"
              >
                {showProfileFieldsInPlanModal ? tr('Hide profile details') : tr('Edit profile & goals')}
              </button>
            </div>

            {showProfileFieldsInPlanModal && (
              <div className="mt-3 flex flex-col gap-3 border-t border-border/60 pt-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label={tr('Age (years)')} htmlFor="diet-age" optional={t('onb.optional')}>
                    <input id="diet-age" inputMode="numeric" value={onbForm.age} onChange={(e) => setOnbForm((f) => ({ ...f, age: e.target.value }))} placeholder="e.g. 29" className={inputClass} />
                  </Field>
                  <Field label={tr('Height (cm)')} htmlFor="diet-h" optional={t('onb.optional')}>
                    <input id="diet-h" inputMode="decimal" value={onbForm.height} onChange={(e) => setOnbForm((f) => ({ ...f, height: e.target.value }))} placeholder="e.g. 166" className={inputClass} />
                  </Field>
                  <Field label={tr('Weight (kg)')} htmlFor="diet-w" optional={t('onb.optional')}>
                    <input id="diet-w" inputMode="decimal" value={onbForm.weight} onChange={(e) => setOnbForm((f) => ({ ...f, weight: e.target.value }))} placeholder="e.g. 64" className={inputClass} />
                  </Field>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label={tr('Dietary type')} htmlFor="diet-pref">
                    <select id="diet-pref" value={onbForm.food} onChange={(e) => setOnbForm((f) => ({ ...f, food: e.target.value }))} className={inputClass}>
                      {FOOD_PREFS.map((f) => (
                        <option key={f} value={f}>
                          {tr(f)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={tr('Preferred cuisine')} htmlFor="diet-cuisine">
                    <select id="diet-cuisine" value={onbForm.preferredCuisine} onChange={(e) => setOnbForm((f) => ({ ...f, preferredCuisine: e.target.value }))} className={inputClass}>
                      {CUISINES.map((c) => (
                        <option key={c} value={c}>
                          {tr(c)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={tr('Budget preference')} htmlFor="diet-budget">
                    <select id="diet-budget" value={onbForm.budget} onChange={(e) => setOnbForm((f) => ({ ...f, budget: e.target.value }))} className={inputClass}>
                      {BUDGETS.map((b) => (
                        <option key={b} value={b}>
                          {tr(b)}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={tr('Daily activity level')} htmlFor="diet-act">
                    <select id="diet-act" value={onbForm.activityLevel} onChange={(e) => setOnbForm((f) => ({ ...f, activityLevel: e.target.value }))} className={inputClass}>
                      {ACTIVITY_LEVELS.map((a) => (
                        <option key={a} value={a}>
                          {tr(a)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={tr('Daily routine & meal schedule')} htmlFor="diet-routine" optional={t('onb.optional')}>
                    <input
                      id="diet-routine"
                      value={onbForm.sleepRoutine}
                      onChange={(e) => setOnbForm((f) => ({ ...f, sleepRoutine: e.target.value }))}
                      placeholder={tr('e.g. Wake 6:30 AM · Desk work · Dinner 8 PM')}
                      className={inputClass}
                    />
                  </Field>
                </div>

                <div className="flex flex-col gap-1.5">
                  <p className="text-xs font-medium text-foreground">{tr('Nutrition & health goals')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {DIET_GOALS.map((g) => (
                      <Chip
                        key={g}
                        active={onbForm.goals.includes(g)}
                        onClick={() =>
                          setOnbForm((f) => ({
                            ...f,
                            goals: f.goals.includes(g) ? f.goals.filter((x) => x !== g) : [...f.goals, g],
                          }))
                        }
                      >
                        {tr(g)}
                      </Chip>
                    ))}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={tr('Food allergies or restrictions')} htmlFor="diet-allergy" optional={t('onb.optional')}>
                    <input
                      id="diet-allergy"
                      value={onbForm.dietaryRestrictions}
                      onChange={(e) => setOnbForm((f) => ({ ...f, dietaryRestrictions: e.target.value }))}
                      placeholder={tr('e.g. lactose-free, nut allergy, low-sodium')}
                      className={inputClass}
                    />
                  </Field>
                  <Field label={tr('Foods you dislike')} htmlFor="diet-dislike" optional={t('onb.optional')}>
                    <input
                      id="diet-dislike"
                      value={onbForm.dislikedFoods}
                      onChange={(e) => setOnbForm((f) => ({ ...f, dislikedFoods: e.target.value }))}
                      placeholder={tr('e.g. bitter gourd, mushrooms, Brinjal')}
                      className={inputClass}
                    />
                  </Field>
                </div>

                <Field label={tr('Health conditions relevant to nutrition')} htmlFor="diet-cond" optional={t('onb.optional')}>
                  <input
                    id="diet-cond"
                    value={onbForm.conditions}
                    onChange={(e) => setOnbForm((f) => ({ ...f, conditions: e.target.value }))}
                    placeholder={tr('e.g. mild acidity, iron deficiency, blood sugar awareness')}
                    className={inputClass}
                  />
                </Field>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium text-foreground">
              {tr('Any health concerns, symptoms or discomfort bothering you today?')}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {['Acidity / bloating', 'Low energy / fatigue', 'Poor sleep / stress', 'Sugar steady focus', 'Mild cold / recovery', 'None — feeling good'].map((c) => {
                const selected = dailyCtx.currentConcerns.toLowerCase().includes(c.toLowerCase())
                return (
                  <Chip
                    key={c}
                    active={selected}
                    onClick={() =>
                      setDailyCtx((prev) => ({
                        ...prev,
                        currentConcerns: c.startsWith('None')
                          ? 'None — feeling good'
                          : prev.currentConcerns && !prev.currentConcerns.startsWith('None')
                            ? prev.currentConcerns.includes(c)
                              ? prev.currentConcerns
                              : `${prev.currentConcerns}, ${c}`
                            : c,
                      }))
                    }
                  >
                    {tr(c)}
                  </Chip>
                )
              })}
            </div>
            <input
              id="chk-concerns"
              value={dailyCtx.currentConcerns}
              onChange={(e) => setDailyCtx((c) => ({ ...c, currentConcerns: e.target.value }))}
              placeholder={tr('Or type anything else: e.g. mild headache, constipation, post-fever weakness')}
              className={inputClass}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr('Sleep & energy status today')} htmlFor="chk-energy">
              <select
                id="chk-energy"
                value={dailyCtx.energyAndSleepToday}
                onChange={(e) => setDailyCtx((c) => ({ ...c, energyAndSleepToday: e.target.value }))}
                className={inputClass}
              >
                <option value="Balanced everyday energy">{tr('Balanced everyday energy')}</option>
                <option value="Well rested & energetic">{tr('Well rested & energetic')}</option>
                <option value="Tired / slept poorly">{tr('Tired / slept poorly')}</option>
                <option value="Busy / high stress day">{tr('Busy / high stress day')}</option>
                <option value="Active / workout recovery">{tr('Active / workout recovery')}</option>
              </select>
            </Field>
            <Field label={tr('Light or filling today?')} htmlFor="chk-portion">
              <select
                id="chk-portion"
                value={dailyCtx.portionStyle}
                onChange={(e) => setDailyCtx((c) => ({ ...c, portionStyle: e.target.value as 'light' | 'balanced' | 'filling' }))}
                className={inputClass}
              >
                <option value="light">{tr('Light & gentle on digestion')}</option>
                <option value="balanced">{tr('Balanced everyday portions')}</option>
                <option value="filling">{tr('Hearty & filling')}</option>
              </select>
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr('What would you like to eat today?')} htmlFor="chk-want" optional={t('onb.optional')}>
              <input
                id="chk-want"
                value={dailyCtx.wantToEat}
                onChange={(e) => setDailyCtx((c) => ({ ...c, wantToEat: e.target.value }))}
                placeholder={tr('e.g. warm khichdi, South Indian tiffin, high-protein home lunch')}
                className={inputClass}
              />
            </Field>
            <Field label={tr('Craving anything particular?')} htmlFor="chk-crave" optional={t('onb.optional')}>
              <input
                id="chk-crave"
                value={dailyCtx.cravings}
                onChange={(e) => setDailyCtx((c) => ({ ...c, cravings: e.target.value }))}
                placeholder={tr('e.g. spicy, tangy, crispy snack, warm soup')}
                className={inputClass}
              />
            </Field>
          </div>

          <Field label={tr('Ingredients available at home?')} htmlFor="chk-ing" optional={t('onb.optional')}>
            <input
              id="chk-ing"
              value={dailyCtx.availableIngredients}
              onChange={(e) => setDailyCtx((c) => ({ ...c, availableIngredients: e.target.value }))}
              placeholder={tr('e.g. moong dal, palak, curd, oats, paneer, eggs')}
              className={inputClass}
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr('Budget preference')}>
              <div className="flex flex-wrap gap-1.5">
                {(['Budget-friendly', 'Balanced', 'Premium'] as const).map((tier) => (
                  <Chip
                    key={tier}
                    active={dailyCtx.budgetTier === tier}
                    onClick={() => setDailyCtx((c) => ({ ...c, budgetTier: tier }))}
                  >
                    {tr(tier)}
                  </Chip>
                ))}
              </div>
            </Field>
            <Field label={tr('Indian regional cuisine')}>
              <select
                value={dailyCtx.regionalStyle}
                onChange={(e) => setDailyCtx((c) => ({ ...c, regionalStyle: e.target.value as typeof dailyCtx.regionalStyle }))}
                className={inputClass}
              >
                {(['Pan-Indian', 'North Indian', 'South Indian', 'West Indian', 'East Indian'] as const).map((reg) => (
                  <option key={reg} value={reg}>{tr(reg)}</option>
                ))}
              </select>
            </Field>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-border bg-secondary/25 px-4 py-3 text-sm">
            <input
              type="checkbox"
              checked={dailyCtx.varietyMode}
              onChange={(e) => setDailyCtx((c) => ({ ...c, varietyMode: e.target.checked }))}
              className="size-4 accent-[var(--primary)]"
            />
            <span>{tr('Give me something different today (avoid repeating recent dishes)')}</span>
          </label>

          {planError && (
            <p role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
              {planError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Btn variant="ghost" onClick={() => setCheckInOpen(false)}>
              {t('common.cancel')}
            </Btn>
            <Btn type="submit" disabled={generating}>
              {generating ? <Loader2 className="animate-spin" /> : <Sparkles />}
              {generating ? tr('Saving & generating personalised meals…') : tr('Save & generate AI plan')}
            </Btn>
          </div>
        </form>
      </Modal>
    </div>
  )
}
