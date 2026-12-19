import mongoose, { Schema, type Document } from 'mongoose'

export interface IUser extends Document {
  name: string
  email?: string
  phoneNumber?: string
  firebaseUid?: string
  authProviders: string[]
  emailVerified: boolean
  phoneVerified: boolean
  passwordHash?: string
  role: 'user' | 'doctor' | 'admin'
  status: 'active' | 'review' | 'suspended'
  doctorSlug?: string
  regId?: string
  resetPasswordTokenHash?: string
  resetPasswordExpires?: Date
  lastLoginAt?: Date
  createdAt: Date
  updatedAt: Date
}

const UserSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    email: {
      type: String,
      required: false,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email address'],
      index: true,
    },
    phoneNumber: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      index: true,
    },
    firebaseUid: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      index: true,
    },
    authProviders: {
      type: [String],
      default: ['password'],
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    phoneVerified: {
      type: Boolean,
      default: false,
    },
    passwordHash: {
      type: String,
      required: false,
      select: false,
    },
    role: {
      type: String,
      enum: ['user', 'doctor', 'admin'],
      default: 'user',
    },
    status: {
      type: String,
      enum: ['active', 'review', 'suspended'],
      default: 'active',
      index: true,
    },
    doctorSlug: {
      type: String,
      trim: true,
    },
    regId: {
      type: String,
      trim: true,
    },
    resetPasswordTokenHash: {
      type: String,
      select: false,
    },
    resetPasswordExpires: {
      type: Date,
      select: false,
    },
    lastLoginAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: Record<string, unknown>) {
        delete ret.passwordHash
        delete ret.resetPasswordTokenHash
        delete ret.resetPasswordExpires
        return ret
      },
    },
  },
)

export const User = mongoose.models.User || mongoose.model<IUser>('User', UserSchema)

export interface IEmailVerificationOtp extends Document {
  email: string
  userId?: mongoose.Types.ObjectId
  codeHash: string
  attempts: number
  expiresAt: Date
  createdAt: Date
}

const EmailVerificationOtpSchema = new Schema<IEmailVerificationOtp>(
  {
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: false, index: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  },
  { timestamps: true },
)

export const EmailVerificationOtp =
  mongoose.models.EmailVerificationOtp ||
  mongoose.model<IEmailVerificationOtp>('EmailVerificationOtp', EmailVerificationOtpSchema)
