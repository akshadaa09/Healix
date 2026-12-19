import mongoose, { Schema, type Document } from 'mongoose'

export interface IDoctor extends Document {
  slug: string
  name: string
  specialty: string
  experience: number
  rating: number
  languages: string[]
  fee: number
  hospital: string
  hospitalPlaceId?: string
  affiliationVerified?: boolean
  clinicAddress?: string
  lat?: number
  lng?: number
  phone?: string
  verificationNote?: string
  city: string
  image: string
  whatsapp?: string
  bio: string
  slots: string[]
  availabilityDays: string[]
  regId?: string
  qualifications?: string
  certificateName?: string
  certificateStoredFilename?: string
  certificateMimeType?: string
  verificationStatus?: 'verified' | 'pending' | 'rejected'
  ownerUserId?: mongoose.Types.ObjectId
  isActive: boolean
}

const DoctorSchema = new Schema<IDoctor>(
  {
    slug: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    specialty: { type: String, required: true, index: true },
    experience: { type: Number, required: true, min: 0 },
    rating: { type: Number, min: 0, max: 5, default: 4.5 },
    languages: { type: [String], default: ['English'] },
    fee: { type: Number, required: true, min: 0 },
    hospital: { type: String, required: true },
    hospitalPlaceId: { type: String, trim: true, index: true },
    affiliationVerified: { type: Boolean, default: false, index: true },
    clinicAddress: { type: String, trim: true },
    lat: { type: Number },
    lng: { type: Number },
    phone: { type: String, trim: true },
    verificationNote: { type: String, trim: true },
    city: { type: String, required: true, index: true },
    image: { type: String, default: '/images/doctor-1.png' },
    whatsapp: { type: String },
    bio: { type: String, required: true },
    slots: { type: [String], default: [] },
    availabilityDays: { type: [String], default: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] },
    regId: { type: String, trim: true },
    qualifications: { type: String, trim: true, maxlength: 160 },
    certificateName: { type: String, trim: true, maxlength: 260 },
    certificateStoredFilename: { type: String, select: false },
    certificateMimeType: { type: String, trim: true },
    verificationStatus: {
      type: String,
      enum: ['verified', 'pending', 'rejected'],
      default: 'verified',
      index: true,
    },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
)

export interface IAppointment extends Document {
  userId: mongoose.Types.ObjectId
  doctorId?: mongoose.Types.ObjectId
  doctorSlug: string
  doctorName: string
  doctorSpecialty: string
  hospital: string
  hospitalPlaceId?: string
  affiliationVerified?: boolean
  clinicAddress?: string
  lat?: number
  lng?: number
  phone?: string
  verificationNote?: string
  city: string
  date: string
  time: string
  mode: 'In-clinic' | 'Video'
  reason: string
  doctorNote?: string
  status: 'requested' | 'confirmed' | 'in_consultation' | 'completed' | 'rescheduled' | 'cancelled'
  referenceCode: string
  createdAt: Date
  updatedAt: Date
}

const AppointmentSchema = new Schema<IAppointment>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    doctorId: { type: Schema.Types.ObjectId, ref: 'Doctor' },
    doctorSlug: { type: String, required: true },
    doctorName: { type: String, required: true },
    doctorSpecialty: { type: String, required: true },
    hospital: { type: String, required: true },
    city: { type: String, required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    time: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
    mode: { type: String, enum: ['In-clinic', 'Video'], required: true },
    reason: { type: String, trim: true, maxlength: 500, default: '' },
    doctorNote: { type: String, trim: true, maxlength: 1000, default: '' },
    status: {
      type: String,
      enum: ['requested', 'confirmed', 'in_consultation', 'completed', 'rescheduled', 'cancelled'],
      default: 'requested',
    },
    referenceCode: { type: String, required: true, unique: true },
  },
  { timestamps: true },
)

AppointmentSchema.index({ userId: 1, date: 1 })

export const Doctor = mongoose.models.Doctor || mongoose.model<IDoctor>('Doctor', DoctorSchema)
export const Appointment =
  mongoose.models.Appointment || mongoose.model<IAppointment>('Appointment', AppointmentSchema)
