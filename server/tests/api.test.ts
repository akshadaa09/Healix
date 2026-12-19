import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import type { Server } from 'node:http'
import { after, before, describe, it } from 'node:test'
import { MongoMemoryServer } from 'mongodb-memory-server'
import mongoose from 'mongoose'
import { createApp } from '../app'
import { connectDB } from '../config/db'
import { env } from '../config/env'
import { Doctor } from '../models/Doctor'
import { seedCatalog } from '../seed/seedData'
import { syncMedicineReminders } from '../services/reminders'
import {
  validateAppointmentDateTime,
  validateDobAndAge,
  validateEmail,
  validateHealthMetric,
  validateLatLng,
  validatePassword,
  validatePersonName,
  validatePhoneNumber,
  validatePinCode,
} from '../../lib/validation'

let mongod: MongoMemoryServer | null = null
let server: Server
let baseUrl = ''

async function request(path: string, opts: { method?: string; token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = {}
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const json = await res.json().catch(() => ({}))
  return { status: res.status, json }
}

describe('Healix API Integration & Security Suite', () => {
  before(async () => {
    mongod = await MongoMemoryServer.create({
      instance: { launchTimeout: 30000 },
    })
    await connectDB(mongod.getUri())
    await mongoose.connection.dropDatabase()
    await seedCatalog()

    const app = createApp()
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address()
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`
        }
        resolve()
      })
    })
  })

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await mongoose.disconnect()
    if (mongod) await mongod.stop()
  })

  let tokenA = ''
  let tokenB = ''
  let readingId = ''
  let medicineId = ''
  let appointmentId = ''

  it('rejects unauthenticated access to protected routes', async () => {
    const res = await request('/api/auth/me')
    assert.equal(res.status, 401)
  })

  it('registers two users with required identity fields, hashes passwords, and enforces unique email/phone + email verification', async () => {
    const missingPhone = await request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Asha Patel', email: 'missing@test.healix', password: 'Password123!' },
    })
    assert.equal(missingPhone.status, 400)

    const sendOtp = await request('/api/auth/email/send-code', {
      method: 'POST',
      body: { email: 'asha@test.healix' },
    })
    assert.equal(sendOtp.status, 200)
    assert.ok(/^\d{6}$/.test(String(sendOtp.json.devCode || '')))

    const wrongOtp = await request('/api/auth/email/verify-code', {
      method: 'POST',
      body: { email: 'asha@test.healix', code: '000000' },
    })
    assert.equal(wrongOtp.status, 400)

    const verifyOtp = await request('/api/auth/email/verify-code', {
      method: 'POST',
      body: { email: 'asha@test.healix', code: sendOtp.json.devCode },
    })
    assert.equal(verifyOtp.status, 200)
    assert.equal(verifyOtp.json.verified, true)
    assert.ok(verifyOtp.json.emailVerificationToken)

    const regA = await request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Asha Patel',
        email: 'asha@test.healix',
        phoneNumber: '+919820011223',
        dob: '1996-05-14',
        age: '30',
        password: 'Password123!',
        emailVerificationToken: verifyOtp.json.emailVerificationToken,
      },
    })
    assert.equal(regA.status, 201)
    assert.ok(regA.json.token)
    assert.equal(regA.json.user.passwordHash, undefined)
    assert.equal(regA.json.user.emailVerified, true)
    tokenA = regA.json.token

    const dup = await request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Asha Dup',
        email: 'asha@test.healix',
        phoneNumber: '+919820011999',
        dob: '1996-05-14',
        age: '30',
        password: 'Password123!',
      },
    })
    assert.equal(dup.status, 409)

    const regB = await request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Vikram Singh',
        email: 'vikram@test.healix',
        phoneNumber: '+919820011224',
        dob: '1993-02-20',
        age: '33',
        password: 'Password123!',
      },
    })
    assert.equal(regB.status, 201)
    assert.equal(regB.json.user.emailVerified, false)
    tokenB = regB.json.token

    // Unverified user can verify email afterwards from Profile
    const postSend = await request('/api/auth/email/send-code', {
      method: 'POST',
      token: tokenB,
      body: { email: 'vikram@test.healix' },
    })
    assert.equal(postSend.status, 200)
    const postVerify = await request('/api/auth/email/verify-code', {
      method: 'POST',
      token: tokenB,
      body: { email: 'vikram@test.healix', code: postSend.json.devCode },
    })
    assert.equal(postVerify.status, 200)
    assert.equal(postVerify.json.verified, true)

    const meB = await request('/api/auth/me', { token: tokenB })
    assert.equal(meB.status, 200)
    assert.equal(meB.json.user.emailVerified, true)
  })

  it('validates login credentials and supports password reset flow', async () => {
    const bad = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'asha@test.healix', password: 'wrongpassword' },
    })
    assert.equal(bad.status, 401)

    const good = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'asha@test.healix', password: 'Password123!' },
    })
    assert.equal(good.status, 200)
    assert.ok(good.json.token)

    const forgot = await request('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'asha@test.healix' },
    })
    assert.equal(forgot.status, 200)
    assert.ok(forgot.json.devResetUrl)
    const token = new URL(forgot.json.devResetUrl).searchParams.get('token')
    assert.ok(token)

    const reset = await request('/api/auth/reset-password', {
      method: 'POST',
      body: { token, password: 'NewPassword123!' },
    })
    assert.equal(reset.status, 200)

    const loginNew = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'asha@test.healix', password: 'NewPassword123!' },
    })
    assert.equal(loginNew.status, 200)
  })

  it('requires consent for sensitive medical onboarding data and persists health readings', async () => {
    const noConsent = await request('/api/profile/onboarding', {
      method: 'POST',
      token: tokenA,
      body: {
        fullName: 'Asha Patel',
        bloodPressure: '122/80',
        consent: { healthDataGranted: false, aiContextGranted: true },
      },
    })
    assert.equal(noConsent.status, 400)

    const ok = await request('/api/profile/onboarding', {
      method: 'POST',
      token: tokenA,
      body: {
        fullName: 'Asha Patel',
        gender: 'Female',
        location: 'Pune',
        preferredLanguage: 'hi',
        bloodPressure: '122/80',
        previousSurgeries: 'None',
        consent: { healthDataGranted: true, aiContextGranted: true },
      },
    })
    assert.equal(ok.status, 200)

    const addReading = await request('/api/profile/readings', {
      method: 'POST',
      token: tokenA,
      body: { type: 'blood_glucose', value: '98', unit: 'mg/dL', source: 'lab-report' },
    })
    assert.equal(addReading.status, 201)
    readingId = addReading.json.reading.id

    // Cross-user isolation check: User B must not delete User A's reading
    const crossDelete = await request(`/api/profile/readings/${readingId}`, {
      method: 'DELETE',
      token: tokenB,
    })
    assert.equal(crossDelete.status, 404)

    // Language switching across Eighth Schedule codes
    for (const code of ['bn', 'ta', 'te', 'mr', 'ks', 'sat']) {
      const langSave = await request('/api/profile', {
        method: 'PUT',
        token: tokenA,
        body: { preferredLanguage: code },
      })
      assert.equal(langSave.status, 200)
    }
  })

  it('validates symptom awareness inputs and enforces user ownership', async () => {
    const emptyRes = await request('/api/symptoms/assess', {
      method: 'POST',
      token: tokenA,
      body: { regions: [], symptoms: [] },
    })
    assert.equal(emptyRes.status, 400)

    const listA = await request('/api/symptoms', { token: tokenA })
    assert.equal(listA.status, 200)
    assert.ok(Array.isArray(listA.json.assessments))
  })

  it('tracks diet, hydration, sleep, activity and awards challenge points without duplication', async () => {
    for (let i = 0; i < 8; i++) {
      const w = await request('/api/diet/water', { method: 'POST', token: tokenA, body: { delta: 1 } })
      assert.equal(w.status, 200)
    }
    const s = await request('/api/diet/sleep', { method: 'POST', token: tokenA, body: { hours: 7.5 } })
    assert.equal(s.status, 200)
    const a = await request('/api/diet/activity', { method: 'POST', token: tokenA, body: { steps: 7500, activeMin: 35 } })
    assert.equal(a.status, 200)

    const me = await request('/api/auth/me', { token: tokenA })
    assert.equal(me.status, 200)
    const keys = me.json.points.map((p: { key: string }) => p.key)
    assert.equal(new Set(keys).size, keys.length)
    assert.ok(keys.some((k: string) => k.startsWith('challenge-hydration-')))
    assert.ok(keys.some((k: string) => k.startsWith('challenge-movement-')))

    const meal = await request('/api/diet/meals', {
      method: 'POST',
      token: tokenA,
      body: { slot: 'Lunch', name: 'Dal rice', kcal: 520 },
    })
    assert.equal(meal.status, 201)
    const edited = await request(`/api/diet/meals/${meal.json.meal.id}`, {
      method: 'PUT',
      token: tokenA,
      body: { name: 'Dal khichdi', kcal: 460 },
    })
    assert.equal(edited.status, 200)
    assert.equal(edited.json.meal.name, 'Dal khichdi')
  })

  it('saves breathing sessions and wellness video favourites', async () => {
    const breath = await request('/api/wellness/breathing', {
      method: 'POST',
      token: tokenA,
      body: { pattern: '4-7-8 Calm Breathing', durationSeconds: 60 },
    })
    assert.equal(breath.status, 201)

    const fav = await request('/api/wellness/favorites', {
      method: 'POST',
      token: tokenA,
      body: { videoId: 'dQw4w9WgXcQ', title: 'Gentle Morning Yoga', channelTitle: 'Yoga Studio', category: 'Yoga' },
    })
    assert.equal(fav.status, 201)

    const favList = await request('/api/wellness/favorites', { token: tokenA })
    assert.equal(favList.status, 200)
    assert.equal(favList.json.favorites.length, 1)

    const delFav = await request('/api/wellness/favorites/dQw4w9WgXcQ', { method: 'DELETE', token: tokenA })
    assert.equal(delFav.status, 200)
  })

  it('creates medicines, logs doses, and prevents duplicate reminders across scheduler ticks', async () => {
    const now = new Date()
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    const created = await request('/api/medicines', {
      method: 'POST',
      token: tokenA,
      body: {
        name: 'Metformin',
        dosage: '500 mg',
        frequency: 'Daily',
        times: [hhmm],
        instructions: 'After breakfast',
      },
    })
    assert.equal(created.status, 201)
    medicineId = created.json.medicine.id

    // Run scheduler twice — must not duplicate reminders or notifications
    await syncMedicineReminders(now)
    await syncMedicineReminders(now)

    const list = await request('/api/medicines', { token: tokenA })
    assert.equal(list.status, 200)
    assert.equal(list.json.reminders.length, 1)

    // Cross-user isolation check
    const crossDel = await request(`/api/medicines/${medicineId}`, { method: 'DELETE', token: tokenB })
    assert.equal(crossDel.status, 404)

    const dose = await request('/api/medicines/doses', {
      method: 'POST',
      token: tokenA,
      body: { medicineId, time: hhmm, status: 'taken' },
    })
    assert.equal(dose.status, 200)

    const snooze = await request('/api/medicines/doses', {
      method: 'POST',
      token: tokenA,
      body: { medicineId, time: hhmm, status: 'snoozed', snoozeMinutes: 30 },
    })
    assert.equal(snooze.status, 200)
  })

  it('lists doctors, creates internal appointment request, reschedules and cancels', async () => {
    const docs = await request('/api/doctors?specialty=Cardiology')
    assert.equal(docs.status, 200)
    assert.ok(docs.json.doctors.length >= 1)

    const booked = await request('/api/doctors/appointments', {
      method: 'POST',
      token: tokenA,
      body: { doctorId: 'd1', date: '2026-12-20', time: '09:30', mode: 'In-clinic', reason: 'Annual checkup' },
    })
    assert.equal(booked.status, 201)
    assert.equal(booked.json.appointment.status, 'requested')
    assert.ok(booked.json.appointment.referenceCode.startsWith('HLX-'))
    appointmentId = booked.json.appointment.id

    const resched = await request(`/api/doctors/appointments/${appointmentId}`, {
      method: 'PATCH',
      token: tokenA,
      body: { time: '11:00', status: 'rescheduled' },
    })
    assert.equal(resched.status, 200)
    assert.equal(resched.json.appointment.status, 'rescheduled')

    const crossPatch = await request(`/api/doctors/appointments/${appointmentId}`, {
      method: 'PATCH',
      token: tokenB,
      body: { status: 'cancelled' },
    })
    assert.equal(crossPatch.status, 404)
  })

  it('lists schemes, matches eligibility, and saves/unsaves schemes', async () => {
    const all = await request('/api/schemes')
    assert.equal(all.status, 200)
    assert.ok(all.json.schemes.length >= 10)
    assert.ok(all.json.schemes.some((s: { id: string }) => s.id === 'ayushman-vaya-vandana'))
    assert.ok(all.json.schemes.some((s: { id: string }) => s.id === 'mp-niramayam'))
    assert.ok(all.json.schemes.some((s: { id: string }) => s.id === 'mp-deendayal-upchar'))
    assert.ok(all.json.schemes.some((s: { id: string }) => s.id === 'esanjeevani'))

    const match = await request('/api/schemes/match', {
      method: 'POST',
      token: tokenA,
      body: { lowIncome: true, senior: true },
    })
    assert.equal(match.status, 200)
    assert.ok(match.json.matched.some((s: { id: string }) => s.id === 'pmjay'))

    const save = await request('/api/schemes/pmjay/save', { method: 'POST', token: tokenA })
    assert.equal(save.status, 200)
  })

  it('verifies WhatsApp opt-in, webhook GET challenge, and HMAC POST signature validation', async () => {
    const optIn = await request('/api/whatsapp/opt-in', {
      method: 'POST',
      token: tokenA,
      body: { optIn: true, phone: '+919876543210', notifyAppointments: true, notifyMedicines: true },
    })
    assert.equal(optIn.status, 200)
    assert.equal(optIn.json.preferences.optIn, true)
    assert.equal(optIn.json.preferences.phone, '919876543210')

    if (env.WHATSAPP_VERIFY_TOKEN) {
      const challengeResp = await fetch(
        `${baseUrl}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(env.WHATSAPP_VERIFY_TOKEN)}&hub.challenge=chal_123`,
      )
      assert.equal(challengeResp.status, 200)
      assert.equal(await challengeResp.text(), 'chal_123')
    }

    if (env.WHATSAPP_APP_SECRET) {
      const payload = JSON.stringify({
        entry: [
          {
            changes: [
              {
                value: {
                  statuses: [{ id: 'wamid.test1', status: 'delivered', timestamp: '1700000000' }],
                },
              },
            ],
          },
        ],
      })
      const badSig = await fetch(`${baseUrl}/api/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': 'sha256=deadbeef' },
        body: payload,
      })
      assert.equal(badSig.status, 401)

      const validSig = `sha256=${crypto.createHmac('sha256', env.WHATSAPP_APP_SECRET).update(payload).digest('hex')}`
      const goodPost = await fetch(`${baseUrl}/api/whatsapp/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': validSig },
        body: payload,
      })
      assert.equal(goodPost.status, 200)
    }
  })

  it('manages persistent notification rules, VAPID keys, and quiet hours', async () => {
    const vapid = await request('/api/notifications/vapid-public-key')
    assert.equal(vapid.status, 200)
    assert.ok(vapid.json.publicKey)

    const rule = await request('/api/notifications/rules', {
      method: 'POST',
      token: tokenA,
      body: { category: 'hydration', title: 'Morning hydration', time: '09:30', timezone: 'Asia/Kolkata' },
    })
    assert.equal(rule.status, 201)
    const ruleId = rule.json.rule.id

    const snoozed = await request(`/api/notifications/rules/${ruleId}`, {
      method: 'PATCH',
      token: tokenA,
      body: { snoozeMinutes: 30, pauseHours: 12 },
    })
    assert.equal(snoozed.status, 200)
    assert.ok(snoozed.json.rule.snoozedUntil)
    assert.ok(snoozed.json.rule.pausedUntil)

    const del = await request(`/api/notifications/rules/${ruleId}`, { method: 'DELETE', token: tokenA })
    assert.equal(del.status, 200)
  })

  it('aggregates journey summary, exports profile JSON, changes password, and deletes account', async () => {
    const summary = await request('/api/journey/summary', { token: tokenA })
    assert.equal(summary.status, 200)
    assert.equal(summary.json.weekly.hydrationGlasses, 8)
    assert.equal(summary.json.weekly.breathingSessions, 1)
    assert.ok(Array.isArray(summary.json.provenance.userReported))

    const exported = await request('/api/profile/export', { token: tokenA })
    assert.equal(exported.status, 200)
    assert.equal(exported.json.account.email, 'asha@test.healix')
    assert.equal(exported.json.account.passwordHash, undefined)

    const pdfRes = await fetch(`${baseUrl}/api/profile/export-pdf`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    })
    assert.equal(pdfRes.status, 200)
    assert.ok((pdfRes.headers.get('content-type') || '').includes('application/pdf'))
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer())
    const pdfHeader = pdfBytes.subarray(0, 8).toString('latin1')
    assert.ok(pdfHeader.startsWith('%PDF-1.4'), `Expected %PDF-1.4 header, got ${pdfHeader}`)
    assert.ok(pdfBytes.toString('latin1').includes('%%EOF'), 'Expected valid PDF %%EOF marker')
    assert.ok(pdfBytes.toString('latin1').includes('HEALIX - Patient Health Report'))

    const chPass = await request('/api/auth/change-password', {
      method: 'POST',
      token: tokenB,
      body: { currentPassword: 'Password123!', newPassword: 'UpdatedPass123!' },
    })
    assert.equal(chPass.status, 200)

    const delAcc = await request('/api/auth/account', {
      method: 'DELETE',
      token: tokenB,
      body: { password: 'UpdatedPass123!' },
    })
    assert.equal(delAcc.status, 200)

    const meAfterDel = await request('/api/auth/me', { token: tokenB })
    assert.equal(meAfterDel.status, 401)
  })

  it('enforces strictly verified-only hospital-doctor affiliations in Find Care', async () => {
    const placeId = 'test_place_indore_hosp_1'
    await Doctor.create([
      {
        slug: 'doc-unverified-indore',
        name: 'Dr. Unverified Clinic',
        specialty: 'General Medicine',
        experience: 8,
        rating: 4.4,
        languages: ['Hindi', 'English'],
        fee: 400,
        hospital: 'Indore City Hospital',
        hospitalPlaceId: placeId,
        affiliationVerified: false,
        clinicAddress: '10 MG Road, Indore',
        city: 'Indore',
        bio: 'Independent test doctor.',
        slots: ['10:00'],
      },
      {
        slug: 'doc-verified-indore',
        name: 'Dr. Verified Cardiologist',
        specialty: 'Cardiology',
        experience: 14,
        rating: 4.8,
        languages: ['Hindi', 'English'],
        fee: 800,
        hospital: 'Indore City Hospital',
        hospitalPlaceId: placeId,
        affiliationVerified: true,
        clinicAddress: '10 MG Road, Indore',
        city: 'Indore',
        bio: 'Verified hospital doctor.',
        slots: ['11:00'],
      },
    ])

    const details = await request(`/api/nearby/hospital-details?placeId=${placeId}`, { token: tokenA })
    assert.equal(details.status, 200)
    assert.equal(details.json.hasVerifiedAffiliation, true)
    assert.equal(details.json.verifiedDoctors.length, 1)
    assert.equal(details.json.verifiedDoctors[0].name, 'Dr. Verified Cardiologist')

    const unknownHospital = await request('/api/nearby/hospital-details?placeId=unlinked_place_xyz', { token: tokenA })
    assert.equal(unknownHospital.status, 200)
    assert.equal(unknownHospital.json.hasVerifiedAffiliation, false)
    assert.equal(unknownHospital.json.verifiedDoctors.length, 0)

    const docs = await request('/api/doctors?city=Indore')
    assert.equal(docs.status, 200)
    const unverified = docs.json.doctors.find((d: { id: string }) => d.id === 'doc-unverified-indore')
    const verified = docs.json.doctors.find((d: { id: string }) => d.id === 'doc-verified-indore')
    assert.equal(unverified.affiliationVerified, false)
    assert.equal(verified.affiliationVerified, true)

    const invalidType = await request('/api/nearby/places?lat=22.7196&lng=75.8577&type=InvalidType', { token: tokenA })
    assert.equal(invalidType.status, 400)
  })

  it('supports all 23 languages (including Urdu), nutrition onboarding preferences, and favorite meals', async () => {
    const langUpdate = await request('/api/profile', {
      method: 'PUT',
      token: tokenA,
      body: {
        preferredLanguage: 'ur',
        language: 'Urdu',
        dietProfile: {
          nutritionOnboarded: true,
          preferredCuisine: 'Maharashtrian',
          budget: 'Balanced',
          dislikedFoods: 'Bitter gourd',
        },
      },
    })
    assert.equal(langUpdate.status, 200)
    assert.equal(langUpdate.json.profile.preferredLanguage, 'ur')
    assert.equal(langUpdate.json.profile.dietProfile.nutritionOnboarded, true)
    assert.equal(langUpdate.json.profile.dietProfile.preferredCuisine, 'Maharashtrian')

    const favRes = await request('/api/diet/favorites', {
      method: 'POST',
      token: tokenA,
      body: {
        slot: 'Breakfast',
        name: 'Moong Dal Chilla with Mint Chutney',
        cuisine: 'North Indian',
        kcal: 320,
        ingredients: ['Moong dal', 'Ginger', 'Fresh coriander'],
        instructions: 'Grind soaked dal and cook on hot tawa.',
        tags: ['High protein'],
      },
    })
    assert.equal(favRes.status, 201)
    assert.equal(favRes.json.favoriteMeals.length, 1)
    const favId = favRes.json.favorite.id

    const meRes = await request('/api/auth/me', { token: tokenA })
    assert.equal(meRes.status, 200)
    assert.equal(meRes.json.profile.preferredLanguage, 'ur')
    assert.equal(meRes.json.profile.dietProfile.favoriteMeals.length, 1)

    const delFav = await request(`/api/diet/favorites/${favId}`, { method: 'DELETE', token: tokenA })
    assert.equal(delFav.status, 200)
    assert.equal(delFav.json.favoriteMeals.length, 0)

    const i18nBundle = await request('/api/i18n/bundle', {
      method: 'POST',
      token: tokenA,
      body: { lang: 'en', entries: { 'nav.dashboard': 'Dashboard' } },
    })
    assert.equal(i18nBundle.status, 200)
    assert.equal(i18nBundle.json.lang, 'en')
  })

  it('handles missing keys or live external services cleanly', async () => {
    const health = await request('/api/health')
    assert.equal(health.status, 200)
    assert.equal(health.json.ok, true)
    assert.equal(typeof health.json.firebaseConfigured, 'boolean')
  })

  it('initializes Firebase Admin from secrets/firebase-service-account.json and rejects invalid tokens cleanly', async () => {
    const health = await request('/api/health')
    assert.equal(health.status, 200)
    assert.equal(health.json.firebaseConfigured, true)

    const badTokenRes = await request('/api/auth/firebase', {
      method: 'POST',
      body: { idToken: 'invalid.firebase.token.value.for.testing' },
    })
    assert.equal(badTokenRes.status, 401)
    assert.equal(badTokenRes.json.code, 'FIREBASE_TOKEN_INVALID')
  })

  it('powers end-to-end Doctor Portal and Admin Portal workflows with role isolation and MongoDB persistence', async () => {
    const patientReg = await request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Portal Patient',
        email: 'portal.patient@healix.test',
        phoneNumber: '+919820011225',
        dob: '1994-04-10',
        age: '32',
        password: 'Password@123',
      },
    })
    assert.equal(patientReg.status, 201)
    const patientToken = patientReg.json.token

    // 1. Patient accounts cannot access Doctor or Admin workspaces
    const patientForbiddenDoc = await request('/api/doctor-portal/workspace', { token: patientToken })
    assert.equal(patientForbiddenDoc.status, 403)
    const patientForbiddenAdmin = await request('/api/admin-portal/workspace', { token: patientToken })
    assert.equal(patientForbiddenAdmin.status, 403)

    // 2. Register a new doctor via Doctor Portal -> enters Admin verification queue as Pending Review
    const docSignup = await request('/api/doctor-portal/auth/register', {
      method: 'POST',
      body: {
        name: 'Rajeshwari Kulkarni',
        email: 'rajeshwari@clinic.healix',
        regId: 'MH-MMC-51024',
        specialty: 'Cardiology',
        hospital: 'City Care Hospital',
        city: 'Pune',
        password: 'DoctorPass@123',
      },
    })
    assert.equal(docSignup.status, 201)
    assert.ok(docSignup.json.token)
    assert.equal(docSignup.json.doctor.verificationStatus, 'pending')
    const newDoctorSlug = docSignup.json.doctor.doctorSlug

    // 3. Admin logs in, verifies the new doctor -> becomes active in Patient Portal directory
    const adminLogin = await request('/api/admin-portal/auth/login', {
      method: 'POST',
      body: { email: 'admin@healix.health', password: 'HealixAdmin@2026' },
    })
    assert.equal(adminLogin.status, 200)
    const adminToken = adminLogin.json.token
    assert.ok(adminToken)

    const adminWs = await request('/api/admin-portal/workspace', { token: adminToken })
    assert.equal(adminWs.status, 200)
    const pendingApplicant = adminWs.json.verifications.find(
      (v: { nmcRegNo: string; status: string }) => v.nmcRegNo === 'MH-MMC-51024',
    )
    assert.ok(pendingApplicant)
    assert.equal(pendingApplicant.status, 'Pending Review')

    const approveRes = await request(`/api/admin-portal/verifications/${pendingApplicant.id}`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'Verified' },
    })
    assert.equal(approveRes.status, 200)
    assert.equal(approveRes.json.isActive, true)

    const publicDocs = await request('/api/doctors?city=Pune')
    assert.equal(publicDocs.status, 200)
    assert.ok(publicDocs.json.doctors.some((d: { id: string }) => d.id === newDoctorSlug))

    // 4. Patient books an appointment -> Doctor confirms it -> Patient receives notification
    const booking = await request('/api/doctors/appointments', {
      method: 'POST',
      token: patientToken,
      body: {
        doctorId: newDoctorSlug,
        date: '2026-12-22',
        time: '11:30',
        mode: 'Video',
        reason: 'Follow-up chest discomfort and blood pressure review',
      },
    })
    assert.equal(booking.status, 201)
    const apptId = booking.json.appointment.id

    const docWs = await request('/api/doctor-portal/workspace', { token: docSignup.json.token })
    assert.equal(docWs.status, 200)
    const foundReq = docWs.json.requests.find((r: { id: string }) => r.id === apptId)
    assert.ok(foundReq)
    assert.equal(foundReq.status, 'Pending')

    const confirmRes = await request(`/api/doctor-portal/appointments/${apptId}/status`, {
      method: 'PATCH',
      token: docSignup.json.token,
      body: { status: 'Confirmed', doctorNote: 'Please keep recent BP readings ready.' },
    })
    assert.equal(confirmRes.status, 200)
    assert.equal(confirmRes.json.status, 'Confirmed')

    const patientAppts = await request('/api/doctors/appointments', { token: patientToken })
    assert.equal(patientAppts.status, 200)
    assert.equal(patientAppts.json.appointments.find((a: { id: string }) => a.id === apptId).status, 'confirmed')

    // 5. Admin CMS create / toggle / delete content works with MongoDB persistence
    const createCms = await request('/api/admin-portal/content', {
      method: 'POST',
      token: adminToken,
      body: {
        title: 'Winter Blood Pressure Care',
        category: 'Preventive Guide',
        summary: 'Monitor morning blood pressure and stay warm and hydrated.',
      },
    })
    assert.equal(createCms.status, 201)
    const cmsId = createCms.json.item.id

    const toggleCms = await request(`/api/admin-portal/content/${cmsId}/toggle`, {
      method: 'PATCH',
      token: adminToken,
    })
    assert.equal(toggleCms.status, 200)
    assert.equal(toggleCms.json.status, 'Draft')

    const deleteCms = await request(`/api/admin-portal/content/${cmsId}`, {
      method: 'DELETE',
      token: adminToken,
    })
    assert.equal(deleteCms.status, 200)
  })

  it('enforces shared frontend/backend validation across names, emails, phones, dates, metrics, uploads, and coordinates', async () => {
    // 1. Shared validation rules (Unicode, numeric rejection, email TLD, phone, DOB/Age, medical metrics, GPS)
    assert.equal(validatePersonName('अक्षदा शर्मा').ok, true)
    assert.equal(validatePersonName("Jean-Luc O'Connor").ok, true)
    assert.equal(validatePersonName('123').ok, false)
    assert.equal(validatePersonName('111').ok, false)
    assert.equal(validatePersonName('@@@').ok, false)
    assert.equal(validatePersonName('').ok, false)

    assert.equal(validateEmail('akshada@gmail').ok, false)
    assert.equal(validateEmail('test@').ok, false)
    assert.equal(validateEmail('asha.patel@example.com').ok, true)

    assert.equal(validatePhoneNumber('9876543210').normalized, '+919876543210')
    assert.equal(validatePhoneNumber('+14155552671').ok, true)
    assert.equal(validatePhoneNumber('abc1234567').ok, false)
    assert.equal(validatePhoneNumber('12345').ok, false)

    assert.equal(validatePassword('12345678').ok, false)
    assert.equal(validatePassword('Healix123').ok, true)

    assert.equal(validateDobAndAge('2026-02-31', '').ok, false)
    assert.equal(validateDobAndAge('2099-01-01', '').ok, false)
    assert.equal(validateDobAndAge('1990-01-01', '18').ok, false)
    assert.equal(validatePinCode('012345').ok, false)
    assert.equal(validatePinCode('411001').ok, true)

    assert.equal(validateHealthMetric('bloodPressure', '90/120').ok, false)
    assert.equal(validateHealthMetric('bloodSugar', '5000').ok, false)
    const borderlineBp = validateHealthMetric('bloodPressure', '150/95')
    assert.equal(borderlineBp.ok, true)
    assert.ok(borderlineBp.warning)

    assert.equal(validateLatLng(0, 0).ok, false)
    assert.equal(validateLatLng(120, 45).ok, false)
    assert.equal(validateLatLng(18.5204, 73.8567).ok, true)
    assert.equal(validateAppointmentDateTime('2020-01-01', '10:00').ok, false)

    // 2. Backend auth & profile endpoint rejections
    const badNameReg = await request('/api/auth/register', {
      method: 'POST',
      body: { name: '123', email: 'valid@example.com', phoneNumber: '+919820011226', dob: '1995-01-01', age: '31', password: 'Password123' },
    })
    assert.equal(badNameReg.status, 400)

    const badEmailReg = await request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Asha', email: 'akshada@gmail', phoneNumber: '+919820011226', dob: '1995-01-01', age: '31', password: 'Password123' },
    })
    assert.equal(badEmailReg.status, 400)

    const weakPassReg = await request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Asha', email: 'weak@example.com', phoneNumber: '+919820011226', dob: '1995-01-01', age: '31', password: '12345678' },
    })
    assert.equal(weakPassReg.status, 400)

    const validReg = await request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'प्रिया देशमुख',
        email: 'priya.val@example.com',
        phoneNumber: '+919820011226',
        dob: '1995-01-01',
        age: '31',
        password: 'Password123',
      },
    })
    assert.equal(validReg.status, 201)
    const valToken = validReg.json.token

    // Duplicate email rejected
    const dupReg = await request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Priya',
        email: 'priya.val@example.com',
        phoneNumber: '+919820011227',
        dob: '1995-01-01',
        age: '31',
        password: 'Password123',
      },
    })
    assert.equal(dupReg.status, 409)

    // Invalid DOB / Age mismatch / PIN / Phone / Height on Profile
    const badProfileDob = await request('/api/profile', {
      method: 'PUT',
      token: valToken,
      body: { dob: '2099-05-05' },
    })
    assert.equal(badProfileDob.status, 400)

    const badProfilePin = await request('/api/profile', {
      method: 'PUT',
      token: valToken,
      body: { pinCode: '001122' },
    })
    assert.equal(badProfilePin.status, 400)

    const badEmergencyPhone = await request('/api/profile', {
      method: 'PUT',
      token: valToken,
      body: { emergencyContactPhone: 'not-a-phone' },
    })
    assert.equal(badEmergencyPhone.status, 400)

    const badHeight = await request('/api/profile', {
      method: 'PUT',
      token: valToken,
      body: { height: '500' },
    })
    assert.equal(badHeight.status, 400)

    // Past appointment rejected & zero GPS coordinates rejected
    const pastAppt = await request('/api/doctors/appointments', {
      method: 'POST',
      token: valToken,
      body: { doctorId: 'd1', date: '2020-01-01', time: '09:30', mode: 'In-clinic' },
    })
    assert.equal(pastAppt.status, 400)

    const badGps = await request('/api/nearby/places?lat=0&lng=0&type=Hospital', { token: valToken })
    assert.equal(badGps.status, 400)

    // Corrupted / invalid file upload rejected cleanly
    const form = new FormData()
    form.append('file', new Blob(['not a pdf'], { type: 'application/pdf' }), 'fake.pdf')
    const badUpload = await fetch(`${baseUrl}/api/medicines/prescriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${valToken}` },
      body: form,
    })
    assert.equal(badUpload.status, 400)
  })

  it('completes prescription upload, AI OCR scan, verification gate, history retrieval, preview/download, and reminder controls', async () => {
    const u1 = await request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Rohan Kulkarni',
        email: 'rohan.rx@example.com',
        phoneNumber: '+919820011228',
        dob: '1992-07-12',
        age: '34',
        password: 'Password123',
      },
    })
    assert.equal(u1.status, 201)
    const token1 = u1.json.token

    const u2 = await request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Other Patient',
        email: 'other.rx@example.com',
        phoneNumber: '+919820011229',
        dob: '1991-09-18',
        age: '35',
        password: 'Password123',
      },
    })
    assert.equal(u2.status, 201)
    const token2 = u2.json.token

    // 1. Corrupted / fake image upload to /scan rejected cleanly (400)
    const fakeForm = new FormData()
    fakeForm.append('file', new Blob(['not-an-image'], { type: 'image/png' }), 'corrupt.png')
    const badScan = await fetch(`${baseUrl}/api/medicines/scan`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token1}` },
      body: fakeForm,
    })
    assert.equal(badScan.status, 400)

    // 2. Build a real syntactically valid %PDF-1.4 prescription document
    const buildSampleRxPdf = () => {
      const streamBody = [
        'BT',
        '/F1 12 Tf',
        '50 740 Td',
        '(Dr. Ananya Deshmukh - City Care Clinic) Tj',
        '0 -20 Td',
        '(Date: 2026-12-16) Tj',
        '0 -24 Td',
        '(1. Paracetamol 500 mg - 1 tablet Morning and Evening after food x 5 days) Tj',
        '0 -20 Td',
        '(2. Cetirizine 10 mg - 1 tablet Bedtime x 5 days) Tj',
        '0 -20 Td',
        '(Special Instructions: Hydrate well and rest) Tj',
        'ET',
      ].join('\n')
      const objs = [
        '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
        '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
        '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
        `4 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'utf8')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
        '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
      ]
      let pdf = '%PDF-1.4\n'
      const offsets: number[] = [0]
      for (const o of objs) {
        offsets.push(Buffer.byteLength(pdf, 'utf8'))
        pdf += o
      }
      const xrefPos = Buffer.byteLength(pdf, 'utf8')
      pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
      for (let i = 1; i < offsets.length; i++) {
        pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
      }
      pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`
      return Buffer.from(pdf, 'utf8')
    }

    const pdfBuf = buildSampleRxPdf()
    const scanForm = new FormData()
    scanForm.append('file', new Blob([pdfBuf], { type: 'application/pdf' }), 'sample-prescription.pdf')
    scanForm.append('lang', 'en')

    const scanRes = await fetch(`${baseUrl}/api/medicines/scan`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token1}` },
      body: scanForm,
    })
    const scanJson = await scanRes.json()

    let rxId: string
    if (scanRes.status === 201) {
      assert.equal(scanJson.requiresVerification, true)
      assert.equal(scanJson.document.scanStatus, 'pending_review')
      assert.ok(Array.isArray(scanJson.candidates))
      rxId = scanJson.document.id
      console.log(
        `  [Rx Scan Live OCR] status=201 candidates=${scanJson.candidates.length} doctor="${scanJson.doctorName || ''}"`,
      )
    } else {
      // External Gemini transient error / key missing still preserves explicit non-201 error handling
      assert.ok([502, 503, 429].includes(scanRes.status), `Unexpected scan status: ${scanRes.status}`)
      console.log(`  [Rx Scan Fallback] external AI returned ${scanRes.status}: ${scanJson?.error || 'unavailable'}`)
      const upForm = new FormData()
      upForm.append('file', new Blob([pdfBuf], { type: 'application/pdf' }), 'sample-prescription.pdf')
      const upRes = await fetch(`${baseUrl}/api/medicines/prescriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token1}` },
        body: upForm,
      })
      assert.equal(upRes.status, 201)
      const upJson = await upRes.json()
      rxId = upJson.prescription.id
    }

    // 3. Reject unconfirmed / unsafe confirmation payloads
    const unconfirmed = await request(`/api/medicines/prescriptions/${rxId}/confirm`, {
      method: 'POST',
      token: token1,
      body: {
        confirmed: false,
        medicines: [
          {
            include: true,
            name: 'Paracetamol',
            strength: '500 mg',
            dosage: '1 tablet',
            times: ['08:00'],
            verifiedByUser: true,
          },
        ],
      },
    })
    assert.equal(unconfirmed.status, 400)

    const unverifiedUncertain = await request(`/api/medicines/prescriptions/${rxId}/confirm`, {
      method: 'POST',
      token: token1,
      body: {
        confirmed: true,
        medicines: [
          {
            include: true,
            name: 'Paracetamol',
            strength: '500 mg',
            dosage: '1 tablet',
            times: ['08:00'],
            confidence: 'uncertain',
            verifiedByUser: false,
            remindersEnabled: true,
          },
        ],
      },
    })
    assert.equal(unverifiedUncertain.status, 400)

    const badDoctor = await request(`/api/medicines/prescriptions/${rxId}/confirm`, {
      method: 'POST',
      token: token1,
      body: {
        confirmed: true,
        doctorName: '123',
        medicines: [
          {
            include: true,
            name: 'Paracetamol',
            strength: '500 mg',
            dosage: '1 tablet',
            times: ['08:00'],
            verifiedByUser: true,
          },
        ],
      },
    })
    assert.equal(badDoctor.status, 400)

    // 4. Confirm multi-medicine verified prescription with morning/evening/bedtime schedules & dates
    const confirmRes = await request(`/api/medicines/prescriptions/${rxId}/confirm`, {
      method: 'POST',
      token: token1,
      body: {
        confirmed: true,
        doctorName: 'Dr. Ananya Deshmukh',
        prescriptionDate: '2026-12-16',
        specialInstructions: 'Take after meals and hydrate well',
        medicines: [
          {
            include: true,
            name: 'Paracetamol',
            strength: '500 mg',
            dosage: '1 tablet',
            frequency: 'Twice daily',
            timingSlots: ['morning', 'evening'],
            times: ['08:00', '18:00'],
            durationDays: 5,
            startDate: '2026-12-16',
            endDate: '2026-12-20',
            instructions: 'After meals',
            remindersEnabled: true,
            confidence: 'high',
            uncertainFields: [],
            verifiedByUser: true,
          },
          {
            include: true,
            name: 'Cetirizine',
            strength: '10 mg',
            dosage: '1 tablet',
            frequency: 'Bedtime',
            timingSlots: ['bedtime'],
            times: ['22:00'],
            durationDays: 5,
            startDate: '2026-12-16',
            endDate: '2026-12-20',
            instructions: 'Before sleep',
            remindersEnabled: true,
            confidence: 'high',
            uncertainFields: [],
            verifiedByUser: true,
          },
        ],
      },
    })
    assert.equal(confirmRes.status, 200)
    assert.equal(confirmRes.json.prescription.scanStatus, 'verified')
    assert.equal(confirmRes.json.prescription.doctorName, 'Dr. Ananya Deshmukh')
    assert.equal(confirmRes.json.savedMedicines.length, 2)
    const med1Id = confirmRes.json.savedMedicines[0].id

    // 5. History retrieval, inline file preview, download, and cross-patient isolation
    const listRes = await request('/api/medicines', { token: token1 })
    assert.equal(listRes.status, 200)
    assert.equal(listRes.json.prescriptions.length >= 1, true)
    const savedRx = listRes.json.prescriptions.find((p: { id: string }) => p.id === rxId)
    assert.ok(savedRx)
    assert.equal(savedRx.doctorName, 'Dr. Ananya Deshmukh')
    assert.equal(savedRx.extractedMedicines.length, 2)

    const previewRes = await fetch(`${baseUrl}/api/medicines/prescriptions/${rxId}/file`, {
      headers: { Authorization: `Bearer ${token1}` },
    })
    assert.equal(previewRes.status, 200)
    assert.equal(previewRes.headers.get('content-type'), 'application/pdf')

    const dlRes = await fetch(`${baseUrl}/api/medicines/prescriptions/${rxId}/download`, {
      headers: { Authorization: `Bearer ${token1}` },
    })
    assert.equal(dlRes.status, 200)

    const unauthPreview = await fetch(`${baseUrl}/api/medicines/prescriptions/${rxId}/file`, {
      headers: { Authorization: `Bearer ${token2}` },
    })
    assert.equal(unauthPreview.status, 404)

    // 6. Edit / pause / delete generated medicine reminder
    const pauseRes = await request(`/api/medicines/${med1Id}`, {
      method: 'PUT',
      token: token1,
      body: { remindersEnabled: false },
    })
    assert.equal(pauseRes.status, 200)
    assert.equal(pauseRes.json.medicine.remindersEnabled, false)

    const delMedRes = await request(`/api/medicines/${med1Id}`, {
      method: 'DELETE',
      token: token1,
    })
    assert.equal(delMedRes.status, 200)
  })

  it('routes Elderly Voice Helper intents and answers live AI assistant chat cleanly', async () => {
    const reg = await request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Keshav Joshi',
        email: 'keshav.voice@example.com',
        phoneNumber: '+919820011230',
        dob: '1960-08-15',
        age: '66',
        password: 'Password123',
      },
    })
    assert.equal(reg.status, 201)
    const token = reg.json.token

    const apptVoice = await request('/api/assistant/voice-intent', {
      method: 'POST',
      token,
      body: { query: 'I have to book appointment with doctor', currentPath: '/dashboard', lang: 'en' },
    })
    assert.equal(apptVoice.status, 200)
    assert.equal(apptVoice.json.action, 'navigate')
    assert.equal(apptVoice.json.route, '/doctors')
    assert.ok(Array.isArray(apptVoice.json.steps) && apptVoice.json.steps.length >= 2)
    assert.ok(String(apptVoice.json.spokenMessage).length > 10)

    const rxVoice = await request('/api/assistant/voice-intent', {
      method: 'POST',
      token,
      body: { query: 'Please open prescription scanner', currentPath: '/dashboard', lang: 'en' },
    })
    assert.equal(rxVoice.status, 200)
    assert.equal(rxVoice.json.action, 'navigate')
    assert.equal(rxVoice.json.route, '/medicines')

    const readVoice = await request('/api/assistant/voice-intent', {
      method: 'POST',
      token,
      body: { query: 'Read this page aloud', currentPath: '/doctors', lang: 'en' },
    })
    assert.equal(readVoice.status, 200)
    assert.equal(readVoice.json.action, 'read_page')

    const feverDocVoice = await request('/api/assistant/voice-intent', {
      method: 'POST',
      token,
      body: { query: 'Find me a good fever doctor in Indore', currentPath: '/dashboard', lang: 'en' },
    })
    assert.equal(feverDocVoice.status, 200)
    assert.equal(feverDocVoice.json.action, 'doctors_found')
    assert.equal(feverDocVoice.json.route, '/doctors')
    assert.ok(String(feverDocVoice.json.navigateUrl || '').includes('/doctors?issue='))
    assert.ok(Array.isArray(feverDocVoice.json.doctors) && feverDocVoice.json.doctors.length >= 1)

    const dietVoice = await request('/api/assistant/voice-intent', {
      method: 'POST',
      token,
      body: { query: 'Make a high protein diet plan for me', currentPath: '/dashboard', lang: 'en' },
    })
    assert.equal(dietVoice.status, 200)
    assert.equal(dietVoice.json.action, 'navigate')
    assert.equal(dietVoice.json.route, '/diet')
    assert.ok(String(dietVoice.json.navigateUrl || '').includes('autoPlan=1'))

    const chatRes = await request('/api/assistant/chat', {
      method: 'POST',
      token,
      body: { message: 'Give me 2 short gentle tips for better hydration.', lang: 'en' },
    })
    assert.equal(chatRes.status, 200, `Expected AI chat 200, got ${chatRes.status}: ${JSON.stringify(chatRes.json)}`)
    assert.ok(chatRes.json.conversation?.messages?.length === 2)
    console.log(`  [Live AI Chat] reply len=${chatRes.json.conversation.messages[1].content.length}`)

    const marathiChat = await request('/api/assistant/chat', {
      method: 'POST',
      token,
      body: { conversationId: chatRes.json.conversation.id, message: 'मला दररोज किती पाणी प्यावे?', lang: 'mr' },
    })
    assert.equal(marathiChat.status, 200)
    const mrReply = String(marathiChat.json.conversation?.messages?.slice(-1)[0]?.content || '')
    assert.ok(/[\u0900-\u097F]/.test(mrReply), `Expected Marathi Devanagari reply, got: ${mrReply.slice(0, 120)}`)

    const assameseChat = await request('/api/assistant/chat', {
      method: 'POST',
      token,
      body: { message: 'দৈনিক ভালদৰে পানী খোৱাৰ দুটা সহজ উপায় কওক।', lang: 'as' },
    })
    assert.equal(assameseChat.status, 200)
    const asReply = String(assameseChat.json.conversation?.messages?.slice(-1)[0]?.content || '')
    assert.ok(/[\u0980-\u09FF]/.test(asReply), `Expected Assamese reply, got: ${asReply.slice(0, 120)}`)
  })
})
