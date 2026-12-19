import mongoose, { Schema, type Document } from 'mongoose'

export interface IHealthContent extends Document {
  code: string
  title: string
  category: 'Preventive Guide' | 'Scheme Alert' | 'Medicine Safety' | 'Diet & Lifestyle'
  languages: number
  author: string
  status: 'Published' | 'Draft'
  summary: string
  createdBy?: mongoose.Types.ObjectId
  createdAt: Date
  updatedAt: Date
}

const HealthContentSchema = new Schema<IHealthContent>(
  {
    code: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    category: {
      type: String,
      enum: ['Preventive Guide', 'Scheme Alert', 'Medicine Safety', 'Diet & Lifestyle'],
      default: 'Preventive Guide',
    },
    languages: { type: Number, default: 23, min: 1, max: 30 },
    author: { type: String, default: 'HEALIX Editorial Desk', trim: true },
    status: { type: String, enum: ['Published', 'Draft'], default: 'Published', index: true },
    summary: { type: String, required: true, trim: true, maxlength: 2000 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
)

export interface IClinicalReportReview extends Document {
  reportKey: string
  patientUserId: mongoose.Types.ObjectId
  doctorUserId: mongoose.Types.ObjectId
  reviewed: boolean
  doctorNote: string
  reviewedAt?: Date
  updatedAt: Date
}

const ClinicalReportReviewSchema = new Schema<IClinicalReportReview>(
  {
    reportKey: { type: String, required: true, unique: true, index: true },
    patientUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    doctorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reviewed: { type: Boolean, default: false },
    doctorNote: { type: String, trim: true, maxlength: 1500, default: '' },
    reviewedAt: { type: Date },
  },
  { timestamps: true },
)

export const HealthContent =
  mongoose.models.HealthContent || mongoose.model<IHealthContent>('HealthContent', HealthContentSchema)
export const ClinicalReportReview =
  mongoose.models.ClinicalReportReview ||
  mongoose.model<IClinicalReportReview>('ClinicalReportReview', ClinicalReportReviewSchema)
