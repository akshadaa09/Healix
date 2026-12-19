import bcrypt from 'bcryptjs'
import { Doctor } from '../models/Doctor'
import { HealthcareScheme } from '../models/Scheme'
import { User } from '../models/User'
import { UserProfile } from '../models/UserProfile'
import { Medicine, MedicineReminder, PrescriptionDocument } from '../models/Medicine'
import { HealthContent } from '../models/PortalData'
import { ActivityRecord, MealLog, SleepRecord, WaterIntake } from '../models/WellnessLogs'
import { WellnessProgress } from '../models/WellnessProgress'
import { Conversation } from '../models/Conversation'
import { HealthReading } from '../models/HealthReading'
import { dateKey, shiftDate, reconcileDailyChallenges } from '../services/wellness'

const DOCTORS_SEED = [
  {
    slug: 'd1',
    name: 'Dr. Meera Iyer',
    specialty: 'Cardiology',
    experience: 16,
    rating: 4.9,
    languages: ['English', 'Hindi', 'Tamil'],
    fee: 900,
    hospital: 'Sahyadri Heart Institute',
    city: 'Pune',
    image: '/images/doctor-1.png',
    whatsapp: '919800000001',
    bio: 'Preventive cardiologist focused on blood pressure, cholesterol and lifestyle-led heart care.',
    slots: ['09:30', '11:00', '14:30', '17:00'],
  },
  {
    slug: 'd2',
    name: 'Dr. Arvind Rao',
    specialty: 'General Medicine',
    experience: 24,
    rating: 4.8,
    languages: ['English', 'Hindi', 'Marathi'],
    fee: 500,
    hospital: 'Lifeline Family Clinic',
    city: 'Pune',
    image: '/images/doctor-2.png',
    whatsapp: '919800000002',
    bio: 'Family physician for everyday illnesses, chronic care follow-ups and annual health checks.',
    slots: ['08:30', '10:00', '12:30', '18:30'],
  },
  {
    slug: 'd3',
    name: 'Dr. Kavya Nair',
    specialty: 'Nutrition',
    experience: 9,
    rating: 4.9,
    languages: ['English', 'Hindi', 'Malayalam'],
    fee: 700,
    hospital: 'Nourish Wellness Studio',
    city: 'Bengaluru',
    image: '/images/doctor-3.png',
    bio: 'Clinical nutritionist building sustainable Indian meal plans for diabetes and PCOS.',
    slots: ['10:30', '13:00', '16:00'],
  },
  {
    slug: 'd4',
    name: 'Dr. Sameer Khan',
    specialty: 'Neurology',
    experience: 12,
    rating: 4.7,
    languages: ['English', 'Hindi', 'Urdu'],
    fee: 1100,
    hospital: 'Manipal Neuro Centre',
    city: 'Bengaluru',
    image: '/images/doctor-4.png',
    whatsapp: '919800000004',
    bio: 'Neurologist specialising in migraine, sleep disorders and nerve health.',
    slots: ['11:30', '15:00', '17:30'],
  },
  {
    slug: 'd5',
    name: 'Dr. Priya Desai',
    specialty: 'Pulmonology',
    experience: 14,
    rating: 4.8,
    languages: ['English', 'Hindi', 'Gujarati'],
    fee: 850,
    hospital: 'BreatheWell Chest Clinic',
    city: 'Ahmedabad',
    image: '/images/doctor-1.png',
    bio: 'Chest physician for asthma, allergies and post-viral breathing recovery.',
    slots: ['09:00', '12:00', '16:30'],
  },
  {
    slug: 'd6',
    name: 'Dr. Vikram Joshi',
    specialty: 'Endocrinology',
    experience: 18,
    rating: 4.6,
    languages: ['English', 'Hindi'],
    fee: 1000,
    hospital: 'Apollo Diabetes Centre',
    city: 'Delhi',
    image: '/images/doctor-2.png',
    whatsapp: '919800000006',
    bio: 'Diabetes and thyroid specialist with a patient-education first approach.',
    slots: ['10:00', '14:00', '18:00'],
  },
]

