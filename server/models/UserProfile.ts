import mongoose, { Schema, type Document } from 'mongoose'

export interface IUserProfile extends Document {
  userId: mongoose.Types.ObjectId
  onboarded: boolean
  fullName: string
  dob: string
  age: string
  gender: string
  phone: string
  email?: string
  address?: string
  pinCode?: string
  location: string
  preferredLanguage:
    | 'en'
    | 'hi'
    | 'as'
    | 'bn'
    | 'brx'
    | 'doi'
    | 'gu'
    | 'kn'
    | 'ks'
    | 'kok'
    | 'mai'
    | 'ml'
    | 'mni'
    | 'mr'
    | 'ne'
    | 'or'
    | 'pa'
    | 'sa'
    | 'sat'
    | 'sd'
    | 'ta'
    | 'te'
    | 'ur'
  language: string
  height: string
  weight: string
  bloodGroup: string
  bloodPressure: string
  bloodSugar: string
  heartRate: string
  pulseRate: string
  bodyTemperature: string
  oxygenSaturation: string
  allergies: string
  conditions: string
  medications: string
  previousSurgeries: string
  food: string
  dietaryRestrictions: string
  sleepRoutine: string
  activityLevel: string
  waterIntake: string
  waterGoalGlasses: number
  waterGlassMl: number
  fluidRestrictionEnabled: boolean
  fluidRestrictionNote: string
  sleepScheduleBedtime: string
  sleepScheduleWakeTime: string
  quietHoursStart: string
  quietHoursEnd: string
  timezone: string
  emergencyContactName: string
  emergencyContactPhone: string
  emergencyContactRelation: string
  goals: string[]
  dietProfile?: {
    nutritionOnboarded: boolean
    preferredCuisine: string
    budget: string
    dislikedFoods: string
    interactionCount: number
    favoriteMeals: {
      id: string
      slot: string
      name: string
      cuisine?: string
      kcal: number
      ingredients?: string[]
      instructions?: string
      tags: string[]
      image: string
    }[]
  }
  reminderSettings?: {
    hydrationEnabled: boolean
    hydrationIntervalMin: number
    hydrationStartTime: string
    hydrationEndTime: string
    hydrationSound: 'soft-chime' | 'water-drop' | 'medical-beep' | 'morning-bell'
    sleepBedtimeEnabled: boolean
    sleepWakeEnabled: boolean
    sleepSound: 'soft-chime' | 'water-drop' | 'medical-beep' | 'morning-bell'
    sleepWakeSound: 'soft-chime' | 'water-drop' | 'medical-beep' | 'morning-bell'
    medicineAlarmEnabled: boolean
    medicineSound: 'soft-chime' | 'water-drop' | 'medical-beep' | 'morning-bell'
    speakAlerts: boolean
    caregiverName?: string
    caregiverPhone?: string
    recurringVisits?: Array<{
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
    }>
  }
  consent: {
    healthDataGranted: boolean
    aiContextGranted: boolean
    consentedAt?: Date
    version: string
  }
  whatsapp: {
    optIn: boolean
    phone: string
    optedInAt?: Date
    notifyAppointments: boolean
    notifyMedicines: boolean
  }
  createdAt: Date
  updatedAt: Date
}

