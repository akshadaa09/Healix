import crypto from 'crypto'
import bcrypt from 'bcryptjs'
import { Router } from 'express'
import { z } from 'zod'
import { requireAuth, requireRole, setAuthCookie, signAuthToken } from '../middleware/auth'
import { HttpError } from '../middleware/errorHandler'
import { authRateLimiter } from '../middleware/rateLimit'
import { Conversation } from '../models/Conversation'
import { Appointment, Doctor } from '../models/Doctor'
import { Medicine } from '../models/Medicine'
import { HealthContent } from '../models/PortalData'
import { HealthcareScheme } from '../models/Scheme'
import { SymptomAssessment } from '../models/SymptomAssessment'
import { User } from '../models/User'
import { UserProfile } from '../models/UserProfile'
import { DietPlan, WaterIntake } from '../models/WellnessLogs'

const router = Router()

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid administrator email.').toLowerCase(),
  password: z.string().min(1, 'Please enter your password.'),
})

router.post('/auth/login', authRateLimiter, async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body)
    const user = await User.findOne({ email: body.email }).select('+passwordHash')
    if (!user || !user.passwordHash) {
      throw new HttpError(401, 'Invalid administrator email or password.')
    }
    if (user.role !== 'admin') {
      throw new HttpError(403, 'Administrator privileges are required for this portal.')
    }
    if (user.status === 'suspended') {
      throw new HttpError(403, 'This administrator account is suspended.')
    }

    const valid = await bcrypt.compare(body.password, user.passwordHash)
    if (!valid) {
      throw new HttpError(401, 'Invalid administrator email or password.')
    }

    user.lastLoginAt = new Date()
    await user.save()

    const token = signAuthToken({ id: user._id.toString(), email: user.email, role: 'admin' }, true)
    setAuthCookie(res, token, true)

    res.json({
      token,
      admin: {
        id: user._id.toString(),
        name: user.name,
        email: user.email || '',
        role: user.role,
      },
    })
  } catch (err) {
    next(err)
  }
})