const SCHEMES_SEED = [
  {
    slug: 'pmjay',
    name: 'Ayushman Bharat PM-JAY',
    short: 'Health cover of up to ₹5 lakh per family per year for hospitalisation.',
    category: 'Insurance' as const,
    benefit: 'Cashless secondary & tertiary care at empanelled hospitals, up to ₹5 lakh/family/year.',
    eligibility: [
      'Families listed in SECC 2011 deprivation criteria',
      'Certain occupational categories in urban areas',
      'Check live beneficiary list on beneficiary.nha.gov.in',
    ],
    documents: ['Aadhaar card', 'Ration card', 'Mobile number linked to Aadhaar'],
    steps: [
      'Check eligibility on beneficiary.nha.gov.in using your mobile number',
      'Visit a Common Service Centre or empanelled hospital',
      'Complete e-KYC and collect your Ayushman card',
    ],
    url: 'https://pmjay.gov.in',
    helpline: '14555 / 1800-111-565',
    stateScope: 'All India',
    tutorialQuery: 'Ayushman Bharat PM-JAY official NHA card apply tutorial',
    sourceLabel: 'National Health Authority (pmjay.gov.in)',
    lastVerified: '2026-12-08',
    tags: { lowIncome: true, senior: true },
  },
  {
    slug: 'ayushman-vaya-vandana',
    name: 'Ayushman Vaya Vandana (70+ Senior Citizens)',
    short: 'Cashless ₹5 lakh annual hospital cover for all senior citizens aged 70+, regardless of income.',
    category: 'Insurance' as const,
    benefit: 'Dedicated ₹5 lakh/year health insurance cover for every Indian citizen aged 70 years and above, irrespective of socio-economic status.',
    eligibility: ['All Indian citizens aged 70 years and above (based on Aadhaar age)'],
    documents: ['Aadhaar card showing age 70+', 'Mobile number for OTP e-KYC'],
    steps: [
      'Visit beneficiary.nha.gov.in or Ayushman App',
      'Select Senior Citizen 70+ / Vaya Vandana registration',
      'Complete Aadhaar e-KYC to generate your Vaya Vandana card',
    ],
    url: 'https://beneficiary.nha.gov.in',
    helpline: '14555 / 1800-110-770',
    stateScope: 'All India',
    tutorialQuery: 'Ayushman Vaya Vandana Card 70 years NHA official',
    sourceLabel: 'National Health Authority (beneficiary.nha.gov.in)',
    lastVerified: '2026-12-08',
    tags: { senior: true },
  },
  {
    slug: 'esanjeevani',
    name: 'eSanjeevani — National Telemedicine Service',
    short: 'Free online doctor OPD consultations from home via Ministry of Health.',
    category: 'Digital' as const,
    benefit: 'Free video/audio tele-consultation with doctors and specialists at government health centres and eSanjeevani OPD.',
    eligibility: ['Any resident of India needing non-emergency OPD consultation'],
    documents: ['Mobile number (OTP registration)', 'Optional ABHA ID'],
    steps: [
      'Open esanjeevani.mohfw.gov.in or the eSanjeevani app',
      'Register with mobile OTP and choose Patient OPD',
      'Join the virtual queue and download your digital e-prescription',
    ],
    url: 'https://esanjeevani.mohfw.gov.in',
    helpline: '0172-6619000 / 1075',
    stateScope: 'All India',
    tutorialQuery: 'eSanjeevani OPD teleconsultation MoHFW official tutorial',
    sourceLabel: 'Ministry of Health & Family Welfare (esanjeevani.mohfw.gov.in)',
    lastVerified: '2026-12-08',
    tags: { anyone: true },
  },
  {
    slug: 'jan-aushadhi',
    name: 'PM Bhartiya Janaushadhi Pariyojana',
    short: 'Quality generic medicines at 50–90% lower prices.',
    category: 'Medicines' as const,
    benefit: 'Affordable generic medicines and surgical items through Jan Aushadhi Kendras.',
    eligibility: ['Open to everyone — no eligibility criteria'],
    documents: ["Doctor's prescription (for prescription medicines)"],
    steps: ['Find your nearest Jan Aushadhi Kendra', 'Show your prescription', 'Purchase generic equivalents'],
    url: 'https://janaushadhi.gov.in',
    helpline: '1800-180-8080',
    stateScope: 'All India',
    tutorialQuery: 'PM Bhartiya Janaushadhi Kendra generic medicines official',
    sourceLabel: 'Pharmaceuticals & Medical Devices Bureau of India (janaushadhi.gov.in)',
    lastVerified: '2026-12-08',
    tags: { anyone: true },
  },
  {
    slug: 'abha',
    name: 'ABDM — ABHA Health Account',
    short: 'A free 14-digit digital health ID to store and share your records.',
    category: 'Digital' as const,
    benefit: 'A 14-digit ABHA health ID that links your lab reports, prescriptions and hospital records securely with your consent.',
    eligibility: ['Any resident of India'],
    documents: ['Aadhaar or driving licence', 'Mobile number'],
    steps: ['Visit abha.abdm.gov.in', 'Verify with Aadhaar or driving licence OTP', 'Create your ABHA address'],
    url: 'https://abha.abdm.gov.in',
    helpline: '1800-11-4477 / 14477',
    stateScope: 'All India',
    tutorialQuery: 'ABHA Ayushman Bharat Health Account ABDM official tutorial',
    sourceLabel: 'Ayushman Bharat Digital Mission (abdm.gov.in)',
    lastVerified: '2026-12-08',
    tags: { anyone: true },
  },
  {
    slug: 'cghs',
    name: 'Central Government Health Scheme (CGHS)',
    short: 'Comprehensive care for central government employees & pensioners.',
    category: 'Insurance' as const,
    benefit: 'OPD, specialist consultations, medicines and hospitalisation for CGHS beneficiaries.',
    eligibility: ['Central government employees and pensioners', 'Their dependent family members'],
    documents: ['Employee ID / PPO', 'Dependency proof', 'Passport photographs'],
    steps: ['Apply through your department / cghs.mohfw.gov.in', 'Collect your CGHS card', 'Visit any CGHS wellness centre'],
    url: 'https://cghs.mohfw.gov.in',
    helpline: 'See city wellness directory on cghs.mohfw.gov.in',
    stateScope: 'All India',
    tutorialQuery: 'CGHS Central Government Health Scheme card portal guide',
    sourceLabel: 'Ministry of Health & Family Welfare (cghs.mohfw.gov.in)',
    lastVerified: '2026-12-08',
    tags: { govEmployee: true },
  },
  {
    slug: 'mp-niramayam',
    name: 'Ayushman Bharat "Niramayam" Madhya Pradesh',
    short: 'Madhya Pradesh state implementation of PM-JAY providing up to ₹5 lakh cashless care.',
    category: 'Insurance' as const,
    benefit: 'Cashless hospitalisation up to ₹5 lakh/family/year across empanelled public and private hospitals in Madhya Pradesh.',
    eligibility: ['Eligible SECC / Samagra ID / food-security (NFSA) families in Madhya Pradesh', 'Senior citizens aged 70+ in MP'],
    documents: ['Samagra ID', 'Aadhaar card', 'Ration / NFSA eligibility slip'],
    steps: [
      'Verify eligibility on ayushmanbharat.mp.gov.in or beneficiary.nha.gov.in',
      'Visit an MP Online / CSC / Gram Panchayat Ayushman kiosk with Samagra ID & Aadhaar',
      'Use your Ayushman Niramayam card at any empanelled hospital',
    ],
    url: 'https://ayushmanbharat.mp.gov.in',
    helpline: '1800-233-2085 / 14555',
    stateScope: 'Madhya Pradesh',
    tutorialQuery: 'Ayushman Bharat Niramayam Madhya Pradesh Samagra card',
    sourceLabel: 'State Health Agency, Madhya Pradesh (ayushmanbharat.mp.gov.in)',
    lastVerified: '2026-12-08',
    tags: { lowIncome: true, senior: true },
  },
  {
    slug: 'mp-deendayal-upchar',
    name: 'Deendayal Antyodaya Upchar Yojana (Madhya Pradesh)',
    short: 'Free medical treatment & diagnostic tests up to ₹20,000/year in MP government hospitals.',
    category: 'Financial aid' as const,
    benefit: 'Free inpatient treatment, medicines and diagnostic investigations up to ₹20,000 per family per year at designated MP government hospitals.',
    eligibility: [
      'BPL families in Madhya Pradesh',
      'SC / ST and primitive tribal households, and registered Nirman Shramik families as per MP rules',
    ],
    documents: ['Deendayal Upchar Card / BPL Ration Card', 'Samagra ID / Aadhaar', 'Hospital admission slip'],
    steps: [
      'Obtain / verify your family Deendayal card through your district hospital or local MP health office',
      'Present the card at the designated government hospital desk during admission or testing',
      'Call MP NHM health helpline 104 for local hospital verification',
    ],
    url: 'https://health.mp.gov.in',
    helpline: '104 (MP Health Helpline)',
    stateScope: 'Madhya Pradesh',
    tutorialQuery: 'Deendayal Antyodaya Upchar Yojana Madhya Pradesh health',
    sourceLabel: 'Dept. of Public Health & Family Welfare, Govt. of MP (health.mp.gov.in)',
    lastVerified: '2026-12-08',
    tags: { lowIncome: true },
  },
  {
    slug: 'jsy',
    name: 'Janani Suraksha Yojana (JSY)',
    short: 'Cash assistance for safe institutional delivery.',
    category: 'Maternal' as const,
    benefit: 'Cash support to pregnant women for delivering in government or accredited facilities.',
    eligibility: ['Pregnant women from BPL households', 'All pregnant women in low-performing states including MP'],
    documents: ['MCP / JSY card', 'Aadhaar card', 'BPL certificate (where applicable)', 'Bank account details'],
    steps: [
      'Register pregnancy with your ASHA worker or nearest PHC',
      'Deliver at a government facility',
      'Assistance is credited to your bank account',
    ],
    url: 'https://nhm.gov.in',
    helpline: '104 / 108',
    stateScope: 'All India',
    tutorialQuery: 'Janani Suraksha Yojana NHM official',
    sourceLabel: 'National Health Mission (nhm.gov.in)',
    lastVerified: '2026-12-08',
    tags: { pregnant: true, lowIncome: true },
  },
  {
    slug: 'pmsma',
    name: 'PM Surakshit Matritva Abhiyan (PMSMA)',
    short: 'Free specialist antenatal check-ups on the 9th of every month.',
    category: 'Maternal' as const,
    benefit: 'Free, specialist-led antenatal care in the 2nd and 3rd trimester at government facilities.',
    eligibility: ['All pregnant women in the 2nd or 3rd trimester'],
    documents: ['MCP card', 'Any photo ID'],
    steps: ['Visit a government health facility on the 9th of the month', 'Receive the free antenatal check-up'],
    url: 'https://pmsma.mohfw.gov.in',
    helpline: '104',
    stateScope: 'All India',
    tutorialQuery: 'Pradhan Mantri Surakshit Matritva Abhiyan MoHFW official',
    sourceLabel: 'Ministry of Health & Family Welfare (pmsma.mohfw.gov.in)',
    lastVerified: '2026-12-08',
    tags: { pregnant: true },
  },
]

