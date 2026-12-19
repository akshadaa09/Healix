'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ArrowLeft, Award, Bookmark, Brain, CheckCircle2, Dumbbell, Flame, Footprints, HeartPulse, Loader2, MessageSquare, Play, Search, Sparkles, Trash2, Trophy, Wind } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { BreathingWidget } from '@/components/healix/breathing-widget'
import { Btn, Card, Chip, CollapsibleCard, Modal, PageHeader, Tabs, inputClass } from '@/components/healix/ui'
import { ApiError, apiFetch } from '@/lib/api'
import { BADGES, totalPoints, unlockedBadges } from '@/lib/health'
import { useApp } from '@/lib/store'
import { cn } from '@/lib/utils'

const CATEGORIES = ['Yoga', 'Stretching', 'Walking', 'Workouts', 'Meditation', 'Relaxation'] as const
type Category = (typeof CATEGORIES)[number]

type VideoItem = {
  videoId: string
  title: string
  channelTitle: string
  thumbnail: string
  publishedAt?: string
  description?: string
  category?: string
}

type BreathingLog = {
  id: string
  date: string
  pattern: string
  durationSeconds: number
  completedAt: string
}

type WellnessFlowStep = {
  order: number
  kind: 'exercise' | 'meditation' | 'follow_up_exercise' | 'recovery'
  title: string
  durationMin: number
  instructions: string
  transitionNote: string
  searchQuery: string
  videoCategory: Category
}

type WellnessFlowPlan = {
  id: string
  title: string
  goalFocus: string
  totalMinutes: number
  dietAlignmentNote: string
  safetyNote: string
  stepMention: string
  steps: WellnessFlowStep[]
}

