'use client'

import { useSearchParams } from 'next/navigation'
import {
  Activity,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  FileCheck2,
  FilePlus2,
  Loader2,
  LogOut,
  Search,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react'
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { toast } from 'sonner'
import { PortalTopBar } from '@/components/portals/portal-shared'
import { Btn, Card, Chip, Eyebrow, Field, Modal, inputClass } from '@/components/healix/ui'
import { ApiError, apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'

type AdminTab = 'analytics' | 'verification' | 'doctors' | 'users' | 'content'
const ADMIN_TOKEN_KEY = 'healix:adminToken'

type AdminAccount = {
  id: string
  name: string
  email: string 
}

type VerificationApplicant = {
  id: string
  name: string
  specialty: string
  city: string
  hospital: string
  nmcRegNo: string
  submittedOn: string
  documentsCount: number
  status: 'Pending Review' | 'Verified' | 'Rejected'
}

type RegisteredDoctorRow = {
  id: string
  slug: string
  name: string
  specialty: string
  city: string
  nmcRegNo: string
  consultsThisMonth: number
  rating: number
  whatsappConnected: boolean
  status: 'Active' | 'Paused'
  verificationStatus: string
}

type PlatformUserRow = {
  id: string
  name: string
  email: string
  city: string
  role: 'Patient' | 'Doctor' | 'Admin'
  joinedOn: string
  lastActive: string
  status: 'Active' | 'Review' | 'Suspended'
}

type HealthContentItem = {
  id: string
  code: string
  title: string
  category: 'Preventive Guide' | 'Scheme Alert' | 'Medicine Safety' | 'Diet & Lifestyle'
  languages: number
  updatedAt: string
  author: string
  status: 'Published' | 'Draft'
  summary: string
}

type AdminStats = {
  totalPatients: number
  activeDoctors: number
  totalDoctors: number
  pendingVerifications: number
  publishedContent: number
  totalSchemes: number
  totalAppointments: number
}

function AdminPortalInner() {
  const params = useSearchParams()
  const initialTab = params.get('tab') as AdminTab | null

  const [adminToken, setAdminToken] = useState<string | null>(null)
  const [adminAccount, setAdminAccount] = useState<AdminAccount | null>(null)
  const [loadingSession, setLoadingSession] = useState(true)
  const [authBusy, setAuthBusy] = useState(false)

  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [authError, setAuthError] = useState('')

  const [tab, setTab] = useState<AdminTab>(
    initialTab && ['analytics', 'verification', 'doctors', 'users', 'content'].includes(initialTab)
      ? initialTab
      : 'analytics',
  )
  const [mounted, setMounted] = useState(false)

  const [stats, setStats] = useState<AdminStats>({
    totalPatients: 0,
    activeDoctors: 0,
    totalDoctors: 0,
    pendingVerifications: 0,
    publishedContent: 0,
    totalSchemes: 0,
    totalAppointments: 0,
  })
  const [monthlyAnalytics, setMonthlyAnalytics] = useState<Array<{ month: string; patients: number; doctors: number; consults: number }>>([])
  const [moduleAdoption, setModuleAdoption] = useState<Array<{ module: string; activeUsers: number }>>([])
  const [verifications, setVerifications] = useState<VerificationApplicant[]>([])
  const [doctors, setDoctors] = useState<RegisteredDoctorRow[]>([])
  const [users, setUsers] = useState<PlatformUserRow[]>([])
  const [content, setContent] = useState<HealthContentItem[]>([])

  const [verFilter, setVerFilter] = useState<'All' | VerificationApplicant['status']>('All')
  const [userQuery, setUserQuery] = useState('')
  const [userFilter, setUserFilter] = useState<'All' | PlatformUserRow['status']>('All')
  const [docQuery, setDocQuery] = useState('')

  const [previewArticle, setPreviewArticle] = useState<HealthContentItem | null>(null)
  const [addArticleOpen, setAddArticleOpen] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newCategory, setNewCategory] = useState<HealthContentItem['category']>('Preventive Guide')
  const [newSummary, setNewSummary] = useState('')
  const [savingContent, setSavingContent] = useState(false)

  const loadWorkspace = useCallback(async (token: string) => {
    const ws = await apiFetch<{
      admin: AdminAccount
      stats: AdminStats
      monthlyAnalytics: Array<{ month: string; patients: number; doctors: number; consults: number }>
      moduleAdoption: Array<{ module: string; activeUsers: number }>
      verifications: VerificationApplicant[]
      doctors: RegisteredDoctorRow[]
      users: PlatformUserRow[]
      content: HealthContentItem[]
    }>('/api/admin-portal/workspace', { authToken: token })
    setAdminAccount(ws.admin)
    setStats(ws.stats)
    setMonthlyAnalytics(ws.monthlyAnalytics || [])
    setModuleAdoption(ws.moduleAdoption || [])
    setVerifications(ws.verifications || [])
    setDoctors(ws.doctors || [])
    setUsers(ws.users || [])
    setContent(ws.content || [])
  }, [])

  useEffect(() => {
    setMounted(true)
    const saved = typeof window !== 'undefined' ? localStorage.getItem(ADMIN_TOKEN_KEY) : null
    if (!saved) {
      setLoadingSession(false)
      return
    }
    setAdminToken(saved)
    loadWorkspace(saved)
      .catch(() => {
        localStorage.removeItem(ADMIN_TOKEN_KEY)
        setAdminToken(null)
        setAdminAccount(null)
      })
      .finally(() => setLoadingSession(false))
  }, [loadWorkspace])

  async function handleAdminLogin(e: React.FormEvent) {
    e.preventDefault()
    setAuthError('')
    setAuthBusy(true)
    try {
      const res = await apiFetch<{ token: string; admin: AdminAccount }>('/api/admin-portal/auth/login', {
        method: 'POST',
        authToken: null,
        json: { email: loginEmail.trim(), password: loginPassword },
      })
      localStorage.setItem(ADMIN_TOKEN_KEY, res.token)
      setAdminToken(res.token)
      await loadWorkspace(res.token)
      toast.success('Signed into Admin Portal')
    } catch (err) {
      setAuthError(err instanceof ApiError ? err.message : 'Invalid administrator email or password.')
    } finally {
      setAuthBusy(false)
    }
  }

  function signOutAdmin() {
    apiFetch('/api/auth/logout', { method: 'POST', authToken: adminToken }).catch(() => {})
    localStorage.removeItem(ADMIN_TOKEN_KEY)
    setAdminToken(null)
    setAdminAccount(null)
    setLoginPassword('')
    toast('Signed out of Admin Portal')
  }

  const pendingVerCount = verifications.filter((v) => v.status === 'Pending Review').length

  const filteredVerifications = useMemo(
    () => (verFilter === 'All' ? verifications : verifications.filter((v) => v.status === verFilter)),
    [verifications, verFilter],
  )

  const filteredDoctors = useMemo(() => {
    const q = docQuery.trim().toLowerCase()
    if (!q) return doctors
    return doctors.filter(
      (d) => d.name.toLowerCase().includes(q) || d.specialty.toLowerCase().includes(q) || d.city.toLowerCase().includes(q),
    )
  }, [doctors, docQuery])

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase()
    return users.filter((u) => {
      const matchFilter = userFilter === 'All' || u.status === userFilter
      const matchQ =
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.city.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      return matchFilter && matchQ
    })
  }, [users, userQuery, userFilter])

  async function handleVerificationDecision(id: string, nextStatus: VerificationApplicant['status']) {
    if (!adminToken) return
    try {
      await apiFetch(`/api/admin-portal/verifications/${id}`, {
        method: 'PATCH',
        authToken: adminToken,
        json: { status: nextStatus },
      })
      await loadWorkspace(adminToken)
      toast.success(
        nextStatus === 'Verified'
          ? 'Doctor verified & activated in Find Care directory'
          : `Doctor verification status updated to "${nextStatus}"`,
      )
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Unable to update verification.')
    }
  }

  async function toggleDoctorStatus(id: string) {
    if (!adminToken) return
    try {
      await apiFetch(`/api/admin-portal/doctors/${id}/toggle`, {
        method: 'PATCH',
        authToken: adminToken,
      })
      await loadWorkspace(adminToken)
      toast.success('Updated doctor directory status')
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Unable to update doctor status.')
    }
  }

  async function setUserStatus(id: string, status: PlatformUserRow['status']) {
    if (!adminToken) return
    try {
      await apiFetch(`/api/admin-portal/users/${id}/status`, {
        method: 'PATCH',
        authToken: adminToken,
        json: { status },
      })
      setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, status } : u)))
      toast.success(`User status updated to "${status}"`)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Unable to update user status.')
    }
  }

  async function toggleContentPublish(id: string) {
    if (!adminToken) return
    try {
      const res = await apiFetch<{ status: 'Published' | 'Draft' }>(`/api/admin-portal/content/${id}/toggle`, {
        method: 'PATCH',
        authToken: adminToken,
      })
      setContent((prev) => prev.map((c) => (c.id === id ? { ...c, status: res.status } : c)))
      toast.success(`Content marked as ${res.status}`)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Unable to toggle publication.')
    }
  }

  async function deleteContent(id: string) {
    if (!adminToken) return
    try {
      await apiFetch(`/api/admin-portal/content/${id}`, {
        method: 'DELETE',
        authToken: adminToken,
      })
      setContent((prev) => prev.filter((c) => c.id !== id))
      toast.success('Deleted content item')
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Unable to delete item.')
    }
  }

  async function createContent(e: React.FormEvent) {
    e.preventDefault()
    if (!newTitle.trim() || !adminToken) return
    setSavingContent(true)
    try {
      const res = await apiFetch<{ item: HealthContentItem }>('/api/admin-portal/content', {
        method: 'POST',
        authToken: adminToken,
        json: {
          title: newTitle.trim(),
          category: newCategory,
          summary: newSummary.trim() || 'Reviewed healthcare guidance published across patient modules.',
          status: 'Published',
        },
      })
      setContent((prev) => [res.item, ...prev])
      setNewTitle('')
      setNewSummary('')
      setAddArticleOpen(false)
      toast.success('Published new healthcare content item')
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Unable to publish content.')
    } finally {
      setSavingContent(false)
    }
  }

  if (loadingSession) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <Loader2 className="size-7 animate-spin text-primary" />
      </div>
    )
  }

  if (!adminAccount) {
    return (
      <div className="min-h-dvh bg-background text-foreground">
        <PortalTopBar activePortal="admin" />
        <main className="mx-auto grid max-w-6xl gap-10 px-4 py-8 sm:px-5 sm:py-10 md:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:py-16">
          <div className="flex flex-col justify-center gap-6">
            <Eyebrow>Healix Admin Portal</Eyebrow>
            <h1 className="text-display text-3xl text-balance text-primary sm:text-5xl">
              Trusted oversight for <em className="text-accent-foreground/85 italic">healthcare operations.</em>
            </h1>
            <p className="max-w-lg text-sm leading-relaxed text-pretty text-muted-foreground sm:text-base">
              Verify clinician credentials, monitor live MongoDB analytics across patient modules, moderate user safety, and manage published healthcare guides.
            </p>

            <div className="grid gap-4 sm:grid-cols-2">
              <Card className="bg-secondary/35 p-4 md:p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">Clinician Verification</p>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  Approve practitioners registered via Doctor Portal directly into the Find Care directory.
                </p>
              </Card>
              <Card className="bg-card p-4 md:p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-accent-foreground">Analytics & CMS</p>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  Inspect live patient adoption counts and publish healthcare guides to MongoDB.
                </p>
              </Card>
            </div>
          </div>

          <Card className="self-center p-5 sm:p-6 md:p-8">
            <div className="mb-6 flex items-center gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
                <ShieldCheck className="size-5" />
              </span>
              <div>
                <h2 className="font-serif text-2xl text-primary">Admin Sign In</h2>
                <p className="text-xs text-muted-foreground">Authorized operations console access</p>
              </div>
            </div>

            {authError && (
              <p role="alert" className="mb-4 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
                {authError}
              </p>
            )}

            <form onSubmit={handleAdminLogin} className="flex flex-col gap-4">
              <Field label="Administrator Email" htmlFor="adm-email">
                <input
                  id="adm-email"
                  type="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="admin@healix.health"
                  required
                  className={inputClass}
                />
              </Field>

              <Field label="Password" htmlFor="adm-pass">
                <div className="relative">
                  <input
                    id="adm-pass"
                    type={showPass ? 'text' : 'password'}
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter administrator password"
                    required
                    className={cn(inputClass, 'pr-11')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
                  >
                    {showPass ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </Field>

              <Btn type="submit" size="lg" disabled={authBusy} className="mt-2 w-full">
                {authBusy && <Loader2 className="animate-spin" />}
                Sign In
              </Btn>
            </form>
          </Card>
        </main>
      </div>
    )
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof BarChart3; badge?: number }> = [
    { id: 'analytics', label: 'Overview Analytics', icon: BarChart3 },
    { id: 'verification', label: 'Doctor Verification', icon: FileCheck2, badge: pendingVerCount },
    { id: 'doctors', label: 'Registered Doctors', icon: Stethoscope },
    { id: 'users', label: 'User Management', icon: Users },
    { id: 'content', label: 'Healthcare Content', icon: BookOpen },
  ]

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <PortalTopBar
        activePortal="admin"
        rightSlot={
          <Btn size="sm" variant="outline" onClick={signOutAdmin}>
            <LogOut className="size-3.5" /> Sign Out
          </Btn>
        }
      />

      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-5 sm:px-5 sm:py-6 md:px-8 lg:grid-cols-[260px_1fr]">
        <aside className="flex flex-col gap-4 self-start">
          <Card className="p-4 md:p-5">
            <div className="flex items-center gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
                <ShieldCheck className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="truncate font-serif text-base text-primary">{adminAccount.name}</p>
                <p className="truncate text-xs text-muted-foreground">{adminAccount.email}</p>
              </div>
            </div>
          </Card>

          <nav
            aria-label="Admin workspace navigation"
            className="no-scrollbar flex flex-row gap-1 overflow-x-auto rounded-3xl border border-border bg-card p-2 lg:flex-col"
          >
            {navItems.map((item) => {
              const Icon = item.icon
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn(
                    'flex shrink-0 cursor-pointer items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-xs font-medium transition',
                    active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="size-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        active ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-accent/35 text-accent-foreground',
                      )}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </aside>

        <main className="flex min-w-0 flex-col gap-6">
          {tab === 'analytics' && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <Eyebrow>Platform Governance</Eyebrow>
                  <h1 className="mt-1 font-serif text-3xl text-primary md:text-4xl">Admin Overview Analytics</h1>
                </div>
                {pendingVerCount > 0 && (
                  <Btn variant="coral" size="sm" onClick={() => setTab('verification')}>
                    Review {pendingVerCount} Pending Doctors
                  </Btn>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  {
                    label: 'Total Patients',
                    value: String(stats.totalPatients),
                    sub: `${stats.totalAppointments} total appointments booked`,
                    tint: 'bg-secondary text-primary',
                    icon: Users,
                  },
                  {
                    label: 'Registered Doctors',
                    value: String(stats.totalDoctors),
                    sub: `${stats.activeDoctors} active in Find Care`,
                    tint: 'bg-primary text-primary-foreground',
                    icon: Stethoscope,
                  },
                  {
                    label: 'Pending Verifications',
                    value: String(stats.pendingVerifications),
                    sub: 'Clinician registrations in queue',
                    tint: 'bg-accent/35 text-accent-foreground',
                    icon: FileCheck2,
                  },
                  {
                    label: 'Published Content',
                    value: String(stats.publishedContent + stats.totalSchemes),
                    sub: `${stats.publishedContent} guides · ${stats.totalSchemes} schemes`,
                    tint: 'bg-muted text-primary',
                    icon: Activity,
                  },
                ].map((kpi) => {
                  const Icon = kpi.icon
                  return (
                    <Card key={kpi.label} className="p-5">
                      <span className={`flex size-10 items-center justify-center rounded-2xl ${kpi.tint}`}>
                        <Icon className="size-5" />
                      </span>
                      <p className="mt-4 font-serif text-3xl text-primary">{kpi.value}</p>
                      <p className="mt-1 text-xs font-medium text-foreground">{kpi.label}</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{kpi.sub}</p>
                    </Card>
                  )
                })}
              </div>

              <div className="grid gap-6 xl:grid-cols-2">
                <Card>
                  <div>
                    <h2 className="font-serif text-2xl text-primary">Monthly Platform Growth</h2>
                    <p className="text-xs text-muted-foreground">MongoDB Patients & Monthly Consultations</p>
                  </div>
                  <div className="mt-4 h-64 w-full">
                    {mounted && (
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={monthlyAnalytics}>
                          <defs>
                            <linearGradient id="healixForestArea" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#254c3b" stopOpacity={0.28} />
                              <stop offset="95%" stopColor="#254c3b" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e6e3dc" />
                          <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#5f6b64' }} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#5f6b64' }} />
                          <Tooltip />
                          <Area
                            type="monotone"
                            dataKey="patients"
                            name="Total Patients"
                            stroke="#254c3b"
                            strokeWidth={2.5}
                            fill="url(#healixForestArea)"
                          />
                          <Area
                            type="monotone"
                            dataKey="consults"
                            name="Consultations"
                            stroke="#d8a18a"
                            strokeWidth={2}
                            fill="#dce8df"
                            fillOpacity={0.45}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </Card>

                <Card>
                  <div>
                    <h2 className="font-serif text-2xl text-primary">HEALIX Module Records</h2>
                    <p className="text-xs text-muted-foreground">Live record volume across database collections</p>
                  </div>
                  <div className="mt-4 h-64 w-full">
                    {mounted && (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={moduleAdoption} layout="vertical" margin={{ left: 10 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e6e3dc" />
                          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#5f6b64' }} />
                          <YAxis type="category" dataKey="module" width={95} tick={{ fontSize: 11, fill: '#1f2a24' }} />
                          <Tooltip />
                          <Bar dataKey="activeUsers" name="Records" fill="#8fb39c" radius={[0, 8, 8, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </Card>
              </div>
            </>
          )}

          {tab === 'verification' && (
            <section className="flex flex-col gap-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <Eyebrow>Credential Audit</Eyebrow>
                  <h1 className="mt-1 font-serif text-3xl text-primary">Doctor Verification Queue</h1>
                  <p className="text-xs text-muted-foreground">
                    Approve doctors registered via Doctor Portal to publish them in Patient Find Care.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(['All', 'Pending Review', 'Verified', 'Rejected'] as const).map((st) => (
                    <Chip key={st} active={verFilter === st} onClick={() => setVerFilter(st)} className="h-8 px-3 text-xs">
                      {st}
                    </Chip>
                  ))}
                </div>
              </div>

              <div className="grid gap-4">
                {filteredVerifications.map((doc) => (
                  <Card key={doc.id} className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-medium text-primary">
                          {doc.nmcRegNo}
                        </span>
                        <h3 className="font-serif text-xl text-primary">{doc.name}</h3>
                        <span className="text-xs text-muted-foreground">· {doc.specialty}</span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {doc.hospital} · {doc.city} · Submitted {doc.submittedOn}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          'rounded-full px-3 py-1 text-xs font-medium',
                          doc.status === 'Verified'
                            ? 'bg-emerald-50 text-emerald-800'
                            : doc.status === 'Rejected'
                              ? 'bg-destructive/10 text-destructive'
                              : 'bg-secondary text-primary',
                        )}
                      >
                        {doc.status}
                      </span>
                      {doc.status !== 'Verified' && (
                        <Btn size="sm" onClick={() => void handleVerificationDecision(doc.id, 'Verified')}>
                          <CheckCircle2 className="size-3.5" /> Approve & Verify
                        </Btn>
                      )}
                      {doc.status === 'Pending Review' && (
                        <Btn size="sm" variant="coral" onClick={() => void handleVerificationDecision(doc.id, 'Rejected')}>
                          <XCircle className="size-3.5" /> Reject
                        </Btn>
                      )}
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          )}

          {tab === 'doctors' && (
            <section className="flex flex-col gap-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <Eyebrow>Directory</Eyebrow>
                  <h1 className="mt-1 font-serif text-3xl text-primary">Registered Doctors Directory</h1>
                  <p className="text-xs text-muted-foreground">Live doctor directory entries & active status controls.</p>
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    value={docQuery}
                    onChange={(e) => setDocQuery(e.target.value)}
                    placeholder="Search doctor, city, specialty..."
                    className={cn(inputClass, 'h-10 rounded-full pl-10 text-xs')}
                  />
                </div>
              </div>

              <Card className="overflow-hidden p-0 md:p-0">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] text-left text-xs">
                    <thead className="border-b border-border bg-muted/60 text-[11px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-5 py-3.5 font-semibold">Doctor</th>
                        <th className="px-5 py-3.5 font-semibold">Reg. ID</th>
                        <th className="px-5 py-3.5 font-semibold">Consults</th>
                        <th className="px-5 py-3.5 font-semibold">WhatsApp Clinic</th>
                        <th className="px-5 py-3.5 font-semibold">Status</th>
                        <th className="px-5 py-3.5 text-right font-semibold">Toggle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {filteredDoctors.map((d) => (
                        <tr key={d.id} className="hover:bg-muted/30">
                          <td className="px-5 py-3.5">
                            <p className="font-semibold text-foreground">{d.name}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {d.specialty} · {d.city}
                            </p>
                          </td>
                          <td className="px-5 py-3.5 font-mono text-[11px] text-primary">{d.nmcRegNo}</td>
                          <td className="px-5 py-3.5 font-medium">
                            {d.consultsThisMonth} ({d.rating}★)
                          </td>
                          <td className="px-5 py-3.5">
                            <span
                              className={cn(
                                'rounded-full px-2.5 py-0.5 text-[11px] font-medium',
                                d.whatsappConnected ? 'bg-secondary text-primary' : 'bg-muted text-muted-foreground',
                              )}
                            >
                              {d.whatsappConnected ? 'Connected' : 'Pending setup'}
                            </span>
                          </td>
                          <td className="px-5 py-3.5">
                            <span
                              className={cn(
                                'rounded-full px-2.5 py-0.5 text-[11px] font-medium',
                                d.status === 'Active' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800',
                              )}
                            >
                              {d.status}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <Btn size="sm" variant="outline" onClick={() => void toggleDoctorStatus(d.id)}>
                              {d.status === 'Active' ? 'Pause' : 'Activate'}
                            </Btn>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </section>
          )}

          {tab === 'users' && (
            <section className="flex flex-col gap-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <Eyebrow>Accounts</Eyebrow>
                  <h1 className="mt-1 font-serif text-3xl text-primary">User Management</h1>
                  <p className="text-xs text-muted-foreground">Manage registered patient, doctor, and admin accounts in MongoDB.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-full sm:w-52">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      value={userQuery}
                      onChange={(e) => setUserQuery(e.target.value)}
                      placeholder="Search users..."
                      className={cn(inputClass, 'h-9 w-full rounded-full pl-9 text-xs')}
                    />
                  </div>
                  {(['All', 'Active', 'Review', 'Suspended'] as const).map((f) => (
                    <Chip key={f} active={userFilter === f} onClick={() => setUserFilter(f)} className="h-8 px-3 text-xs">
                      {f}
                    </Chip>
                  ))}
                </div>
              </div>

              <Card className="overflow-hidden p-0 md:p-0">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] text-left text-xs">
                    <thead className="border-b border-border bg-muted/60 text-[11px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-5 py-3.5 font-semibold">User</th>
                        <th className="px-5 py-3.5 font-semibold">Role & City</th>
                        <th className="px-5 py-3.5 font-semibold">Last Active</th>
                        <th className="px-5 py-3.5 font-semibold">Status</th>
                        <th className="px-5 py-3.5 text-right font-semibold">Moderation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {filteredUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-muted/30">
                          <td className="px-5 py-3.5">
                            <p className="font-semibold text-foreground">{u.name}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {u.email} · Joined {u.joinedOn}
                            </p>
                          </td>
                          <td className="px-5 py-3.5">
                            <span className="font-medium text-primary">{u.role}</span>
                            <span className="block text-[11px] text-muted-foreground">{u.city}</span>
                          </td>
                          <td className="px-5 py-3.5 text-muted-foreground">{u.lastActive}</td>
                          <td className="px-5 py-3.5">
                            <span
                              className={cn(
                                'rounded-full px-2.5 py-0.5 text-[11px] font-medium',
                                u.status === 'Active'
                                  ? 'bg-secondary text-primary'
                                  : u.status === 'Review'
                                    ? 'bg-accent/35 text-accent-foreground'
                                    : 'bg-destructive/10 text-destructive',
                              )}
                            >
                              {u.status}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            {u.id === adminAccount.id ? (
                              <span className="text-[11px] text-muted-foreground">Current admin</span>
                            ) : u.status === 'Active' ? (
                              <Btn size="sm" variant="coral" onClick={() => void setUserStatus(u.id, 'Suspended')}>
                                Suspend
                              </Btn>
                            ) : (
                              <Btn size="sm" onClick={() => void setUserStatus(u.id, 'Active')}>
                                Activate
                              </Btn>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </section>
          )}

          {tab === 'content' && (
            <section className="flex flex-col gap-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <Eyebrow>Editorial CMS</Eyebrow>
                  <h1 className="mt-1 font-serif text-3xl text-primary">Healthcare Content Management</h1>
                  <p className="text-xs text-muted-foreground">
                    Create, publish, draft, and manage healthcare articles stored in MongoDB.
                  </p>
                </div>
                <Btn size="sm" onClick={() => setAddArticleOpen(true)}>
                  <FilePlus2 className="size-4" /> Add Content
                </Btn>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {content.map((item) => (
                  <Card key={item.id} className="flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full bg-secondary px-3 py-1 text-[11px] font-medium text-primary">
                          {item.category}
                        </span>
                        <span
                          className={cn(
                            'rounded-full px-2.5 py-0.5 text-[11px] font-medium',
                            item.status === 'Published' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800',
                          )}
                        >
                          {item.status}
                        </span>
                      </div>
                      <h3 className="mt-3 font-serif text-2xl text-primary">{item.title}</h3>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {item.author} · {item.languages} languages · Updated {item.updatedAt}
                      </p>
                      <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">{item.summary}</p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                      <button
                        type="button"
                        onClick={() => setPreviewArticle(item)}
                        className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline"
                      >
                        <Eye className="size-3.5" /> Preview
                      </button>
                      <div className="flex items-center gap-2">
                        <Btn size="sm" variant="outline" onClick={() => void toggleContentPublish(item.id)}>
                          {item.status === 'Published' ? 'Move to Draft' : 'Publish Live'}
                        </Btn>
                        <button
                          type="button"
                          onClick={() => void deleteContent(item.id)}
                          aria-label={`Delete ${item.title}`}
                          className="flex size-8 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-destructive"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          )}
        </main>
      </div>

      <Modal
        open={Boolean(previewArticle)}
        onClose={() => setPreviewArticle(null)}
        title={previewArticle?.title || 'Content Preview'}
        description={previewArticle ? `${previewArticle.category} · ${previewArticle.status}` : undefined}
      >
        {previewArticle && (
          <div className="flex flex-col gap-4">
            <p className="text-sm leading-relaxed text-muted-foreground">{previewArticle.summary}</p>
            <p className="rounded-2xl bg-secondary/35 p-3 text-xs text-primary">
              <ShieldAlert className="mr-1 inline size-3.5" />
              Localized across {previewArticle.languages} supported Indian languages in Healix.
            </p>
            <div className="flex justify-end">
              <Btn onClick={() => setPreviewArticle(null)}>Done</Btn>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={addArticleOpen}
        onClose={() => setAddArticleOpen(false)}
        title="Add Healthcare Guide"
        description="Publish a new health article or scheme update to MongoDB."
      >
        <form onSubmit={createContent} className="flex flex-col gap-4">
          <Field label="Title" htmlFor="cms-title">
            <input
              id="cms-title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              required
              placeholder="e.g. Monsoon Hydration & Dengue Checklist"
              className={inputClass}
            />
          </Field>

          <Field label="Category" htmlFor="cms-cat">
            <select
              id="cms-cat"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as HealthContentItem['category'])}
              className={inputClass}
            >
              <option value="Preventive Guide">Preventive Guide</option>
              <option value="Scheme Alert">Scheme Alert</option>
              <option value="Medicine Safety">Medicine Safety</option>
              <option value="Diet & Lifestyle">Diet & Lifestyle</option>
            </select>
          </Field>

          <Field label="Summary" htmlFor="cms-sum">
            <textarea
              id="cms-sum"
              rows={3}
              required
              value={newSummary}
              onChange={(e) => setNewSummary(e.target.value)}
              placeholder="Concise summary for patients & caregivers..."
              className="w-full rounded-xl border border-input bg-card p-3 text-sm outline-none focus:border-primary"
            />
          </Field>

          <div className="flex justify-end gap-2">
            <Btn variant="outline" onClick={() => setAddArticleOpen(false)}>
              Cancel
            </Btn>
            <Btn type="submit" disabled={savingContent}>
              {savingContent && <Loader2 className="animate-spin" />}
              Publish Item
            </Btn>
          </div>
        </form>
      </Modal>
    </div>
  )
}

export function AdminPortal() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-background" />}>
      <AdminPortalInner />
    </Suspense>
  )
}