export async function seedCatalog(): Promise<void> {
  for (const d of DOCTORS_SEED) {
    await Doctor.updateOne({ slug: d.slug }, { $set: d }, { upsert: true })
  }
  for (const s of SCHEMES_SEED) {
    await HealthcareScheme.updateOne({ slug: s.slug }, { $set: s }, { upsert: true })
  }

  // Ensure Doctor Portal & Admin Portal accounts exist idempotently
  const docEmail = 'doctor@healix.health'
  if (!(await User.findOne({ email: docEmail }))) {
    const hash = await bcrypt.hash('HealixDoc@2026', 10)
    await User.create({
      name: 'Dr. Meera Iyer',
      email: docEmail,
      passwordHash: hash,
      role: 'doctor',
      doctorSlug: 'd1',
      regId: 'MH-MMC-48219',
      emailVerified: true,
    })
  }
  await Doctor.updateOne(
    { slug: 'd1', $or: [{ regId: { $exists: false } }, { regId: '' }] },
    { $set: { regId: 'MH-MMC-48219', verificationStatus: 'verified' } },
  )

  const adminEmail = 'admin@healix.health'
  if (!(await User.findOne({ email: adminEmail }))) {
    const hash = await bcrypt.hash('HealixAdmin@2026', 10)
    await User.create({
      name: 'Operations Administrator',
      email: adminEmail,
      passwordHash: hash,
      role: 'admin',
      emailVerified: true,
    })
  }

  if ((await HealthContent.countDocuments()) === 0) {
    await HealthContent.insertMany([
      {
        code: 'CNT-101',
        title: 'Understanding HbA1c & Fasting Glucose',
        category: 'Preventive Guide',
        languages: 23,
        author: 'HEALIX Clinical Desk',
        status: 'Published',
        summary: 'Patient-friendly breakdown of quarterly HbA1c ranges, post-meal spikes, and safe nutrition habits.',
      },
      {
        code: 'CNT-102',
        title: 'PM-JAY Ayushman Bharat Cashless Eligibility',
        category: 'Scheme Alert',
        languages: 23,
        author: 'Public Health Desk',
        status: 'Published',
        summary: 'Step-by-step guide to verifying ABHA & ration card documents before hospitalization.',
      },
      {
        code: 'CNT-103',
        title: 'Thyroid Tablet & Morning Tea Interaction',
        category: 'Medicine Safety',
        languages: 23,
        author: 'HEALIX Clinical Desk',
        status: 'Published',
        summary: 'Why levothyroxine absorption improves on an empty stomach 30–60 minutes before tea or calcium.',
      },
    ])
  }
}