export function WellnessLibrary() {
  const params = useSearchParams()
  const fromSymptoms = params.get('fromSymptoms') === '1'
  const ctxRegion = (params.get('region') || '').trim()
  const ctxSymptom = (params.get('symptom') || '').trim()
  const ctxQuery = (params.get('q') || '').trim()
  const ctxCategory = params.get('category') as Category | null

  const { t, tr, lang, data } = useApp()
  const [tab, setTab] = useState<'library' | 'favorites' | 'breathing'>('library')
  const [category, setCategory] = useState<Category>(
    ctxCategory && CATEGORIES.includes(ctxCategory) ? ctxCategory : 'Yoga',
  )
  const [search, setSearch] = useState(ctxQuery)
  const [contextDismissed, setContextDismissed] = useState(false)
  const [videos, setVideos] = useState<VideoItem[]>([])
  const [favorites, setFavorites] = useState<VideoItem[]>([])
  const [sessions, setSessions] = useState<BreathingLog[]>([])
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [playing, setPlaying] = useState<VideoItem | null>(null)
  const [cachedFlag, setCachedFlag] = useState(false)
  const initialQueryRef = useRef(ctxQuery)
  const videoSectionRef = useRef<HTMLDivElement | null>(null)

  // AI-First Sequenced Yoga, Exercise & Meditation Planner state
  const [flowPlan, setFlowPlan] = useState<WellnessFlowPlan | null>(null)
  const [completedSteps, setCompletedSteps] = useState<number[]>([])
  const [achievementPopup, setAchievementPopup] = useState<{
    title: string
    subtitle: string
    points: number
    badge?: string
  } | null>(null)
  const [flowFocus, setFlowFocus] = useState(
    ctxSymptom ? `Gentle support for ${ctxSymptom}` : 'Aligned with my AI Diet Plan & daily needs',
  )
  const [flowMinutes, setFlowMinutes] = useState(25)
  const [generatingFlow, setGeneratingFlow] = useState(false)

  // AI Coach Q&A state
  const [coachQuestion, setCoachQuestion] = useState('')
  const [coachAnswer, setCoachAnswer] = useState('')
  const [askingCoach, setAskingCoach] = useState(false)

  const loadVideos = useCallback(async (cat: Category, q = '') => {
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await apiFetch<{ videos: VideoItem[]; cached: boolean }>(
        `/api/wellness/videos?category=${encodeURIComponent(cat)}&q=${encodeURIComponent(q)}`,
      )
      setVideos(res.videos || [])
      setCachedFlag(Boolean(res.cached))
    } catch (err) {
      setVideos([])
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to load wellness videos.')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadUserWellness = useCallback(async () => {
    try {
      const [favRes, breathRes, planRes] = await Promise.all([
        apiFetch<{ favorites: VideoItem[] }>('/api/wellness/favorites'),
        apiFetch<{ sessions: BreathingLog[] }>('/api/wellness/breathing'),
        apiFetch<{ plan: WellnessFlowPlan | null }>('/api/wellness/plan'),
      ])
      setFavorites(favRes.favorites || [])
      setSessions(breathRes.sessions || [])
      if (planRes.plan) setFlowPlan(planRes.plan)
    } catch {
      // ignore if unauthenticated
    }
  }, [])

  useEffect(() => {
    if (!data) return
    const q = initialQueryRef.current
    initialQueryRef.current = ''
    loadVideos(category, q)
    loadUserWellness()
  }, [data, category, loadVideos, loadUserWellness])

  if (!data) return null

  const isFav = (videoId: string) => favorites.some((f) => f.videoId === videoId)

  async function generateFlow(e?: React.FormEvent) {
    if (e) e.preventDefault()
    setGeneratingFlow(true)
    try {
      const res = await apiFetch<{ plan: WellnessFlowPlan }>('/api/wellness/plan/generate', {
        method: 'POST',
        json: {
          goalFocus: flowFocus,
          totalMinutes: flowMinutes,
          lang,
        },
      })
      setFlowPlan(res.plan)
      setCompletedSteps([])
      toast.success(tr('Personalised Yoga, Meditation & Exercise sequence created'))
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tr('Could not generate AI flow right now.'))
    } finally {
      setGeneratingFlow(false)
    }
  }

  async function askWellnessCoach(qText?: string) {
    const q = (qText ?? coachQuestion).trim()
    if (q.length < 3) return
    setCoachQuestion(q)
    setAskingCoach(true)
    try {
      const res = await apiFetch<{ answer: string }>('/api/wellness/ask', {
        method: 'POST',
        json: { question: q, lang },
      })
      setCoachAnswer(res.answer)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tr('Could not reach AI wellness coach right now.'))
    } finally {
      setAskingCoach(false)
    }
  }

  async function toggleFavorite(v: VideoItem) {
    if (isFav(v.videoId)) {
      await apiFetch(`/api/wellness/favorites/${encodeURIComponent(v.videoId)}`, { method: 'DELETE' })
      setFavorites((prev) => prev.filter((x) => x.videoId !== v.videoId))
      toast('Removed from favourites')
    } else {
      await apiFetch('/api/wellness/favorites', {
        method: 'POST',
        json: {
          videoId: v.videoId,
          title: v.title,
          channelTitle: v.channelTitle,
          thumbnail: v.thumbnail,
          category: v.category || category,
        },
      })
      setFavorites((prev) => [{ ...v, category }, ...prev])
      toast.success('Saved to favourites')
    }
  }

  function renderVideoCard(v: VideoItem) {
    const saved = isFav(v.videoId)
    return (
      <Card key={v.videoId} className="flex flex-col overflow-hidden p-0 md:p-0">
        <button
          type="button"
          onClick={() => setPlaying(v)}
          className="group relative aspect-video w-full cursor-pointer overflow-hidden bg-secondary text-left"
          aria-label={`Play ${v.title}`}
        >
          <img src={v.thumbnail} alt={v.title} className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
          <span className="absolute inset-0 flex items-center justify-center bg-foreground/20 opacity-0 transition group-hover:opacity-100">
            <span className="flex size-12 items-center justify-center rounded-full bg-card text-primary shadow-lg">
              <Play className="ml-0.5 size-5" />
            </span>
          </span>
        </button>
        <div className="flex flex-1 flex-col gap-2 p-4">
          <h3 className="line-clamp-2 text-sm font-medium leading-snug text-foreground">{v.title}</h3>
          <p className="text-xs text-muted-foreground">{v.channelTitle}</p>
          <div className="mt-auto flex items-center justify-between pt-2">
            <Btn size="sm" variant="secondary" onClick={() => setPlaying(v)}>
              <Play /> Watch
            </Btn>
            <button
              type="button"
              onClick={() => toggleFavorite(v)}
              className={cn(
                'flex size-8 cursor-pointer items-center justify-center rounded-full border transition',
                saved ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:border-primary/40',
              )}
              aria-label={saved ? 'Remove from favourites' : 'Save to favourites'}
            >
              {saved ? <Trash2 className="size-3.5" /> : <Bookmark className="size-3.5" />}
            </button>
          </div>
        </div>
      </Card>
    )
  }

  function kindLabel(kind: WellnessFlowStep['kind']): string {
    if (kind === 'meditation') return tr('Guided Meditation')
    if (kind === 'follow_up_exercise') return tr('Post-Meditation Exercise')
    if (kind === 'recovery') return tr('Cool-Down & Recovery')
    return tr('Exercise / Yoga Warm-Up')
  }

  function toggleFlowStep(step: WellnessFlowStep) {
    setCompletedSteps((prev) => {
      if (prev.includes(step.order)) return prev.filter((x) => x !== step.order)
      const next = [...prev, step.order]
      const total = flowPlan?.steps.length ?? 0
      if (total > 0 && next.length === total) {
        setAchievementPopup({
          title: tr('Full Wellness Sequence Completed!'),
          subtitle: tr('You finished every step of your AI-guided yoga, meditation & exercise flow.'),
          points: total * 15,
          badge: tr('Mind-Body Finisher'),
        })
      } else {
        setAchievementPopup({
          title: `${tr('Step')} ${step.order} ${tr('Completed!')}`,
          subtitle: `${tr(step.title)} (${step.durationMin} min)`,
          points: 15,
        })
      }
      return next
    })
  }

  const points = totalPoints(data)
  const badges = unlockedBadges(data)

  return (
    <div className="flex flex-col gap-4 sm:gap-8">
      <PageHeader
        eyebrow={t('nav.wellness')}
        title={t('well.title')}
        description={tr('AI-sequenced yoga, 5-minute meditation & follow-up exercise matched to your diet and health profile — plus guided videos and breathing studio.')}
      />

      <Card className="border-primary/20 bg-gradient-to-br from-card via-secondary/35 to-accent/35 p-3.5 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-sm sm:size-12">
              <Trophy className="size-5 sm:size-6" />
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary sm:text-[11px]">
                {tr('Wellness Milestones')}
              </p>
              <h2 className="font-serif text-lg text-foreground sm:text-2xl">
                {points} {tr('pts')} · {badges.length}/{BADGES.length} {tr('badges')}
              </h2>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-card px-2.5 py-1 text-[11px] font-medium text-primary shadow-xs sm:px-3 sm:py-1.5 sm:text-xs">
              <Flame className="size-3.5 text-chart-2" />
              {sessions.length} {tr('breathing')}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-card px-2.5 py-1 text-[11px] font-medium text-primary shadow-xs sm:px-3 sm:py-1.5 sm:text-xs">
              <Award className="size-3.5 text-primary" />
              {favorites.length} {tr('saved')}
            </span>
          </div>
        </div>
        {badges.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border/50 pt-2.5 sm:gap-2 sm:pt-3">
            {badges.map((bId) => {
              const badgeObj = BADGES.find((b) => b.id === bId)
              return (
                <span
                  key={bId}
                  className="inline-flex max-w-full items-center gap-1 rounded-full border border-primary/20 bg-card px-2.5 py-0.5 text-[11px] font-medium text-primary sm:px-3 sm:py-1 sm:text-xs"
                >
                  <Sparkles className="size-3 shrink-0" /> {tr(badgeObj?.title || bId)}
                </span>
              )
            })}
          </div>
        )}
      </Card>

      {!contextDismissed && (fromSymptoms || ctxRegion || ctxSymptom) && (
        <Card className="flex flex-wrap items-center justify-between gap-4 border-primary/25 bg-secondary/40">
          <div className="flex items-start gap-3">
            <HeartPulse className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="text-sm">
              <p className="font-medium text-primary">
                {tr('Gentle movement suggested from your Symptom Check')}
                {ctxRegion ? ` · ${tr(ctxRegion)}` : ''}
                {ctxSymptom ? ` (${tr(ctxSymptom)})` : ''}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {tr('Move gently within comfortable limits. Stop immediately and consult a clinician if symptoms worsen.')}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/symptoms"
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground hover:border-primary/40"
            >
              <ArrowLeft className="size-3.5" /> {tr('Back to Symptom Check')}
            </Link>
            <Btn
              size="sm"
              variant="ghost"
              onClick={() => {
                setContextDismissed(true)
                setSearch('')
                setCategory('Yoga')
                void loadVideos('Yoga', '')
              }}
            >
              {tr('Clear context')}
            </Btn>
          </div>
        </Card>
      )}

      <Tabs
        tabs={[
          { id: 'library', label: tr('AI Flow & Video Library') },
          { id: 'breathing', label: tr('Breathing studio') },
          { id: 'favorites', label: `${tr('Favourites')} (${favorites.length})` },
        ]}
        value={tab}
        onChange={setTab}
        className="self-start"
      />

      {tab === 'library' && (
        <div className="flex flex-col gap-6">
          {/* AI-First Personalized Exercise -> Meditation -> Follow-Up Exercise Planner */}
          <Card className="flex flex-col gap-4 border-primary/25 bg-secondary/35">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
                  <Sparkles className="size-3.5" /> {tr('Step-by-step AI Yoga, Meditation & Exercise Plan')}
                </p>
                <h2 className="mt-1 font-serif text-2xl text-primary">
                  {tr('Personalized flow aligned with your diet & needs')}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {tr('Gemini analyzes your AI Diet Plan, profile, sleep, and symptoms to sequence exercise → 5-minute meditation → targeted follow-up exercise.')}
                </p>
              </div>
            </div>

            <form onSubmit={generateFlow} className="grid gap-3 md:grid-cols-[1fr_auto_auto]">
              <select
                aria-label={tr('Select wellness focus')}
                value={flowFocus}
                onChange={(e) => setFlowFocus(e.target.value)}
                className={inputClass}
              >
                <option value="Aligned with my AI Diet Plan & daily needs">{tr('Aligned with my AI Diet Plan & daily needs')}</option>
                <option value="Morning energy, posture & digestive yoga">{tr('Morning energy, posture & digestive yoga')}</option>
                <option value="Back, neck & joint gentle mobility">{tr('Back, neck & joint gentle mobility')}</option>
                <option value="Evening stress release & deep sleep relaxation">{tr('Evening stress release & deep sleep relaxation')}</option>
                {ctxSymptom && <option value={`Gentle support for ${ctxSymptom}`}>{`${tr('Gentle support for')} ${tr(ctxSymptom)}`}</option>}
              </select>
              <select
                aria-label={tr('Session duration')}
                value={flowMinutes}
                onChange={(e) => setFlowMinutes(Number(e.target.value))}
                className={inputClass}
              >
                <option value={15}>{tr('15 min flow')}</option>
                <option value={25}>{tr('25 min flow')}</option>
                <option value={40}>{tr('40 min flow')}</option>
              </select>
              <Btn type="submit" disabled={generatingFlow}>
                {generatingFlow ? <Loader2 className="animate-spin size-4" /> : <Sparkles className="size-4" />}
                {generatingFlow ? tr('Designing flow…') : flowPlan ? tr('Regenerate AI flow') : tr('Generate AI flow')}
              </Btn>
            </form>

            {flowPlan ? (
              <div className="flex flex-col gap-4 border-t border-border/60 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-serif text-xl text-primary">{tr(flowPlan.title)}</h3>
                  <span className="rounded-full bg-card px-3 py-1 text-xs font-medium text-primary">
                    {flowPlan.totalMinutes} min · {tr(flowPlan.goalFocus)}
                  </span>
                </div>

                {flowPlan.dietAlignmentNote && (
                  <p className="rounded-2xl bg-card px-4 py-3 text-xs leading-relaxed text-foreground">
                    <span className="font-semibold text-primary">{tr('Diet & nutrition alignment')}:</span>{' '}
                    {tr(flowPlan.dietAlignmentNote)}
                  </p>
                )}

                {flowPlan.stepMention && (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Footprints className="size-4 shrink-0 text-primary" />
                    <span>{tr(flowPlan.stepMention)}</span>
                  </p>
                )}

                <div className="no-scrollbar -mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-1 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0">
                  {flowPlan.steps.map((st) => {
                    const isMed = st.kind === 'meditation' || st.kind === 'recovery'
                    return (
                      <div key={st.order} className="flex w-[84vw] max-w-sm shrink-0 snap-start flex-col gap-2.5 rounded-2xl border border-border bg-card p-4 md:w-auto md:max-w-none">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                            {isMed ? <Brain className="size-3.5" /> : <Dumbbell className="size-3.5" />}
                            {tr('Step')} {st.order} · {kindLabel(st.kind)}
                          </span>
                          <span className="text-xs font-semibold text-primary">{st.durationMin} min</span>
                        </div>
                        <h4 className="font-serif text-lg text-foreground">{tr(st.title)}</h4>
                        <p className="text-xs leading-relaxed text-muted-foreground">{tr(st.instructions)}</p>
                        {st.transitionNote && (
                          <p className="rounded-xl bg-secondary/40 px-3 py-2 text-[11px] text-primary">
                            <span className="font-semibold">{tr('Next step transition')}:</span> {tr(st.transitionNote)}
                          </p>
                        )}
                        <div className="mt-auto flex flex-wrap gap-2 pt-1">
                          <Btn
                            size="sm"
                            variant={completedSteps.includes(st.order) ? 'secondary' : 'primary'}
                            onClick={() => toggleFlowStep(st)}
                          >
                            <CheckCircle2 className="size-3.5" />
                            {completedSteps.includes(st.order) ? tr('Completed') : tr('Mark complete')}
                          </Btn>
                          <Btn
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setCategory(st.videoCategory)
                              setSearch(st.searchQuery)
                              void loadVideos(st.videoCategory, st.searchQuery)
                              videoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                            }}
                          >
                            <Play className="size-3.5" /> {tr('Watch matching videos')}
                          </Btn>
                          {isMed && (
                            <Btn size="sm" variant="secondary" onClick={() => setTab('breathing')}>
                              <Wind className="size-3.5" /> {tr('Open breathing timer')}
                            </Btn>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>

                {flowPlan.safetyNote && (
                  <p className="text-[11px] text-muted-foreground">{tr(flowPlan.safetyNote)}</p>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                {tr('Click Generate AI flow above to get a sequenced routine starting with targeted movement, a 5-minute guided meditation, and a follow-up exercise matched to your diet.')}
              </p>
            )}
          </Card>

          {/* AI Wellness & Exercise Q&A Coach */}
          <CollapsibleCard
            title={tr('Ask AI Yoga & Exercise Coach')}
            subtitle={tr('Ask about poses, meditation timing, or gentle routines')}
            icon={<MessageSquare className="size-4 shrink-0 text-primary" />}
            mobileCollapsed
          >
            <div className="flex flex-wrap gap-1.5">
              {[
                'What exercise fits after my current diet plan?',
                'Should I meditate before or after stretching?',
                'Gentle 10-min sequence if I slept poorly today?',
              ].map((q) => (
                <Chip
                  key={q}
                  className="h-auto min-h-9 w-full justify-start rounded-2xl py-2 text-left leading-snug whitespace-normal break-words sm:w-auto sm:rounded-full sm:px-4"
                  onClick={() => void askWellnessCoach(q)}
                >
                  {tr(q)}
                </Chip>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void askWellnessCoach()
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                value={coachQuestion}
                onChange={(e) => setCoachQuestion(e.target.value)}
                placeholder={tr('Ask anything about yoga, workouts, meditation order, or diet timing…')}
                className={cn(inputClass, 'w-full sm:min-w-[220px] sm:flex-1')}
              />
              <Btn type="submit" variant="secondary" disabled={askingCoach || coachQuestion.trim().length < 3}>
                {askingCoach ? <Loader2 className="animate-spin size-4" /> : <Sparkles className="size-4" />}
                {askingCoach ? tr('Thinking…') : tr('Ask AI')}
              </Btn>
            </form>
            {coachAnswer && (
              <div className="rounded-2xl border border-primary/20 bg-secondary/35 p-4 text-sm leading-relaxed whitespace-pre-line text-foreground">
                {coachAnswer}
              </div>
            )}
          </CollapsibleCard>

          {/* Curated Guided YouTube Video Library */}
          <div ref={videoSectionRef} className="flex flex-col gap-4">
            <Card className="flex flex-col gap-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  loadVideos(category, search)
                }}
                className="flex flex-wrap gap-2"
              >
                <div className="relative w-full sm:min-w-[220px] sm:flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={tr('Search yoga for back pain, 15 min walk, guided meditation…')}
                    className={cn(inputClass, 'pl-10')}
                  />
                </div>
                <Btn type="submit" disabled={loading}>
                  {t('common.search')}
                </Btn>
              </form>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                  {CATEGORIES.map((c) => (
                    <Chip key={c} active={category === c} onClick={() => setCategory(c)}>
                      {tr(c)}
                    </Chip>
                  ))}
                </div>
                {cachedFlag && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-[11px] text-primary">
                    <Sparkles className="size-3" /> {tr('Cached results')}
                  </span>
                )}
              </div>
            </Card>

            {errorMsg && (
              <Card className="border-destructive/30 bg-destructive/5 text-sm text-destructive" role="alert">
                {errorMsg}
              </Card>
            )}

            {loading ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map((i) => (
                  <Card key={i} className="h-64 animate-pulse bg-muted/40" />
                ))}
              </div>
            ) : videos.length === 0 && !errorMsg ? (
              <Card className="py-12 text-center text-sm text-muted-foreground">{tr('No videos found for this query.')}</Card>
            ) : (
              <div className="no-scrollbar -mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 lg:grid-cols-3">
                {videos.map((v) => (
                  <div key={v.videoId} className="w-[78vw] max-w-xs shrink-0 snap-start sm:w-auto sm:max-w-none">
                    {renderVideoCard(v)}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'breathing' && (
        <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
          <BreathingWidget onComplete={loadUserWellness} />
          <Card className="flex flex-col gap-4">
            <h3 className="font-serif text-2xl text-primary">{tr('Recent breathing sessions')}</h3>
            {sessions.length === 0 ? (
              <p className="py-6 text-sm text-muted-foreground">
                {tr('Complete at least 15 seconds of a guided session and tap Stop & save to record it here.')}
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-border text-sm">
                {sessions.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-3">
                    <div>
                      <p className="font-medium text-foreground">{tr(s.pattern)}</p>
                      <p className="text-xs text-muted-foreground">{new Date(s.completedAt).toLocaleString('en-IN')}</p>
                    </div>
                    <span className="rounded-full bg-secondary px-3 py-1 text-xs font-medium text-primary">
                      {s.durationSeconds}s
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === 'favorites' && (
        <div className="flex flex-col gap-4">
          {favorites.length === 0 ? (
            <Card className="py-12 text-center">
              <p className="font-serif text-2xl text-primary">{tr('No favourite videos yet')}</p>
              <p className="mt-1 text-sm text-muted-foreground">{tr('Bookmark any video in the library to keep it handy.')}</p>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{favorites.map(renderVideoCard)}</div>
          )}
        </div>
      )}

      <Modal open={!!playing} onClose={() => setPlaying(null)} title={playing?.title || ''} description={playing?.channelTitle} wide>
        {playing && (
          <div className="flex flex-col gap-4">
            <div className="aspect-video w-full overflow-hidden rounded-2xl bg-black">
              <iframe
                src={`https://www.youtube.com/embed/${encodeURIComponent(playing.videoId)}?autoplay=1`}
                title={playing.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full border-0"
              />
            </div>
            {playing.description && <p className="text-xs leading-relaxed text-muted-foreground">{playing.description}</p>}
          </div>
        )}
      </Modal>

      <Modal
        open={!!achievementPopup}
        onClose={() => setAchievementPopup(null)}
        title={achievementPopup?.title || ''}
      >
        {achievementPopup && (
          <div className="flex flex-col items-center gap-4 py-2 text-center">
            <div className="flex size-16 items-center justify-center rounded-full bg-secondary text-primary shadow-sm">
              <Trophy className="size-8" />
            </div>
            <p className="text-sm text-muted-foreground">{achievementPopup.subtitle}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground">
                +{achievementPopup.points} {tr('Wellness Points')}
              </span>
              {achievementPopup.badge && (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-primary">
                  <Sparkles className="size-3.5" /> {achievementPopup.badge}
                </span>
              )}
            </div>
            <Btn onClick={() => setAchievementPopup(null)} className="mt-2">
              {tr('Keep going')}
            </Btn>
          </div>
        )}
      </Modal>
    </div>
  )
}