router.get('/workspace', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const [
      totalPatients,
      allDoctors,
      allUsers,
      allProfiles,
      allAppointments,
      contents,
      totalSchemes,
      medCount,
      dietCount,
      chatCount,
      symptomCount,
      waterCount,
    ] = await Promise.all([
      User.countDocuments({ role: 'user' }),
      Doctor.find({}).sort({ createdAt: -1 }).lean(),
      User.find({}).sort({ createdAt: -1 }).limit(100).lean(),
      UserProfile.find({}).select('userId location onboarded').lean(),
      Appointment.find({}).select('doctorSlug createdAt date').lean(),
      HealthContent.find({}).sort({ createdAt: -1 }).lean(),
      HealthcareScheme.countDocuments(),
      Medicine.countDocuments(),
      DietPlan.countDocuments(),
      Conversation.countDocuments(),
      SymptomAssessment.countDocuments(),
      WaterIntake.countDocuments(),
    ])

    const profileByUserId = new Map(allProfiles.map((p) => [p.userId.toString(), p]))
    const consultsByDoctorSlug = new Map<string, number>()
    for (const a of allAppointments) {
      consultsByDoctorSlug.set(a.doctorSlug, (consultsByDoctorSlug.get(a.doctorSlug) || 0) + 1)
    }

    const verifications = allDoctors.map((d) => ({
      id: d._id.toString(),
      name: d.name,
      specialty: d.specialty,
      city: d.city,
      hospital: d.hospital,
      nmcRegNo: d.regId || `NMC-${d.slug.toUpperCase()}`,
      qualifications: d.qualifications || '',
      experience: d.experience ?? 0,
      certificateName: d.certificateName || '',
      submittedOn: (d as { createdAt?: Date }).createdAt
        ? new Date((d as { createdAt?: Date }).createdAt!).toISOString().slice(0, 10)
        : '2026-12-15',
      documentsCount: [d.phone || d.hospital, d.certificateName, d.qualifications].filter(Boolean).length || 1,
      status:
        d.verificationStatus === 'pending'
          ? ('Pending Review' as const)
          : d.verificationStatus === 'rejected'
            ? ('Rejected' as const)
            : ('Verified' as const),
    }))

    // Order pending reviews first so operations team sees action items at the top
    verifications.sort((a, b) => (a.status === 'Pending Review' ? -1 : b.status === 'Pending Review' ? 1 : 0))

    const doctors = allDoctors.map((d) => ({
      id: d._id.toString(),
      slug: d.slug,
      name: d.name,
      specialty: d.specialty,
      city: d.city,
      nmcRegNo: d.regId || `NMC-${d.slug.toUpperCase()}`,
      consultsThisMonth: consultsByDoctorSlug.get(d.slug) || 0,
      rating: d.rating,
      whatsappConnected: Boolean(d.whatsapp),
      status: d.isActive ? ('Active' as const) : ('Paused' as const),
      verificationStatus: d.verificationStatus || 'verified',
    }))

    const users = allUsers.map((u) => {
      const prof = profileByUserId.get(u._id.toString())
      const roleLabel =
        u.role === 'admin' ? 'Admin' : u.role === 'doctor' ? 'Doctor' : 'Patient'
      const statusLabel =
        u.status === 'suspended' ? ('Suspended' as const) : u.status === 'review' ? ('Review' as const) : ('Active' as const)
      return {
        id: u._id.toString(),
        name: u.name,
        email: u.email || u.phoneNumber || 'Phone user',
        city: prof?.location || 'India',
        role: roleLabel as 'Patient' | 'Doctor' | 'Admin',
        joinedOn: u.createdAt ? new Date(u.createdAt).toISOString().slice(0, 10) : 'Recent',
        lastActive: u.lastLoginAt ? new Date(u.lastLoginAt).toISOString().slice(0, 10) : 'New',
        status: statusLabel,
      }
    })

    // Aggregate 6-month platform growth from real Users & Appointments
    const now = new Date()
    const monthlyAnalytics: Array<{ month: string; patients: number; doctors: number; consults: number }> = []
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
      const ym = d.toISOString().slice(0, 7)
      const label = d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })
      const monthUsers = allUsers.filter((u) => u.createdAt && new Date(u.createdAt).toISOString().slice(0, 7) <= ym && u.role === 'user').length
      const monthDocs = allDoctors.filter((doc) => doc.isActive).length
      const monthConsults = allAppointments.filter((a) => (a.date || '').slice(0, 7) === ym).length
      monthlyAnalytics.push({
        month: label,
        patients: monthUsers,
        doctors: monthDocs,
        consults: monthConsults,
      })
    }

    const moduleAdoption = [
      { module: 'Medicines', activeUsers: medCount },
      { module: 'AI Diet', activeUsers: dietCount },
      { module: 'AI Chat', activeUsers: chatCount },
      { module: 'Symptoms', activeUsers: symptomCount },
      { module: 'Hydration', activeUsers: waterCount },
      { module: 'Consults', activeUsers: allAppointments.length },
    ]

    res.json({
      admin: {
        id: req.user!.id,
        name: req.user!.name,
        email: req.user!.email,
      },
      stats: {
        totalPatients,
        activeDoctors: doctors.filter((d) => d.status === 'Active').length,
        totalDoctors: doctors.length,
        pendingVerifications: verifications.filter((v) => v.status === 'Pending Review').length,
        publishedContent: contents.filter((c) => c.status === 'Published').length,
        totalSchemes,
        totalAppointments: allAppointments.length,
      },
      monthlyAnalytics,
      moduleAdoption,
      verifications,
      doctors,
      users,
      content: contents.map((c) => ({
        id: c._id.toString(),
        code: c.code,
        title: c.title,
        category: c.category,
        languages: c.languages,
        updatedAt: new Date(c.updatedAt).toISOString().slice(0, 10),
        author: c.author,
        status: c.status,
        summary: c.summary,
      })),
    })
  } catch (err) {
    next(err)
  }
})