export async function seedDemoUsers(): Promise<void> {
  const existingAnanya = await User.findOne({ email: 'ananya@demo.healix' })
  if (!existingAnanya) {
    const hash = await bcrypt.hash('healix123', 10)
    const user = await User.create({ name: 'Ananya Sharma', email: 'ananya@demo.healix', passwordHash: hash })
    const today = dateKey()

    await UserProfile.create({
      userId: user._id,
      onboarded: true,
      fullName: 'Ananya Sharma',
      dob: '1991-04-12',
      age: '35',
      gender: 'Female',
      location: 'Pune, Maharashtra',
      preferredLanguage: 'en',
      language: 'English',
      height: '163',
      weight: '61',
      bloodGroup: 'B+',
      bloodPressure: '118/78',
      bloodSugar: 'unknown',
      allergies: 'Penicillin',
      conditions: 'Mild hypothyroidism',
      medications: 'Thyronorm 50mcg',
      previousSurgeries: 'None',
      food: 'Vegetarian',
      dietaryRestrictions: 'None',
      sleepRoutine: '11 PM – 6:30 AM',
      activityLevel: 'Lightly active',
      waterIntake: '5–6 glasses',
      goals: ['Better sleep', 'Healthy eating', 'Improve daily wellness'],
      consent: { healthDataGranted: true, aiContextGranted: true, consentedAt: new Date(), version: '1.0' },
    })

    await HealthReading.create([
      {
        userId: user._id,
        type: 'blood_pressure',
        label: 'Morning reading',
        value: '118/78',
        unit: 'mmHg',
        measuredAt: new Date(Date.now() - 86400000 * 3),
        source: 'self-reported',
      },
      {
        userId: user._id,
        type: 'weight',
        label: 'Morning weight',
        value: '61',
        unit: 'kg',
        measuredAt: new Date(Date.now() - 86400000 * 5),
        source: 'self-reported',
      },
    ])

    const meds = await Medicine.create([
      {
        userId: user._id,
        name: 'Thyronorm',
        dosage: '50 mcg · 1 tablet',
        frequency: 'Daily',
        times: ['07:00'],
        instructions: 'Empty stomach, 30 min before breakfast',
        startDate: shiftDate(today, -40),
      },
      {
        userId: user._id,
        name: 'Vitamin D3',
        dosage: '60,000 IU · 1 sachet',
        frequency: 'Weekly',
        times: ['13:30'],
        instructions: 'After lunch, once weekly on Sundays',
        startDate: shiftDate(today, -20),
      },
      {
        userId: user._id,
        name: 'Omega-3',
        dosage: '1000 mg · 1 capsule',
        frequency: 'Daily',
        times: ['20:30'],
        instructions: 'After dinner',
        startDate: shiftDate(today, -12),
      },
    ])

    await PrescriptionDocument.create({
      userId: user._id,
      originalName: 'Thyroid follow-up — Dr. Rao.pdf',
      storedFilename: 'demo-seed-placeholder.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 42100,
      category: 'prescription',
      extractedText: 'Sample seeded prescription record: Thyronorm 50 mcg daily before breakfast.',
    })

    const prog = await WellnessProgress.create({
      userId: user._id,
      visited: ['assistant', 'diet', 'medicines'],
      points: [{ key: 'onboarding', label: 'Completed your health profile', points: 50, date: shiftDate(today, -6) }],
    })

    const history = [
      { water: 6, sleep: 6.5, steps: 5400, activeMin: 22 },
      { water: 8, sleep: 7.4, steps: 8200, activeMin: 41 },
      { water: 9, sleep: 7.1, steps: 7600, activeMin: 35 },
      { water: 7, sleep: 6.8, steps: 6100, activeMin: 28 },
      { water: 8, sleep: 7.6, steps: 9300, activeMin: 52 },
      { water: 5, sleep: 7.2, steps: 4800, activeMin: 31 },
    ]

    for (let i = 0; i < history.length; i++) {
      const h = history[i]
      const d = shiftDate(today, -(history.length - i))
      await WaterIntake.create({ userId: user._id, date: d, glasses: h.water, goal: 8 })
      await SleepRecord.create({ userId: user._id, date: d, hours: h.sleep })
      await ActivityRecord.create({ userId: user._id, date: d, steps: h.steps, activeMin: h.activeMin })
      const mealCount = i % 3 === 0 ? 2 : 3
      const slots: Array<'Breakfast' | 'Lunch' | 'Dinner'> = ['Breakfast', 'Lunch', 'Dinner']
      const names = ['Poha', 'Dal thali', 'Khichdi']
      const kcals = [380, 620, 480]
      for (let j = 0; j < mealCount; j++) {
        await MealLog.create({ userId: user._id, date: d, slot: slots[j], name: names[j], kcal: kcals[j] })
      }
      prog.points.push({ key: `water-goal-${d}`, label: 'Hydration logged', points: h.water * 2, date: d })
      for (const m of meds) {
        if (m.name === 'Vitamin D3') continue
        await MedicineReminder.create({
          userId: user._id,
          medicineId: m._id,
          medicineName: m.name,
          dosage: m.dosage,
          scheduledDate: d,
          scheduledTime: m.times[0],
          status: i === 3 && m.name === 'Omega-3' ? 'missed' : 'taken',
        })
      }
      if (i % 2 === 1) {
        prog.manualChallenges.set(d, ['sleep'])
      }
      await prog.save()
      await reconcileDailyChallenges(user._id.toString(), d)
    }

    await WaterIntake.create({ userId: user._id, date: today, glasses: 3, goal: 8 })
    await SleepRecord.create({ userId: user._id, date: today, hours: 7.3 })
    await ActivityRecord.create({ userId: user._id, date: today, steps: 2140, activeMin: 12 })
    await MealLog.create({ userId: user._id, date: today, slot: 'Breakfast', name: 'Vegetable poha', kcal: 380 })
    const latestProg = await WellnessProgress.findOne({ userId: user._id })
    if (latestProg) {
      latestProg.points.push(
        { key: `water-${today}-1`, label: 'Glass of water', points: 2, date: today },
        { key: `water-${today}-2`, label: 'Glass of water', points: 2, date: today },
        { key: `water-${today}-3`, label: 'Glass of water', points: 2, date: today },
        { key: `meal-${today}-1`, label: 'Meal logged', points: 5, date: today },
        { key: `sleep-${today}`, label: 'Sleep logged', points: 5, date: today },
      )
      await latestProg.save()
    }

    await Conversation.create({
      userId: user._id,
      title: 'Thyroid medicine timing',
      language: 'en',
      messages: [
        { role: 'user', content: 'Can I take my thyroid tablet with tea?', ts: Date.now() - 86400000 * 2 },
        {
          role: 'assistant',
          content:
            'It is best to take levothyroxine (Thyronorm) on an empty stomach with plain water, and wait 30–60 minutes before tea, coffee or breakfast. Caffeine and calcium can reduce how much of the medicine your body absorbs. If mornings are hard, ask your doctor whether a bedtime dose suits you.',
          ts: Date.now() - 86400000 * 2 + 4000,
        },
      ],
    })
  }

  const existingRohan = await User.findOne({ email: 'rohan@demo.healix' })
  if (!existingRohan) {
    const hash = await bcrypt.hash('healix123', 10)
    const rohan = await User.create({ name: 'Rohan Mehta', email: 'rohan@demo.healix', passwordHash: hash })
    await UserProfile.create({
      userId: rohan._id,
      onboarded: false,
      fullName: 'Rohan Mehta',
      preferredLanguage: 'en',
      language: 'English',
    })
    await WellnessProgress.create({ userId: rohan._id })
  }
}