const UserProfileSchema = new Schema<IUserProfile>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    onboarded: { type: Boolean, default: false },
    fullName: { type: String, trim: true, maxlength: 120, default: '' },
    dob: { type: String, trim: true, maxlength: 20, default: '' },
    age: { type: String, trim: true, maxlength: 10, default: '' },
    gender: {
      type: String,
      trim: true,
      enum: ['', 'Prefer not to say', 'Female', 'Male', 'Non-binary', 'Other'],
      default: '',
    },
    phone: { type: String, trim: true, maxlength: 30, default: '' },
    email: { type: String, trim: true, lowercase: true, maxlength: 160, default: '' },
    address: { type: String, trim: true, maxlength: 260, default: '' },
    pinCode: { type: String, trim: true, maxlength: 12, default: '' },
    location: { type: String, trim: true, maxlength: 160, default: '' },
    preferredLanguage: {
      type: String,
      enum: [
        'en',
        'hi',
        'as',
        'bn',
        'brx',
        'doi',
        'gu',
        'kn',
        'ks',
        'kok',
        'mai',
        'ml',
        'mni',
        'mr',
        'ne',
        'or',
        'pa',
        'sa',
        'sat',
        'sd',
        'ta',
        'te',
        'ur',
      ],
      default: 'en',
    },
    language: { type: String, trim: true, maxlength: 40, default: 'English' },
    height: { type: String, trim: true, maxlength: 30, default: '' },
    weight: { type: String, trim: true, maxlength: 30, default: '' },
    bloodGroup: { type: String, trim: true, maxlength: 20, default: '' },
    bloodPressure: { type: String, trim: true, maxlength: 40, default: '' },
    bloodSugar: { type: String, trim: true, maxlength: 40, default: '' },
    heartRate: { type: String, trim: true, maxlength: 20, default: '' },
    pulseRate: { type: String, trim: true, maxlength: 20, default: '' },
    bodyTemperature: { type: String, trim: true, maxlength: 20, default: '' },
    oxygenSaturation: { type: String, trim: true, maxlength: 20, default: '' },
    allergies: { type: String, trim: true, maxlength: 300, default: '' },
    conditions: { type: String, trim: true, maxlength: 400, default: '' },
    medications: { type: String, trim: true, maxlength: 400, default: '' },
    previousSurgeries: { type: String, trim: true, maxlength: 400, default: '' },
    food: { type: String, trim: true, maxlength: 60, default: '' },
    dietaryRestrictions: { type: String, trim: true, maxlength: 300, default: '' },
    sleepRoutine: { type: String, trim: true, maxlength: 80, default: '' },
    activityLevel: { type: String, trim: true, maxlength: 60, default: '' },
    waterIntake: { type: String, trim: true, maxlength: 60, default: '' },
    waterGoalGlasses: { type: Number, min: 4, max: 16, default: 8 },
    waterGlassMl: { type: Number, min: 100, max: 1000, default: 250 },
    fluidRestrictionEnabled: { type: Boolean, default: false },
    fluidRestrictionNote: { type: String, trim: true, maxlength: 300, default: '' },
    sleepScheduleBedtime: { type: String, trim: true, maxlength: 10, default: '22:30' },
    sleepScheduleWakeTime: { type: String, trim: true, maxlength: 10, default: '06:30' },
    quietHoursStart: { type: String, trim: true, maxlength: 10, default: '22:30' },
    quietHoursEnd: { type: String, trim: true, maxlength: 10, default: '07:00' },
    timezone: { type: String, trim: true, maxlength: 60, default: 'Asia/Kolkata' },
    emergencyContactName: { type: String, trim: true, maxlength: 120, default: '' },
    emergencyContactPhone: { type: String, trim: true, maxlength: 30, default: '' },
    emergencyContactRelation: { type: String, trim: true, maxlength: 60, default: '' },
    goals: { type: [String], default: [] },
    dietProfile: {
      nutritionOnboarded: { type: Boolean, default: false },
      preferredCuisine: { type: String, trim: true, maxlength: 80, default: 'Pan-Indian' },
      budget: { type: String, trim: true, maxlength: 40, default: 'Balanced' },
      dislikedFoods: { type: String, trim: true, maxlength: 300, default: '' },
      interactionCount: { type: Number, default: 0, min: 0 },
      favoriteMeals: [
        {
          id: { type: String, required: true },
          slot: { type: String, required: true },
          name: { type: String, required: true },
          cuisine: { type: String, default: '' },
          kcal: { type: Number, default: 0 },
          ingredients: { type: [String], default: [] },
          instructions: { type: String, default: '' },
          tags: { type: [String], default: [] },
          image: { type: String, default: '/images/meal-lunch.png' },
        },
      ],
    },
    reminderSettings: {
      hydrationEnabled: { type: Boolean, default: false },
      hydrationIntervalMin: { type: Number, min: 30, max: 240, default: 90 },
      hydrationStartTime: { type: String, trim: true, maxlength: 10, default: '08:00' },
      hydrationEndTime: { type: String, trim: true, maxlength: 10, default: '21:00' },
      hydrationSound: {
        type: String,
        enum: ['soft-chime', 'water-drop', 'medical-beep', 'morning-bell'],
        default: 'water-drop',
      },
      sleepBedtimeEnabled: { type: Boolean, default: false },
      sleepWakeEnabled: { type: Boolean, default: false },
      sleepSound: {
        type: String,
        enum: ['soft-chime', 'water-drop', 'medical-beep', 'morning-bell'],
        default: 'soft-chime',
      },
      sleepWakeSound: {
        type: String,
        enum: ['soft-chime', 'water-drop', 'medical-beep', 'morning-bell'],
        default: 'morning-bell',
      },
      medicineAlarmEnabled: { type: Boolean, default: true },
      medicineSound: {
        type: String,
        enum: ['soft-chime', 'water-drop', 'medical-beep', 'morning-bell'],
        default: 'medical-beep',
      },
      speakAlerts: { type: Boolean, default: true },
      caregiverName: { type: String, trim: true, maxlength: 120, default: '' },
      caregiverPhone: { type: String, trim: true, maxlength: 30, default: '' },
      recurringVisits: [
        {
          id: { type: String, required: true },
          title: { type: String, required: true, trim: true, maxlength: 140 },
          category: {
            type: String,
            enum: ['Vaccination', 'Dialysis / Kidney', 'Diagnostic Lab', 'Doctor Visit'],
            default: 'Doctor Visit',
          },
          frequency: {
            type: String,
            enum: ['One-time', 'Weekly', 'Every 2 weeks', 'Monthly'],
            default: 'Weekly',
          },
          startDate: { type: String, required: true, maxlength: 12 },
          endDate: { type: String, default: '', maxlength: 12 },
          time: { type: String, required: true, maxlength: 8 },
          clinic: { type: String, default: '', maxlength: 160 },
          notes: { type: String, default: '', maxlength: 300 },
          enabled: { type: Boolean, default: true },
        },
      ],
    },
    consent: {
      healthDataGranted: { type: Boolean, default: false },
      aiContextGranted: { type: Boolean, default: true },
      consentedAt: { type: Date },
      version: { type: String, default: '1.0' },
    },
    whatsapp: {
      optIn: { type: Boolean, default: false },
      phone: { type: String, trim: true, maxlength: 20, default: '' },
      optedInAt: { type: Date },
      notifyAppointments: { type: Boolean, default: true },
      notifyMedicines: { type: Boolean, default: true },
    },
  },
  { timestamps: true },
)

export const UserProfile =
  mongoose.models.UserProfile || mongoose.model<IUserProfile>('UserProfile', UserProfileSchema)