router.patch('/verifications/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(['Verified', 'Rejected', 'Pending Review', 'verified', 'rejected', 'pending']),
      })
      .parse(req.body)

    const normalized =
      body.status === 'Verified' || body.status === 'verified'
        ? 'verified'
        : body.status === 'Rejected' || body.status === 'rejected'
          ? 'rejected'
          : 'pending'

    const doc = await Doctor.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          verificationStatus: normalized,
          isActive: normalized === 'verified',
          affiliationVerified: normalized === 'verified',
        },
      },
      { returnDocument: 'after' },
    ).lean()

    if (!doc) throw new HttpError(404, 'Doctor verification record not found.')

    res.json({
      ok: true,
      id: doc._id.toString(),
      verificationStatus: normalized,
      isActive: Boolean(doc.isActive),
    })
  } catch (err) {
    next(err)
  }
})

router.patch('/doctors/:id/toggle', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const doc = await Doctor.findById(req.params.id)
    if (!doc) throw new HttpError(404, 'Doctor record not found.')
    doc.isActive = !doc.isActive
    await doc.save()
    res.json({
      ok: true,
      id: doc._id.toString(),
      status: doc.isActive ? 'Active' : 'Paused',
    })
  } catch (err) {
    next(err)
  }
})

router.patch('/users/:id/status', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(['Active', 'Review', 'Suspended', 'active', 'review', 'suspended']),
      })
      .parse(req.body)

    const targetId = String(req.params.id)
    if (targetId === req.user!.id && (body.status === 'Suspended' || body.status === 'suspended')) {
      throw new HttpError(400, 'You cannot suspend your own active administrator session.')
    }

    const normalized =
      body.status === 'Suspended' || body.status === 'suspended'
        ? 'suspended'
        : body.status === 'Review' || body.status === 'review'
          ? 'review'
          : 'active'

    const user = await User.findByIdAndUpdate(
      targetId,
      { $set: { status: normalized } },
      { returnDocument: 'after' },
    ).lean()

    if (!user) throw new HttpError(404, 'User not found.')

    res.json({
      ok: true,
      id: user._id.toString(),
      status: normalized === 'suspended' ? 'Suspended' : normalized === 'review' ? 'Review' : 'Active',
    })
  } catch (err) {
    next(err)
  }
})

router.post('/content', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const body = z
      .object({
        title: z.string().trim().min(3, 'Enter a content title.').max(200),
        category: z.enum(['Preventive Guide', 'Scheme Alert', 'Medicine Safety', 'Diet & Lifestyle']),
        summary: z.string().trim().min(5, 'Enter a concise summary.').max(2000),
        status: z.enum(['Published', 'Draft']).optional().default('Published'),
      })
      .parse(req.body)

    const code = `CNT-${crypto.randomInt(200, 9999)}`
    const created = await HealthContent.create({
      code,
      title: body.title,
      category: body.category,
      summary: body.summary,
      status: body.status,
      languages: 23,
      author: req.user!.name || 'HEALIX Editorial Desk',
      createdBy: req.user!.id,
    })

    res.status(201).json({
      item: {
        id: created._id.toString(),
        code: created.code,
        title: created.title,
        category: created.category,
        languages: created.languages,
        updatedAt: created.updatedAt.toISOString().slice(0, 10),
        author: created.author,
        status: created.status,
        summary: created.summary,
      },
    })
  } catch (err) {
    next(err)
  }
})

router.patch('/content/:id/toggle', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const item = await HealthContent.findById(req.params.id)
    if (!item) throw new HttpError(404, 'Content item not found.')
    item.status = item.status === 'Published' ? 'Draft' : 'Published'
    await item.save()
    res.json({
      ok: true,
      id: item._id.toString(),
      status: item.status,
    })
  } catch (err) {
    next(err)
  }
})

router.delete('/content/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const deleted = await HealthContent.findByIdAndDelete(req.params.id).lean()
    if (!deleted) throw new HttpError(404, 'Content item not found.')
    res.json({ ok: true, id: req.params.id })
  } catch (err) {
    next(err)
  }
})

export default router
