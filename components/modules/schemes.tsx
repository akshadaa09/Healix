'use client'

import { Bookmark, CheckCircle2, ExternalLink, Phone, Play, Search, ShieldCheck, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Btn, Card, Chip, Modal, PageHeader, Tabs, inputClass } from '@/components/healix/ui'
import { ApiError, apiFetch } from '@/lib/api'
import { useApp } from '@/lib/store'
import { cn } from '@/lib/utils'

type SchemeItem = {
  id: string
  name: string
  short: string
  category: 'Insurance' | 'Medicines' | 'Maternal' | 'Digital' | 'Financial aid'
  benefit: string
  eligibility: string[]
  documents: string[]
  steps: string[]
  url: string
  helpline?: string
  stateScope?: string
  sourceLabel?: string
  lastVerified?: string
  reasons?: string[]
}

type TutorialVideo = {
  videoId: string
  title: string
  channelTitle: string
  thumbnail: string
}

const CATEGORIES = ['All', 'Insurance', 'Medicines', 'Maternal', 'Digital', 'Financial aid'] as const

export function Schemes() {
  const { t, tr, lang, data, toggleSavedScheme } = useApp()
  const [tab, setTab] = useState<'directory' | 'matcher' | 'saved'>('directory')
  const [schemes, setSchemes] = useState<SchemeItem[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<string>('All')
  const [activeScheme, setActiveScheme] = useState<SchemeItem | null>(null)
  const [aiExplanation, setAiExplanation] = useState<string>('')
  const [explaining, setExplaining] = useState(false)
  const [tutorials, setTutorials] = useState<TutorialVideo[]>([])
  const [loadingTutorials, setLoadingTutorials] = useState(false)
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null)

  // Questionnaire state
  const [answers, setAnswers] = useState({
    lowIncome: false,
    senior: false,
    pregnant: false,
    govEmployee: false,
  })
  const [matched, setMatched] = useState<SchemeItem[] | null>(null)
  const [matchDisclaimer, setMatchDisclaimer] = useState('')
  const [matching, setMatching] = useState(false)

  useEffect(() => {
    let active = true
    apiFetch<{ schemes: SchemeItem[] }>('/api/schemes')
      .then((res) => {
        if (active) setSchemes(res.schemes || [])
      })
      .catch(() => {
        if (active) toast.error('Could not load government schemes')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return schemes.filter((s) => {
      if (category !== 'All' && s.category !== category) return false
      if (q && !`${s.name} ${s.short} ${s.benefit} ${s.category}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [schemes, category, search])

  if (!data) return null
  const savedSlugs = data.savedSchemeSlugs || []
  const savedSchemes = schemes.filter((s) => savedSlugs.includes(s.id))

  async function runMatcher(e: React.FormEvent) {
    e.preventDefault()
    setMatching(true)
    try {
      const res = await apiFetch<{ matched: SchemeItem[]; disclaimer: string }>('/api/schemes/match', {
        method: 'POST',
        json: {
          ...answers,
          age: data?.profile.age ? Number(data.profile.age) : undefined,
        },
      })
      setMatched(res.matched || [])
      setMatchDisclaimer(res.disclaimer || '')
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not evaluate eligibility')
    } finally {
      setMatching(false)
    }
  }

  async function explainWithAi(scheme: SchemeItem) {
    setExplaining(true)
    setAiExplanation('')
    try {
      const res = await apiFetch<{ explanation: string }>(`/api/schemes/${scheme.id}/explain`, {
        method: 'POST',
        json: { answers, lang },
      })
      setAiExplanation(res.explanation)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'AI explanation unavailable')
    } finally {
      setExplaining(false)
    }
  }

  async function loadTutorials(scheme: SchemeItem, autoPlayFirst = false) {
    setLoadingTutorials(true)
    try {
      const res = await apiFetch<{ videos: TutorialVideo[] }>(`/api/schemes/${scheme.id}/tutorials`)
      const vids = res.videos || []
      setTutorials(vids)
      if (autoPlayFirst && vids.length > 0) {
        setPlayingVideoId(vids[0].videoId)
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not load tutorial videos')
    } finally {
      setLoadingTutorials(false)
    }
  }

  function renderSchemeCard(s: SchemeItem) {
    const isSaved = savedSlugs.includes(s.id)
    return (
      <Card key={s.id} className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            <span className="rounded-full bg-secondary px-3 py-1 text-xs font-medium text-primary">{tr(s.category)}</span>
            {s.stateScope && (
              <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                {tr(s.stateScope)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => toggleSavedScheme(s.id, isSaved)}
            className={cn(
              'flex size-8 cursor-pointer items-center justify-center rounded-full border transition',
              isSaved ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:border-primary/40',
            )}
            aria-label={isSaved ? `Remove ${s.name} from saved` : `Save ${s.name}`}
          >
            <Bookmark className="size-3.5" />
          </button>
        </div>
        <div>
          <h3 className="font-serif text-lg text-primary sm:text-2xl">{tr(s.name)}</h3>
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground sm:line-clamp-none sm:text-sm">{tr(s.short)}</p>
        </div>
        {s.reasons && s.reasons.length > 0 && (
          <ul className="flex flex-col gap-1 rounded-2xl bg-secondary/40 p-3 text-xs text-primary">
            {s.reasons.map((r) => (
              <li key={r} className="flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5 shrink-0" /> {tr(r)}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-auto flex items-center justify-between gap-2 pt-2 text-xs text-muted-foreground">
          <span>{tr('Verified')}: {s.lastVerified || '2026-01-15'}</span>
          <div className="flex flex-wrap gap-2">
            <Btn
              size="sm"
              variant="secondary"
              onClick={() => {
                setActiveScheme(s)
                setAiExplanation('')
                setTutorials([])
                setPlayingVideoId(null)
                void loadTutorials(s, false)
              }}
            >
              {t('common.details')}
            </Btn>
            <Btn
              size="sm"
              variant="outline"
              onClick={() => {
                setActiveScheme(s)
                setAiExplanation('')
                setTutorials([])
                setPlayingVideoId(null)
                void loadTutorials(s, true)
              }}
            >
              <Play className="size-3.5" /> {tr('Info Videos')}
            </Btn>
            <a
              href={s.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1 rounded-full border border-border px-3 text-xs font-medium text-foreground hover:border-primary/40"
            >
              {tr('Official')} <ExternalLink className="size-3" />
            </a>
          </div>
        </div>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-8">
      <PageHeader
        eyebrow={t('nav.schemes')}
        title={t('sch.title')}
        description={tr('Verified official Indian public health schemes with eligibility criteria, documents needed, and direct government links.')}
      />

      <Tabs
        tabs={[
          { id: 'directory', label: t('sch.tabDirectory') },
          { id: 'matcher', label: t('sch.tabMatcher') },
          { id: 'saved', label: `${t('sch.tabSaved')} (${savedSchemes.length})` },
        ]}
        value={tab}
        onChange={setTab}
        className="self-start"
      />

      {tab === 'directory' && (
        <div className="flex flex-col gap-6">
          <Card className="flex flex-col gap-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tr('Search scheme name, benefit, or category…')}
                className={cn(inputClass, 'pl-10')}
              />
            </div>
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
              {CATEGORIES.map((c) => (
                <Chip key={c} active={category === c} onClick={() => setCategory(c)}>
                  {c === 'All' ? t('common.all') : tr(c)}
                </Chip>
              ))}
            </div>
          </Card>

          {loading ? (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <Card key={i} className="h-56 animate-pulse bg-muted/40" />
              ))}
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{filtered.map(renderSchemeCard)}</div>
          )}
        </div>
      )}

      {tab === 'matcher' && (
        <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
          <Card className="flex flex-col gap-5 self-start">
            <div className="flex items-center gap-2 text-primary">
              <ShieldCheck className="size-5" />
              <h2 className="font-serif text-2xl">{t('sch.matcherTitle')}</h2>
            </div>
            <p className="text-sm text-muted-foreground">
              Answer a few simple questions to see which public healthcare schemes may apply to your household.
            </p>
            <form onSubmit={runMatcher} className="flex flex-col gap-3">
              {(
                [
                  ['lowIncome', 'Household holds BPL / Ration card or falls under low-income criteria'],
                  ['senior', 'Applicant or family member is aged 70 or older'],
                  ['pregnant', 'Currently pregnant or seeking maternal care'],
                  ['govEmployee', 'Central Government employee or pensioner'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-start gap-3 rounded-2xl border border-border p-3.5 text-sm hover:border-primary/40">
                  <input
                    type="checkbox"
                    checked={answers[key]}
                    onChange={(e) => setAnswers((a) => ({ ...a, [key]: e.target.checked }))}
                    className="mt-0.5 size-4 accent-[var(--primary)]"
                  />
                  <span>{label}</span>
                </label>
              ))}
              <Btn type="submit" disabled={matching} className="mt-2">
                {matching ? 'Checking…' : 'Check matching schemes'}
              </Btn>
            </form>
          </Card>

          <div className="flex flex-col gap-4">
            {matched === null ? (
              <Card className="py-12 text-center">
                <p className="font-serif text-2xl text-primary">Ready when you are</p>
                <p className="mt-1 text-sm text-muted-foreground">Select any options that apply and click Check matching schemes.</p>
              </Card>
            ) : (
              <>
                {matchDisclaimer && (
                  <p className="rounded-2xl border border-border bg-secondary/40 px-4 py-3 text-xs leading-relaxed text-foreground">
                    {matchDisclaimer}
                  </p>
                )}
                <div className="grid gap-4 sm:grid-cols-2">{matched.map(renderSchemeCard)}</div>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'saved' && (
        <div className="flex flex-col gap-4">
          {savedSchemes.length === 0 ? (
            <Card className="py-12 text-center">
              <p className="font-serif text-2xl text-primary">No saved schemes yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Bookmark schemes from the directory to keep their checklists handy.</p>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{savedSchemes.map(renderSchemeCard)}</div>
          )}
        </div>
      )}

      <Modal
        open={!!activeScheme}
        onClose={() => setActiveScheme(null)}
        title={activeScheme?.name || ''}
        description={activeScheme?.benefit}
        wide
      >
        {activeScheme && (
          <div className="flex flex-col gap-5 text-sm">
            <div>
              <h4 className="mb-2 font-semibold text-primary">Eligibility criteria</h4>
              <ul className="list-disc space-y-1 pl-5 text-foreground">
                {activeScheme.eligibility.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="mb-2 font-semibold text-primary">Required documents</h4>
              <ul className="list-disc space-y-1 pl-5 text-foreground">
                {activeScheme.documents.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="mb-2 font-semibold text-primary">How to apply</h4>
              <ol className="list-decimal space-y-1 pl-5 text-foreground">
                {activeScheme.steps.map((st) => (
                  <li key={st}>{st}</li>
                ))}
              </ol>
            </div>
            {activeScheme.helpline && (
              <div className="flex items-center gap-2 rounded-2xl bg-muted/60 px-4 py-2.5 text-xs">
                <Phone className="size-3.5 text-primary" />
                <span>
                  Official helpline: <strong>{activeScheme.helpline}</strong>
                </span>
              </div>
            )}
            <div className="rounded-2xl bg-secondary/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  Source: {activeScheme.sourceLabel || 'Official Portal'} · Last verified: {activeScheme.lastVerified || '2026-12-08'}
                </span>
                <div className="flex flex-wrap gap-2">
                  <Btn size="sm" variant="secondary" disabled={explaining} onClick={() => explainWithAi(activeScheme)}>
                    <Sparkles /> {explaining ? 'Explaining…' : 'Explain eligibility with AI'}
                  </Btn>
                  <Btn size="sm" variant="outline" disabled={loadingTutorials} onClick={() => void loadTutorials(activeScheme, true)}>
                    <Play /> {loadingTutorials ? 'Loading…' : tr('Informative videos')}
                  </Btn>
                </div>
              </div>
              {aiExplanation && <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-foreground">{aiExplanation}</p>}
              {tutorials.length === 0 && !loadingTutorials && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
                  <span>{tr('Need step-by-step video guidance for this scheme?')}</span>
                  <a
                    href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${activeScheme.name} scheme benefits how to apply`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-primary underline"
                  >
                    <Play className="size-3" /> {tr('Watch explainer videos on YouTube')}
                  </a>
                </div>
              )}
              {tutorials.length > 0 && (
                <div className="mt-3 flex flex-col gap-2 border-t border-border/60 pt-3">
                  {playingVideoId && (
                    <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
                      <iframe
                        src={`https://www.youtube.com/embed/${encodeURIComponent(playingVideoId)}?autoplay=1`}
                        title="Official scheme tutorial"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                        className="h-full w-full border-0"
                      />
                    </div>
                  )}
                  <div className="grid gap-2 sm:grid-cols-3">
                    {tutorials.map((v) => (
                      <button
                        key={v.videoId}
                        type="button"
                        onClick={() => setPlayingVideoId(v.videoId)}
                        className="flex cursor-pointer flex-col gap-1.5 rounded-xl border border-border bg-card p-2 text-left hover:border-primary/40"
                      >
                        <img src={v.thumbnail} alt={v.title} className="aspect-video w-full rounded-lg object-cover" />
                        <span className="line-clamp-2 text-xs font-medium text-foreground">{v.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <Btn variant="ghost" onClick={() => setActiveScheme(null)}>
                {t('common.close')}
              </Btn>
              <a
                href={activeScheme.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                Visit official portal <ExternalLink className="size-4" />
              </a>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
