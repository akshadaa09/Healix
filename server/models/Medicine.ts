import mongoose, { Schema, type Document } from 'mongoose'

export interface IMedicine extends Document {
  userId: mongoose.Types.ObjectId
  name: string
  dosage: string
  frequency: string
  times: string[]
  instructions: string
  startDate: string
  endDate?: string
  refillDate?: string
  remainingDoses?: number
  remindersEnabled: boolean
  prescriptionId?: mongoose.Types.ObjectId
  active: boolean
  createdAt: Date
  updatedAt: Date
}

const MedicineSchema = new Schema<IMedicine>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    dosage: { type: String, required: true, trim: true, maxlength: 140 },
    frequency: { type: String, trim: true, maxlength: 80, default: 'Daily' },
    times: {
      type: [String],
      required: true,
      validate: [(v: string[]) => v.length >= 1 && v.length <= 8, 'Provide 1 to 8 reminder times'],
    },
    instructions: { type: String, trim: true, maxlength: 300, default: '' },
    startDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    endDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    refillDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    remainingDoses: { type: Number, min: 0, max: 500 },
    remindersEnabled: { type: Boolean, default: true },
    prescriptionId: { type: Schema.Types.ObjectId, ref: 'PrescriptionDocument' },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
)

export interface IMedicineReminder extends Document {
  userId: mongoose.Types.ObjectId
  medicineId: mongoose.Types.ObjectId
  medicineName: string
  dosage: string
  scheduledDate: string
  scheduledTime: string
  status: 'pending' | 'taken' | 'missed' | 'snoozed'
  snoozedUntil?: Date
  notifiedAt?: Date
  takenAt?: Date
}

const MedicineReminderSchema = new Schema<IMedicineReminder>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    medicineId: { type: Schema.Types.ObjectId, ref: 'Medicine', required: true },
    medicineName: { type: String, required: true },
    dosage: { type: String, default: '' },
    scheduledDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    scheduledTime: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
    status: { type: String, enum: ['pending', 'taken', 'missed', 'snoozed'], default: 'pending' },
    snoozedUntil: { type: Date },
    notifiedAt: { type: Date },
    takenAt: { type: Date },
  },
  { timestamps: true },
)

MedicineReminderSchema.index(
  { userId: 1, medicineId: 1, scheduledDate: 1, scheduledTime: 1 },
  { unique: true },
)

export interface IExtractedPrescriptionMedicine {
  name: string
  strength: string
  dosage: string
  frequency: string
  timingSlots: Array<'morning' | 'afternoon' | 'evening' | 'bedtime'>
  times: string[]
  durationDays?: number | null
  instructions: string
  confidence: 'high' | 'uncertain'
  uncertainFields: string[]
  savedMedicineId?: mongoose.Types.ObjectId
}

export interface IPrescriptionDocument extends Document {
  userId: mongoose.Types.ObjectId
  originalName: string
  storedFilename: string
  mimeType: string
  sizeBytes: number
  category: 'prescription' | 'report'
  extractedText: string
  doctorName?: string
  prescriptionDate?: string
  specialInstructions?: string
  warnings?: string[]
  scanStatus?: 'uploaded' | 'pending_review' | 'verified'
  confirmedAt?: Date
  extractedMedicines?: IExtractedPrescriptionMedicine[]
  uploadedAt: Date
}

const ExtractedPrescriptionMedicineSchema = new Schema<IExtractedPrescriptionMedicine>(
  {
    name: { type: String, trim: true, maxlength: 140, default: '' },
    strength: { type: String, trim: true, maxlength: 80, default: '' },
    dosage: { type: String, trim: true, maxlength: 140, default: '' },
    frequency: { type: String, trim: true, maxlength: 80, default: '' },
    timingSlots: {
      type: [String],
      enum: ['morning', 'afternoon', 'evening', 'bedtime'],
      default: [],
    },
    times: { type: [String], default: [] },
    durationDays: { type: Number, min: 1, max: 365, default: null },
    instructions: { type: String, trim: true, maxlength: 300, default: '' },
    confidence: { type: String, enum: ['high', 'uncertain'], default: 'uncertain' },
    uncertainFields: { type: [String], default: [] },
    savedMedicineId: { type: Schema.Types.ObjectId, ref: 'Medicine' },
  },
  { _id: false },
)

const PrescriptionDocumentSchema = new Schema<IPrescriptionDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    originalName: { type: String, required: true, trim: true, maxlength: 255 },
    storedFilename: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    category: { type: String, enum: ['prescription', 'report'], default: 'prescription' },
    extractedText: { type: String, default: '' },
    doctorName: { type: String, trim: true, maxlength: 140, default: '' },
    prescriptionDate: { type: String, trim: true, maxlength: 40, default: '' },
    specialInstructions: { type: String, trim: true, maxlength: 500, default: '' },
    warnings: { type: [String], default: [] },
    scanStatus: { type: String, enum: ['uploaded', 'pending_review', 'verified'], default: 'uploaded' },
    confirmedAt: { type: Date },
    extractedMedicines: { type: [ExtractedPrescriptionMedicineSchema], default: [] },
    uploadedAt: { type: Date, default: Date.now },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, unknown>) {
        delete ret.storedFilename
        delete ret.__v
        return ret
      },
    },
  },
)

export const Medicine = mongoose.models.Medicine || mongoose.model<IMedicine>('Medicine', MedicineSchema)
export const MedicineReminder =
  mongoose.models.MedicineReminder || mongoose.model<IMedicineReminder>('MedicineReminder', MedicineReminderSchema)
export const PrescriptionDocument =
  mongoose.models.PrescriptionDocument ||
  mongoose.model<IPrescriptionDocument>('PrescriptionDocument', PrescriptionDocumentSchema)
